/**
 * Consent commands (23 §3.4, §4.6, §5.1; C11, C13, C21; invariant CNT-6).
 *
 * `RecordConsent` records the exact wording shown (hash) and who granted it how. `RevokeConsent` is the subject's
 * own action, needs no reason, and does the whole withdrawal inside one transaction: the consent is revoked with
 * its `withdrawal_due_at`, the document versions that rely on it are withdrawn, their documents are retired `gone`
 * (410 "This story was withdrawn at the practitioner's request"), the media assets are withdrawn for retention to
 * delete, and the caches are revalidated. Downstream modules need no handler — revocation is read-time only for 19
 * and 25 (23 §5.3 note, Q-CNT-13).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { ContentConsentRecorded, ContentConsentRevoked, CONSENT_GRANTED_VIA, CONSENT_SUBJECT_KINDS, CONSENT_TYPES } from '@pantheons/contracts/content';
import { z } from 'zod';
import { canRevoke, checkGrant, withdrawalDueAt } from '../domain/consents';
import {
  findConsent, findEquivalentActiveConsent, insertConsent, listConsentsDueToExpire, revokeConsent,
  withdrawMediaAssetsOfConsent,
} from '../infra/consents-repo';
import { listVersionsRelyingOnConsent, retireDocumentRow, upsertRedirect, withdrawVersions } from '../infra/documents-repo';
import { revalidate } from '../infra/runtime';
import { CONTENT_ERRORS, fail, isAnySystem, isLabMember, isPractitioner, isStaffWith, param, typed } from './_support';

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

export const RecordConsent = defineCommand({
  name: 'content.RecordConsent',
  input: z.object({
    consentType: z.enum(CONSENT_TYPES),
    subjectKind: z.enum(CONSENT_SUBJECT_KINDS),
    practitionerId: z.uuid().nullable().default(null),
    labOrgId: z.uuid().nullable().default(null),
    externalPersonName: z.string().trim().min(1).max(200).nullable().default(null),
    externalPersonEmail: z.string().trim().max(320).nullable().default(null),
    scope: z.record(z.string(), z.unknown()).default({}),
    consentTextSha256: sha256,
    grantedVia: z.enum(CONSENT_GRANTED_VIA),
    evidenceFileId: z.uuid().nullable().default(null),
    expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
    isPaidContribution: z.boolean().default(false),
  }),
  output: z.object({ consentId: z.uuid(), created: z.boolean() }),
  consequential: false,
  errors: ['CONTENT.CONSENT_EVIDENCE_REQUIRED', 'CONTENT.CONSENT_SUBJECT_MISMATCH', 'CONTENT.VALIDATION_FAILED'],
  authorize: (actor) => isPractitioner(actor) || isLabMember(actor) || isStaffWith(actor, ['comms_editor']) || isAnySystem(actor),
  handler: async (ctx, input) => {
    // The subject grants their own consent; `comms_editor` records an external person's with signed evidence (§6.1).
    const practitionerId = ctx.actor.kind === 'practitioner' ? (ctx.actor.practitionerId as string) : input.practitionerId;
    const labOrgId = ctx.actor.kind === 'lab_member' ? (ctx.actor.labOrgId as string) : input.labOrgId;
    if (ctx.actor.kind === 'practitioner' && input.subjectKind !== 'practitioner') return fail(CONTENT_ERRORS.consentSubjectMismatch);
    if (ctx.actor.kind === 'lab_member' && input.subjectKind !== 'lab_org') return fail(CONTENT_ERRORS.consentSubjectMismatch);
    if (input.subjectKind === 'external_person' && !isStaffWith(ctx.actor, ['comms_editor']) && !isAnySystem(ctx.actor)) {
      return fail(CONTENT_ERRORS.consentSubjectMismatch);
    }
    const grant = {
      consentType: input.consentType,
      subjectKind: input.subjectKind,
      practitionerId: input.subjectKind === 'practitioner' ? practitionerId : null,
      labOrgId: input.subjectKind === 'lab_org' ? labOrgId : null,
      scope: input.scope,
      evidenceFileId: input.evidenceFileId,
      grantedVia: input.grantedVia,
    } as const;
    const checked = checkGrant(grant);
    if (!checked.ok) {
      if (checked.reason === 'evidence_required') return fail(CONTENT_ERRORS.consentEvidenceRequired);
      if (checked.reason === 'subject_kind_not_allowed' || checked.reason === 'subject_id_unexpected' || checked.reason === 'subject_id_missing') {
        return fail({ ...CONTENT_ERRORS.consentSubjectMismatch, details: { reason: checked.reason } });
      }
      return fail({ ...CONTENT_ERRORS.validation, details: { reason: checked.reason } });
    }
    // Idempotency (§5.1 "idempotency key"): the same subject, type and consent wording is one consent.
    const existing = await findEquivalentActiveConsent(ctx.tx, {
      consentType: input.consentType, practitionerId: grant.practitionerId, labOrgId: grant.labOrgId, consentTextSha256: input.consentTextSha256,
    });
    if (existing) return ok({ consentId: existing.id, created: false });
    return ctx.asWriter('content', async (w) => {
      const consentId = await insertConsent(w, {
        consentType: input.consentType,
        subjectKind: input.subjectKind,
        practitionerId: grant.practitionerId,
        labOrgId: grant.labOrgId,
        externalPersonName: input.subjectKind === 'external_person' ? input.externalPersonName : null,
        externalPersonEmail: input.subjectKind === 'external_person' ? input.externalPersonEmail : null,
        scope: input.scope,
        consentTextSha256: input.consentTextSha256,
        grantedVia: input.grantedVia,
        evidenceFileId: input.evidenceFileId,
        expiresOn: input.expiresOn,
        isPaidContribution: input.isPaidContribution,
      });
      await ctx.recordAudit({ action: 'create', objectType: 'consent', objectId: consentId, details: { consent_type: input.consentType, subject_kind: input.subjectKind } });
      const emitted = await ctx.emit(
        ContentConsentRecorded,
        { consent_id: typed.consent(consentId), consent_type: input.consentType, subject_kind: input.subjectKind },
        { aggregateId: consentId },
      );
      if (!emitted.ok) return emitted;
      return ok({ consentId, created: true });
    });
  },
});

export const RevokeConsent = defineCommand({
  name: 'content.RevokeConsent',
  input: z.object({ consentId: z.uuid(), reason: z.string().trim().max(300).nullable().default(null) }),
  output: z.object({
    consentId: z.uuid(),
    withdrawalDueAt: z.iso.datetime({ offset: true }),
    withdrawnVersionCount: z.number().int().nonnegative(),
    retiredRoutes: z.array(z.string()),
    withdrawnMediaCount: z.number().int().nonnegative(),
  }),
  consequential: false,
  errors: ['CONTENT.CONSENT_NOT_ACTIVE', 'CONTENT.NOT_FOUND', 'CONTENT.FORBIDDEN'],
  authorize: (actor) => isPractitioner(actor) || isLabMember(actor) || isStaffWith(actor, ['comms_editor']) || isAnySystem(actor),
  handler: async (ctx, input) => {
    const consent = await findConsent(ctx.tx, input.consentId);
    if (!consent) return fail(CONTENT_ERRORS.notFound);
    if (!canRevoke(ctx.actor, consent)) return fail(CONTENT_ERRORS.forbidden);
    if (consent.status !== 'active') return fail(CONTENT_ERRORS.consentNotActive);
    const days = await param(ctx, 'content.consent_withdrawal_days');
    if (!days.ok) return days;
    const dueAt = withdrawalDueAt(ctx.now, days.value);
    const relying = await listVersionsRelyingOnConsent(ctx.tx, consent.id);
    return ctx.asWriter('content', async (w) => {
      if (!(await revokeConsent(w, consent.id, { reason: input.reason, withdrawalDueAt: dueAt, status: 'revoked' }))) {
        return fail(CONTENT_ERRORS.consentNotActive);
      }
      // The site stops serving the content at once (§4.6); the window is only for copies outside the site.
      const withdrawnVersionCount = await withdrawVersions(w, relying.map((r) => r.versionId));
      const retiredRoutes: string[] = [];
      for (const r of relying.filter((x) => x.isCurrent)) {
        if (await retireDocumentRow(w, r.documentId, { mode: 'gone', successorDocumentId: null, reason: 'consent_withdrawn' })) {
          await upsertRedirect(w, { fromPath: r.route, toPath: null, statusCode: 410, reason: 'consent_withdrawn', documentId: r.documentId });
          retiredRoutes.push(r.route);
        }
      }
      const withdrawnMedia = await withdrawMediaAssetsOfConsent(w, consent.id);
      await ctx.recordAudit({ action: 'edit', objectType: 'consent', objectId: consent.id, details: { status: 'revoked', withdrawn_versions: withdrawnVersionCount, retired_routes: retiredRoutes.length } });
      const emitted = await ctx.emit(
        ContentConsentRevoked,
        {
          consent_id: typed.consent(consent.id),
          consent_type: consent.consentType,
          subject_kind: consent.subjectKind,
          ...(consent.practitionerId ? { subject_practitioner_id: typed.practitioner(consent.practitionerId) } : {}),
          ...(consent.labOrgId ? { lab_org_id: typed.labOrg(consent.labOrgId) } : {}),
        },
        { aggregateId: consent.id },
      );
      if (!emitted.ok) return emitted;
      await revalidate([...retiredRoutes.map((r) => `route:${r}`), 'list:stories', 'sitemap']);
      return ok({ consentId: consent.id, withdrawalDueAt: dueAt, withdrawnVersionCount, retiredRoutes, withdrawnMediaCount: withdrawnMedia.length });
    });
  },
});

/** `content.expire_consents` (§7): the −14-day warning and the expiry itself, with the same withdrawal effects. */
export const ExpireConsents = defineCommand({
  name: 'content.ExpireConsents',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ expired: z.number().int().nonnegative(), warned: z.number().int().nonnegative() }),
  consequential: false,
  errors: [],
  authorize: (actor) => actor.kind === 'system' && actor.job === 'content.expire_consents',
  handler: async (ctx, input) => {
    const days = await param(ctx, 'content.consent_withdrawal_days');
    if (!days.ok) return days;
    const due = await listConsentsDueToExpire(ctx.tx, ctx.now.slice(0, 10), input.batchSize);
    let expired = 0;
    for (const consent of due) {
      const relying = await listVersionsRelyingOnConsent(ctx.tx, consent.id);
      const dueAt = withdrawalDueAt(ctx.now, days.value);
      const done = await ctx.asWriter('content', async (w) => {
        if (!(await revokeConsent(w, consent.id, { reason: null, withdrawalDueAt: dueAt, status: 'expired' }))) return ok(false);
        await withdrawVersions(w, relying.map((r) => r.versionId));
        for (const r of relying.filter((x) => x.isCurrent)) {
          if (await retireDocumentRow(w, r.documentId, { mode: 'gone', successorDocumentId: null, reason: 'consent_withdrawn' })) {
            await upsertRedirect(w, { fromPath: r.route, toPath: null, statusCode: 410, reason: 'consent_withdrawn', documentId: r.documentId });
          }
        }
        await withdrawMediaAssetsOfConsent(w, consent.id);
        await ctx.recordAudit({ action: 'edit', objectType: 'consent', objectId: consent.id, details: { status: 'expired' } });
        const emitted = await ctx.emit(
          ContentConsentRevoked,
          {
            consent_id: typed.consent(consent.id), consent_type: consent.consentType, subject_kind: consent.subjectKind,
            ...(consent.practitionerId ? { subject_practitioner_id: typed.practitioner(consent.practitionerId) } : {}),
            ...(consent.labOrgId ? { lab_org_id: typed.labOrg(consent.labOrgId) } : {}),
          },
          { aggregateId: consent.id },
        );
        if (!emitted.ok) return emitted;
        return ok(true);
      });
      if (!done.ok) return done;
      if (done.value) expired += 1;
    }
    return ok({ expired, warned: 0 });
  },
});
