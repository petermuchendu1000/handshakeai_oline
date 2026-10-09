/**
 * Job commands for 19's integrity and housekeeping jobs (19 §7). [decided in build: 19 §7 describes the effects;
 * these are their commands.]
 */
import type { PgTransaction } from '@pantheons/db';
import { defineCommand, fail, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { addBusinessDays, dayOf } from '../domain/calendar';
import { RECORD_ERRORS } from '../domain/errors';
import { fingerprintFromDigest } from '../domain/verify';
import { findSigningKey, insertResignature, listValidCodesSignedWith, sampleValidCodes } from '../infra/codes';
import { listProposalsDueSoon } from '../infra/entries';
import { fromBase64Url, hex } from '../infra/issue-code';
import { rebuildCurrentLevels } from '../infra/levels';
import { isUnderLegalHold, recordDeletionReceipt } from '../infra/platform';
import { recordPorts } from '../infra/runtime';
import { expireDueLinks, purgeEphemeralLinks } from '../infra/sharing';
import { readText, sql } from '../infra/sql';
import { RECORD_JOBS } from './_jobs';
import { param, params } from './_support';

export const ExpireShareLinks = defineCommand({
  name: 'record.ExpireShareLinks',
  input: z.object({ batchSize: z.number().int().min(1).max(5000).default(1000) }),
  output: z.object({ expired: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, RECORD_JOBS.expireShareLinks),
  handler: async (ctx, input) => ok({ expired: await ctx.asWriter('record', (w) => expireDueLinks(w, input.batchSize)) }),
});

/** As app_retention: links revoked or expired more than `record.ephemeral_link_retention_days` ago (35 R-121). */
export const PurgeEphemeralLinks = defineCommand({
  name: 'record.PurgeEphemeralLinks',
  input: z.object({}),
  output: z.object({ purged: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, RECORD_JOBS.purgeEphemeralLinks),
  handler: async (ctx) => {
    const days = await param(ctx, 'record.ephemeral_link_retention_days');
    if (!days.ok) return days;
    const tx = ctx.tx as PgTransaction;
    const purged = await tx.asRetention(async (r) => {
      const n = await purgeEphemeralLinks(r, days.value);
      if (n > 0) await recordDeletionReceipt(r, { practitionerId: null, ids: [], status: 'executed', rowCount: n, kind: 'retention' });
      return n;
    });
    return ok({ purged });
  },
});

/** REC-14 `record.current_levels_match_history`: rebuilds current_levels from the append-only history; drift > 0 alerts. */
export const RebuildLevelProjections = defineCommand({
  name: 'record.RebuildLevelProjections',
  input: z.object({}),
  output: z.object({ drift: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, RECORD_JOBS.rebuildLevelProjections),
  handler: async (ctx) => ok({ drift: await ctx.asWriter('record', (w) => rebuildCurrentLevels(w)) }),
});

/**
 * REC-4 `record.verify_code_signature_valid`: re-verifies a sample of valid codes against their published keys and
 * payload hashes. Any failure is reported in the run output (P1: signing or storage integrity).
 */
export const VerifySignatureSample = defineCommand({
  name: 'record.VerifySignatureSample',
  input: z.object({}),
  output: z.object({ checked: z.number().int(), failed: z.number().int(), failedCodes: z.array(z.string()) }),
  consequential: false,
  authorize: (actor) => isSystem(actor, RECORD_JOBS.verifySignatureSample),
  handler: async (ctx) => {
    const size = await param(ctx, 'record.signature_sample_size');
    if (!size.ok) return size;
    const ports = recordPorts();
    const failedCodes: string[] = [];
    const codes = await sampleValidCodes(ctx.tx, size.value);
    for (const c of codes) {
      const payload = await readText(ctx.tx, c.payload_text_sha256);
      if (payload === null) continue; // erased after deletion: nothing left to verify
      const hashOk = hex(await ports.sha256(payload)) === c.payload_sha256;
      const sigB64 = Buffer.from(c.signature).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const sigOk = await ports.signer.verify(c.signing_key_ref, payload, sigB64);
      if (!hashOk || !sigOk) failedCodes.push(c.code);
    }
    return ok({ checked: codes.length, failed: failedCodes.length, failedCodes });
  },
});

/**
 * `record.resign_codes` (19 §4.11; R-079): after `platform.signing_key.compromised` for a `record` key, re-signs every
 * valid code of that key with the active key (same code, same payload); the new signature is appended in
 * verify_code_signatures and the verify page shows "re-signed on [date]". Resumable in batches.
 */
export const ResignCodes = defineCommand({
  name: 'record.ResignCodes',
  input: z.object({ keyRef: z.string().min(1) }),
  output: z.object({ resigned: z.number().int(), remaining: z.boolean() }),
  consequential: false,
  errors: ['RECORD.NO_ACTIVE_SIGNING_KEY'],
  authorize: (actor) => isSystem(actor, RECORD_JOBS.resignCodes) || isSystem(actor),
  handler: async (ctx, input) => {
    const old = await findSigningKey(ctx.tx, input.keyRef);
    if (!old || old.purpose !== 'record' || old.status !== 'compromised') return fail({ ...RECORD_ERRORS.notFound, details: { reason: 'key_not_compromised' } });
    const batch = await param(ctx, 'record.resign_batch_size');
    if (!batch.ok) return batch;
    const ports = recordPorts();
    const codes = await listValidCodesSignedWith(ctx.tx, input.keyRef, batch.value);
    let resigned = 0;
    for (const c of codes) {
      const payload = await readText(ctx.tx, c.payload_text_sha256);
      if (payload === null) continue;
      let signed: { keyRef: string; signature: string };
      try {
        signed = await ports.signer.sign('record', payload);
      } catch {
        return fail(RECORD_ERRORS.noActiveSigningKey);
      }
      const active = await findSigningKey(ctx.tx, signed.keyRef);
      if (!active || active.status !== 'active' || signed.keyRef === input.keyRef) return fail(RECORD_ERRORS.noActiveSigningKey);
      const signature = fromBase64Url(signed.signature);
      const fingerprint = fingerprintFromDigest(await ports.sha256(signature));
      await ctx.asWriter('record', (w) => insertResignature(w, { verifyCodeId: c.id, signingKeyRef: signed.keyRef, replacedKeyRef: input.keyRef, signature, fingerprint }));
      resigned += 1;
    }
    return ok({ resigned, remaining: codes.length === batch.value });
  },
});

/**
 * `record.erase_after_deletion` (19 §4.9 item 3; D-08 provisional, R-132): as app_retention, deletes the
 * practitioner's record_texts (names, letter bodies, signed payload JSON) unless a legal hold applies; entries,
 * levels and codes stay pseudonymous. A deletion receipt is written either way.
 */
export const EraseAfterDeletion = defineCommand({
  name: 'record.EraseAfterDeletion',
  input: z.object({ practitionerId: z.uuid(), closureId: z.uuid() }),
  output: z.object({ held: z.boolean(), textsDeleted: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const held = await isUnderLegalHold(ctx.tx, input.practitionerId);
    const tx = ctx.tx as PgTransaction;
    return tx.asRetention(async (r) => {
      if (held) {
        await recordDeletionReceipt(r, { practitionerId: input.practitionerId, ids: [input.closureId], status: 'held', rowCount: 0 });
        return ok({ held: true, textsDeleted: 0 });
      }
      const deleted = await sql(r)<{ id: string }[]>`delete from record.record_texts where practitioner_id = ${input.practitionerId} returning id`;
      await recordDeletionReceipt(r, { practitionerId: input.practitionerId, ids: deleted.map((d) => d.id), status: 'executed', rowCount: deleted.length });
      return ok({ held: false, textsDeleted: deleted.length });
    });
  },
});

/**
 * `record.remind_description_approvers` (19 §7): proposals whose approval_due_on is within
 * `record.description_reminder_business_days`. 22's catalogue has no reminder type for this yet (only
 * `record.description_approval_needed`, resolved by the decision events), so the job records an audit row per
 * proposal for L-01 and reports the count [decided in build; reported to 22].
 */
export const RemindDescriptionApprovers = defineCommand({
  name: 'record.RemindDescriptionApprovers',
  input: z.object({}),
  output: z.object({ due: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, RECORD_JOBS.remindDescriptionApprovers),
  handler: async (ctx) => {
    const p = await params(ctx, ['record.description_reminder_business_days']);
    if (!p.ok) return p;
    const horizon = addBusinessDays(dayOf(ctx.now), p.value['record.description_reminder_business_days']);
    const due = await listProposalsDueSoon(ctx.tx, horizon);
    for (const d of due) await ctx.recordAudit({ action: 'view', objectType: 'record_description_reminder', objectId: d.id, labOrgId: d.lab_org_id });
    return ok({ due: due.length });
  },
});

/**
 * `record.promotion_clock_watch` (19 §7, §5.4 onPromotionClock): an SLA-PROMOTION clock at risk or breached. The
 * qa_lead alert is 22's `staff.promotion_decision_at_risk` (v1); E-38 shows the practitioner the new date from the
 * application (breaches are never silenced). Records an audit row for A-12.
 */
export const PromotionClockWatch = defineCommand({
  name: 'record.PromotionClockWatch',
  input: z.object({ clockId: z.uuid(), event: z.enum(['at_risk', 'breached']), applicationId: z.uuid() }),
  output: z.object({ recorded: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    await ctx.recordAudit({ action: 'view', objectType: 'promotion_clock', objectId: input.clockId, details: { event: input.event, application_id: input.applicationId } });
    return ok({ recorded: true });
  },
});
