/**
 * RevealPii (A-03, A-04; 00 §14), ErasePractitionerPii (registered eraser, 11 §4.8; 35 R-122, R-123) and the pool
 * projection (11 §2.2 `pool_index`; PRF-7, PRF-9): RefreshPoolIndex, RefreshPoolActivity and the nightly rebuild.
 */
import { defineCommand, fail, isSystem, ok, toUuid, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { isLooking } from '../domain/availability';
import { PROFILE_ERRORS } from '../domain/errors';
import { fieldsWithAncestors, verifiedPrimaryTypeIds } from '../domain/pool';
import { fileFacts, isUnderLegalHold, recordDeletionReceipt, requestFileDeletion } from '../infra/kernel';
import { eraseCredentialPii, fieldIdsWithVerifiedPrimary } from '../infra/credentials-repo';
import { findAvailability, findPractitioner } from '../infra/practitioner-repo';
import { listLanguages, listPractitionerFields } from '../infra/sections-repo';
import { fieldParents } from '../infra/taxonomy-repo';
import { activePractitionerIds, bringVendorDeletionForward, deletePoolRow, listIdv, setPoolLastPaid, upsertPoolRow } from '../infra/verification-repo';
import { isStaffWith } from './authorize';
import { utcDate } from './support';

export const ERASE_PII_JOB = 'profile.erase_practitioner_pii';
export const REFRESH_POOL_JOB = 'profile.refresh_pool_index';

const anyId = z.string().min(1).transform((v) => toUuid(v));

/** profile.RevealPii: purpose-bound reveal through the audited definer function (every reveal is logged). */
export const RevealPii = defineCommand({
  name: 'profile.RevealPii',
  input: z.object({ practitionerId: z.uuid(), purpose: z.enum(['verification', 'payment', 'legal_request', 'safety']) }),
  output: z.object({ legalName: z.string().nullable(), preferredName: z.string().nullable(), pronouns: z.string().nullable(), countryOfResidence: z.string().nullable(), pendingLegalName: z.string().nullable(), hasDateOfBirth: z.boolean() }),
  consequential: false,
  errors: [PROFILE_ERRORS.purposeRequired.code],
  authorize: isStaffWith('vetting_reviewer', 'verification_officer', 'ts_lead'),
  handler: async (ctx, input) => {
    try {
      const rows = await sqlOf(ctx.tx)<{ legal_name: string | null; preferred_name: string | null; pronouns: string | null; country_of_residence: string | null; pending_legal_name: string | null; date_of_birth_ciphertext: Uint8Array | null }[]>`
        select legal_name, preferred_name, pronouns, country_of_residence, pending_legal_name, date_of_birth_ciphertext
          from profile.reveal_identity(${input.practitionerId}, ${input.purpose}, ${ctx.actor.correlationId})`;
      const r = rows[0];
      if (!r) return fail(PROFILE_ERRORS.notFound);
      return ok({ legalName: r.legal_name, preferredName: r.preferred_name, pronouns: r.pronouns, countryOfResidence: r.country_of_residence?.trim() ?? null, pendingLegalName: r.pending_legal_name, hasDateOfBirth: r.date_of_birth_ciphertext !== null });
    } catch (error) {
      if (error instanceof Error && /PROFILE\.FORBIDDEN/.test(error.message)) return fail({ code: 'PROFILE.FORBIDDEN', category: 'forbidden' });
      if (error instanceof Error && /PURPOSE_REQUIRED/.test(error.message)) return fail(PROFILE_ERRORS.purposeRequired);
      throw error;
    }
  },
});

/**
 * profile.ErasePractitionerPii (job `profile.erase_practitioner_pii` after ClosePractitioner, 11 §4.8): legal hold first
 * (held → `held` receipt, nothing erased); else PII columns nulled, career rows, links and suggestions deleted, CV files
 * and credential documents deleted, companion texts deleted by `app_retention`, vendor sessions brought forward for
 * deletion (the vendor call is the purge job's), and one `account_deletion` receipt.
 * Kept (pseudonymous, for ledgers): the practitioner id, credential type, field and verification rows, DR references.
 */
export const ErasePractitionerPii = defineCommand({
  name: 'profile.ErasePractitionerPii',
  input: z.object({ practitionerId: anyId }),
  output: z.object({ status: z.enum(['executed', 'held', 'not_closed']), receiptId: z.uuid().nullable() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const p = await findPractitioner(ctx.tx, input.practitionerId);
    if (!p) return fail(PROFILE_ERRORS.notFound);
    if (p.status !== 'closed') return ok({ status: 'not_closed' as const, receiptId: null });
    if (await isUnderLegalHold(ctx.tx, p.id)) {
      const receipt = await ctx.asWriter('profile', (w) => recordDeletionReceipt(w, { kind: 'account_deletion', practitionerId: p.id, status: 'held', rowCount: 0, objectCount: 0, categoryCode: null }));
      return ok({ status: 'held' as const, receiptId: receipt });
    }
    const sql = sqlOf(ctx.tx);
    const cvFiles = await sql<{ id: string; file_id: string }[]>`select id, file_id from profile.cv_documents where practitioner_id = ${p.id} and parse_status <> 'deleted'`;
    const filesState = await Promise.all(cvFiles.map((c) => fileFacts(ctx.tx, c.file_id)));
    return ctx.asWriter('profile', async (w) => {
      const ws = sqlOf(w);
      let rows = 0;
      let objects = 0;
      await ws`update profile.practitioners set professional_name = null, erased_at = now() where id = ${p.id}`;
      await ws`update profile.practitioner_identities set preferred_name = null, pronouns = null, legal_name = null, pending_legal_name = null,
          pending_legal_name_reason = null, date_of_birth_ciphertext = null, country_of_residence = null, erased_at = now() where practitioner_id = ${p.id}`;
      for (const [i, cv] of cvFiles.entries()) {
        const f = filesState[i];
        if (f && f.status !== 'deleted' && f.status !== 'deletion_pending') {
          await requestFileDeletion(w, cv.file_id, 'erasure');
          objects += 1;
        }
      }
      await ws`update profile.cv_documents set parse_status = 'deleted', parsed_payload = null, parsed_payload_schema_version = null where practitioner_id = ${p.id}`;
      for (const t of ['experience_entries', 'education_entries', 'practitioner_languages', 'professional_links', 'taxonomy_suggestions'] as const) {
        const deleted = await ws.unsafe(`delete from profile.${t} where practitioner_id = $1 returning id`, [p.id]);
        rows += deleted.length;
      }
      const creds = await eraseCredentialPii(w, p.id);
      rows += creds.count;
      for (const fileId of creds.documentFileIds) {
        const f = await fileFacts(w, fileId).catch(() => null);
        if (f === null || (f.status !== 'deleted' && f.status !== 'deletion_pending')) {
          await requestFileDeletion(w, fileId, 'erasure');
          objects += 1;
        }
      }
      await bringVendorDeletionForward(w, p.id, utcDate(ctx.now));
      await deletePoolRow(w, p.id);
      const receipt = await recordDeletionReceipt(w, { kind: 'account_deletion', practitionerId: p.id, status: 'executed', rowCount: rows, objectCount: objects, categoryCode: null });
      await ctx.recordAudit({ action: 'retention_execute', objectType: 'practitioner', objectId: p.id, subjectPractitionerId: p.id, details: { rows, objects } });
      return ok({ status: 'executed' as const, receiptId: receipt });
    });
  },
});

/** Companion texts are retention-deletable rows: whole-row delete by `app_retention` only (35 R-126). */
export const EraseWorkAuthorisationTexts = defineCommand({
  name: 'profile.EraseWorkAuthorisationTexts',
  input: z.object({ practitionerId: anyId }),
  output: z.object({ deleted: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const p = await findPractitioner(ctx.tx, input.practitionerId);
    if (!p || p.status !== 'closed') return ok({ deleted: 0 });
    if (await isUnderLegalHold(ctx.tx, p.id)) return ok({ deleted: 0 });
    const tx = ctx.tx as DbTransaction & { asRetention?: <T>(fn: (r: DbTransaction) => Promise<T>) => Promise<T> };
    if (typeof tx.asRetention !== 'function') return fail({ code: 'PROFILE.RETENTION_ROLE_UNAVAILABLE', category: 'internal' });
    const n = await tx.asRetention(async (r) => (await sqlOf(r)`delete from profile.work_authorisation_texts where practitioner_id = ${p.id} returning id`).length);
    return ok({ deleted: n });
  },
});

/** Builds one pool row from the practitioner's own data (PRF-9: only primary-grade verified credentials count). */
async function poolRowFor(tx: DbTransaction, practitionerId: string, now: string) {
  const p = await findPractitioner(tx, practitionerId);
  if (!p || p.status !== 'active') return null;
  const fields = (await listPractitionerFields(tx, practitionerId)).filter((f) => f.isCurrentPractice);
  const parents = await fieldParents(tx);
  const creds = await fieldIdsWithVerifiedPrimary(tx, practitionerId);
  const languages = await listLanguages(tx, practitionerId);
  const availability = await findAvailability(tx, practitionerId);
  const idv = await listIdv(tx, practitionerId);
  const years = fields.map((f) => f.yearsInPractice).filter((y): y is number => y !== null);
  return {
    practitionerId,
    fieldIds: fieldsWithAncestors(fields.map((f) => f.fieldId), parents),
    verifiedCredentialTypeIds: verifiedPrimaryTypeIds(creds),
    maxYearsInPractice: years.length > 0 ? Math.max(...years) : null,
    languageCodes: languages.filter((l) => l.confirmedAt !== null).map((l) => l.languageCode),
    hoursBand: availability?.hoursBand ?? null,
    isIdentityVerified: idv.some((r) => r.status === 'passed'),
    isLooking: isLooking(availability?.lookingPausedUntil?.toISOString() ?? null, now),
  };
}

async function refreshOne(ctx: CommandContext, practitionerId: string): Promise<Result<boolean>> {
  const row = await poolRowFor(ctx.tx, practitionerId, ctx.now);
  return ctx.asWriter('profile', async (w) => {
    if (row === null) await deletePoolRow(w, practitionerId);
    else await upsertPoolRow(w, row);
    return ok(row !== null);
  });
}

/** Subscriber command for profile changes: refreshes one practitioner's pool row. */
export const RefreshPoolIndex = defineCommand({
  name: 'profile.RefreshPoolIndex',
  input: z.object({ practitionerId: anyId }),
  output: z.object({ present: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const r = await refreshOne(ctx, input.practitionerId);
    return r.ok ? ok({ present: r.value }) : r;
  },
});

/** Consumer of `pay.pay_line.accrued` (`LG-ACTIVE`): last paid time on the pool row. */
export const RefreshPoolActivity = defineCommand({
  name: 'profile.RefreshPoolActivity',
  input: z.object({ practitionerId: anyId, paidAt: z.iso.datetime({ offset: true }) }),
  output: z.object({ updated: z.literal(true) }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('profile', async (w) => {
      await setPoolLastPaid(w, input.practitionerId, input.paidAt);
      return ok({ updated: true as const });
    }),
});

/** Nightly rebuild (`profile.refresh_pool_index`, 0 4 * * *): idempotent, in id order, resumable by cursor. */
export const RebuildPoolIndex = defineCommand({
  name: 'profile.RebuildPoolIndex',
  input: z.object({ afterId: z.uuid().nullable().default(null), batchSize: z.number().int().min(1).max(2000).default(500) }),
  output: z.object({ refreshed: z.number().int().nonnegative(), lastId: z.uuid().nullable() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, REFRESH_POOL_JOB),
  handler: async (ctx, input) => {
    const ids = await activePractitionerIds(ctx.tx, input.afterId, input.batchSize);
    for (const id of ids) {
      const r = await refreshOne(ctx, id);
      if (!r.ok) return r;
    }
    return ok({ refreshed: ids.length, lastId: ids.at(-1) ?? null });
  },
});
