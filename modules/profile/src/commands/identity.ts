/**
 * Identity verification (11 §3.4, §4.5; E-06, A-04 identity tab; C4, C15; 35 R-091): StartIdentityVerification,
 * ApplyIdentityVerificationResult, RequestManualIdentityReview, DecideManualIdentityReview, RequestLegalNameChange,
 * ApplyLegalNameChange, the session reconciliation and the vendor-deletion bookkeeping. The vendor session is created
 * by the flow before StartIdentityVerification (00 §10); no image is ever received or stored (PRF-3).
 */
import { defineCommand, fail, isSystem, ok, toUuid, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import {
  ProfileIdentityVerificationFailed,
  ProfileIdentityVerificationManualReviewRequested,
  ProfileIdentityVerificationPassed,
  ProfileIdentityVerificationReferred,
  ProfileIdentityVerificationStarted,
  ProfileProfileUpdated,
} from '@pantheons/contracts/profile';
import { z } from 'zod';
import { PROFILE_REASON_CODES } from '../domain/credentials';
import { PROFILE_ERRORS } from '../domain/errors';
import { CHECKS, decideAttempt, DOCUMENT_TYPES, failureOpensReview, IDV_FAILURE_CODES, MANUAL_REVIEW_REASONS, nameMatch, nextIdvStatus, REQUESTED_CHECK_CODES, vendorDeleteOn, type ManualReviewReason } from '../domain/identity';
import { addBusinessDays, contractingCalendarId, numberParam } from '../infra/kernel';
import { applyPendingLegalName, findIdentity, lockLegalName, setPendingLegalName } from '../infra/practitioner-repo';
import { applyIdvResult, decideManualReview, findIdv, findIdvBySession, insertManualReview, insertProviderSession, listIdv, markVendorDeleted, setHandoff, staleSessions } from '../infra/verification-repo';
import { isOwnPractitioner, isOwnRowsOfStaff, isStaffWith, staffCan } from './authorize';
import { activePractitioner, ownActivePractitioner, tid, utcDate } from './support';

export const RECONCILE_IDV_JOB = 'profile.reconcile_identity_sessions';
export const PURGE_VENDOR_JOB = 'profile.purge_vendor_identity_data';

/** `C15.idv_vendor_retention_days` (25's commitment parameter): until 25 publishes it, identity checks fail closed (D-43). */
export async function vendorRetentionDays(ctx: CommandContext): Promise<Result<number>> {
  const r = await numberParam(ctx, 'C15.idv_vendor_retention_days');
  return r.ok ? ok(r.value.value) : fail({ ...PROFILE_ERRORS.idvUnavailable, details: { parameter: 'C15.idv_vendor_retention_days' } });
}

/** Opens a manual review row with its promised date (`profile.idv_manual_review_business_days`, SLA-IDV-REVIEW). */
async function openManualReview(ctx: CommandContext, w: DbTransaction, practitionerId: string, reason: ManualReviewReason, calendarId: string | null): Promise<Result<{ id: string; dueAt: Date }>> {
  const rows = await listIdv(w, practitionerId);
  if (rows.some((r) => r.method === 'manual_review' && r.status === 'in_review')) return fail(PROFILE_ERRORS.idvReviewOpen);
  const days = await numberParam(ctx, 'profile.idv_manual_review_business_days');
  if (!days.ok) return days;
  const dueAt = await addBusinessDays(w, calendarId, ctx.now, days.value.value);
  const lastProvider = [...rows].reverse().find((r) => r.method === 'provider') ?? null;
  const attempts = rows.filter((r) => r.method === 'provider' && r.status === 'failed').length;
  const id = await insertManualReview(w, { practitionerId, reviewsId: lastProvider?.id ?? null, attemptNo: Math.max(1, attempts), reason, slaDueAt: dueAt });
  const e = await ctx.emit(ProfileIdentityVerificationManualReviewRequested, { identity_verification_id: tid('idv', id), reason, due_at: dueAt.toISOString() }, { aggregateId: id, subjectPractitionerId: practitionerId });
  if (!e.ok) return e;
  return ok({ id, dueAt });
}

/** profile.StartIdentityVerification (E-06): records the vendor session the flow just created. */
export const StartIdentityVerification = defineCommand({
  name: 'profile.StartIdentityVerification',
  input: z.object({ provider: z.enum(['didit', 'persona', 'stripe_identity']), vendorSessionRef: z.string().min(1).max(200), handoff: z.enum(['none', 'qr_shown']).default('none') }),
  output: z.object({ identityVerificationId: z.uuid(), attemptNo: z.number().int() }),
  consequential: false,
  errors: [PROFILE_ERRORS.idvSessionOpen.code, PROFILE_ERRORS.idvAlreadyVerified.code, PROFILE_ERRORS.idvAttemptsExhausted.code, PROFILE_ERRORS.idvUnavailable.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    const retention = await vendorRetentionDays(ctx);
    if (!retention.ok) return retention;
    const check = await precheckIdentityStart(ctx, p.value.id);
    if (!check.ok) return check;
    return ctx.asWriter('profile', async (w) => {
      const id = await insertProviderSession(w, { practitionerId: p.value.id, attemptNo: check.value.attemptNo, provider: input.provider, sessionRef: input.vendorSessionRef, handoff: input.handoff });
      const e = await ctx.emit(ProfileIdentityVerificationStarted, { identity_verification_id: tid('idv', id), attempt_no: check.value.attemptNo }, { aggregateId: id, subjectPractitionerId: p.value.id });
      return e.ok ? ok({ identityVerificationId: id, attemptNo: check.value.attemptNo }) : e;
    });
  },
});

/** The StartIdentityVerification guard, also run by the flow before it creates a vendor session. */
export async function precheckIdentityStart(ctx: { tx: DbTransaction; getParameter: CommandContext['getParameter']; now: CommandContext['now'] }, practitionerId: string): Promise<Result<{ attemptNo: number }>> {
  const max = await numberParam(ctx, 'profile.idv_max_attempts');
  if (!max.ok) return max;
  const rows = await listIdv(ctx.tx, practitionerId);
  const identity = await findIdentity(ctx.tx, practitionerId);
  const decision = decideAttempt(
    rows.map((r) => ({ status: r.status, method: r.method, createdAt: r.createdAt.toISOString() })),
    max.value.value,
    identity?.pendingLegalName !== null && identity?.pendingLegalName !== undefined,
  );
  if (decision.kind === 'session_open') return fail(PROFILE_ERRORS.idvSessionOpen);
  if (decision.kind === 'already_verified') return fail(PROFILE_ERRORS.idvAlreadyVerified);
  if (decision.kind === 'exhausted') return fail(PROFILE_ERRORS.idvAttemptsExhausted);
  return ok({ attemptNo: decision.attemptNo });
}

/** Practitioner hand-off signal (E-06 "Use my phone instead"): drives the desktop live status. */
export const SetIdentityHandoff = defineCommand({
  name: 'profile.SetIdentityHandoff',
  input: z.object({ identityVerificationId: z.uuid(), handoff: z.enum(['qr_shown', 'on_phone', 'returned']) }),
  output: z.object({ ok: z.literal(true) }),
  consequential: false,
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const row = await findIdv(ctx.tx, input.identityVerificationId);
    if (!row || row.practitionerId !== ctx.actor.practitionerId) return fail(PROFILE_ERRORS.notFound);
    return ctx.asWriter('profile', async (w) => {
      await setHandoff(w, row.id, input.handoff);
      return ok({ ok: true as const });
    });
  },
});

const resultInput = z.object({
  provider: z.enum(['didit', 'persona', 'stripe_identity']),
  vendorSessionRef: z.string().min(1).max(200),
  vendorEventId: z.string().max(200).nullable(),
  status: z.enum(['started', 'processing', 'passed', 'failed', 'in_review', 'abandoned']),
  failureCode: z.enum(IDV_FAILURE_CODES).nullable(),
  documentCountry: z.string().regex(/^[A-Z]{2}$/).nullable(),
  documentType: z.enum(DOCUMENT_TYPES).nullable(),
  checksPassed: z.array(z.enum(CHECKS)),
  /** Used in memory for name_match and an empty legal name on a pass; never stored as a vendor field. */
  fullName: z.string().max(300).nullable(),
});

/**
 * profile.ApplyIdentityVerificationResult (system: webhook ACL or poll). Idempotent: a repeat of the current state or a
 * result for a terminal row is a no-op. A pass needs a name that is not a clear mismatch; the attempt limit opens a
 * manual review in the same transaction (C4, PRF-4).
 */
export const ApplyIdentityVerificationResult = defineCommand({
  name: 'profile.ApplyIdentityVerificationResult',
  input: resultInput,
  output: z.object({ status: z.string(), changed: z.boolean(), manualReviewOpened: z.boolean() }),
  consequential: false,
  errors: [PROFILE_ERRORS.idvSessionUnknown.code],
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const row = await findIdvBySession(ctx.tx, input.provider, input.vendorSessionRef);
    if (!row) return fail(PROFILE_ERRORS.idvSessionUnknown);
    const next = nextIdvStatus(row.status, input.status);
    if (next === null) return ok({ status: row.status, changed: false, manualReviewOpened: false });
    const identity = await findIdentity(ctx.tx, row.practitionerId);
    const match = nameMatch(input.fullName, [identity?.pendingLegalName ?? null, identity?.legalName ?? null, identity?.preferredName ?? null]);
    const retention = await numberParam(ctx, 'C15.idv_vendor_retention_days');
    // Missing retention value: the vendor copy is due for deletion at once (the most protective reading of C15).
    const deleteOn = vendorDeleteOn(utcDate(ctx.now), retention.ok ? retention.value.value : 0);
    const max = await numberParam(ctx, 'profile.idv_max_attempts');
    if (!max.ok) return max;
    const calendarId = await contractingCalendarId(ctx.tx);
    const passed = next === 'passed' && match !== 'none';
    const finalStatus = next === 'passed' && !passed ? 'failed' : next;
    const failureCode = finalStatus === 'failed' ? (next === 'passed' ? 'name_mismatch' : (input.failureCode ?? 'vendor_error')) : null;
    return ctx.asWriter('profile', async (w) => {
      // `ctx.recordDecision` answers the **typed** id `dcr_…` (00 §9.1). Both forms are needed below and are
      // therefore named apart: `drUuid` for `identity_verifications.decision_record_id`, a uuid column (the
      // typed id there is `22P02 invalid input syntax for type uuid`), and `drTyped` for the event meta,
      // which carries the typed form (the kernel fills it from the recorded decision in exactly that shape).
      let drUuid: string | null = null;
      let drTyped: string | null = null;
      if (passed) {
        const dr = await ctx.recordDecision({ action: 'IDV/pass', reasonCode: PROFILE_REASON_CODES.idvPassed, reasoning: 'The identity provider passed the document, liveness and face checks and the name matches the profile.', subject: { type: 'identity_verification', id: row.id }, subjectPractitionerId: row.practitionerId, commitments: ['C15'], proposedByRule: 'profile.idv_pass@v1', facts: { checks_passed: input.checksPassed, name_match: match, document_country: input.documentCountry } });
        if (!dr.ok) return dr;
        drTyped = dr.value.decisionRecordId;
        drUuid = toUuid(dr.value.decisionRecordId);
      }
      const terminal = finalStatus === 'passed' || finalStatus === 'failed' || finalStatus === 'abandoned';
      await applyIdvResult(w, row.id, {
        status: finalStatus, failureCode, documentCountry: input.documentCountry, documentType: input.documentType, nameMatch: input.fullName ? match : null,
        checksPassed: input.checksPassed, vendorDataDeleteOn: terminal ? deleteOn : null, decisionRecordId: drUuid, handoffState: finalStatus === 'processing' ? 'returned' : null, terminal,
      });
      const meta = { aggregateId: row.id, subjectPractitionerId: row.practitionerId };
      if (passed) {
        if (identity?.pendingLegalName && match === 'exact' && nameMatch(input.fullName, [identity.pendingLegalName]) === 'exact') {
          const nameDr = await ctx.recordDecision({ action: 'IDV/name_change', reasonCode: PROFILE_REASON_CODES.idvNameChange, reasoning: 'A new identity verification matched the requested legal name exactly.', subject: { type: 'practitioner_identity', id: row.practitionerId }, subjectPractitionerId: row.practitionerId, commitments: ['C15'], proposedByRule: 'profile.idv_name_change@v1' });
          if (!nameDr.ok) return nameDr;
          await applyPendingLegalName(w, row.practitionerId);
          const u = await ctx.emit(ProfileProfileUpdated, { practitioner_id: tid('prc', row.practitionerId), sections: ['identity'], confirmed: false }, { aggregateId: row.practitionerId, subjectPractitionerId: row.practitionerId, decisionRecordId: nameDr.value.decisionRecordId });
          if (!u.ok) return u;
        } else {
          await lockLegalName(w, row.practitionerId, input.fullName);
        }
        const e = await ctx.emit(ProfileIdentityVerificationPassed, { identity_verification_id: tid('idv', row.id), method: 'provider', document_country: input.documentCountry }, { ...meta, ...(drTyped === null ? {} : { decisionRecordId: drTyped }) });
        if (!e.ok) return e;
        return ok({ status: 'passed', changed: true, manualReviewOpened: false });
      }
      if (finalStatus === 'failed') {
        const e = await ctx.emit(ProfileIdentityVerificationFailed, { identity_verification_id: tid('idv', row.id), attempt_no: row.attemptNo, failure_code: failureCode }, meta);
        if (!e.ok) return e;
        if (failureOpensReview(row.attemptNo, max.value.value) || failureCode === 'name_mismatch') {
          const reason: ManualReviewReason = failureCode === 'name_mismatch' && !failureOpensReview(row.attemptNo, max.value.value) ? 'name_mismatch' : 'max_attempts';
          if (reason === 'max_attempts') {
            const review = await openManualReview(ctx, w, row.practitionerId, reason, calendarId);
            if (!review.ok && review.error.code !== PROFILE_ERRORS.idvReviewOpen.code) return review;
            return ok({ status: 'failed', changed: true, manualReviewOpened: review.ok });
          }
        }
        return ok({ status: 'failed', changed: true, manualReviewOpened: false });
      }
      return ok({ status: finalStatus, changed: true, manualReviewOpened: false });
    });
  },
});

/** profile.RequestManualIdentityReview (E-06 accessibility, unsupported country, name mismatch, request). */
export const RequestManualIdentityReview = defineCommand({
  name: 'profile.RequestManualIdentityReview',
  input: z.object({ reason: z.enum(MANUAL_REVIEW_REASONS) }),
  output: z.object({ identityVerificationId: z.uuid(), dueAt: z.string() }),
  consequential: false,
  errors: [PROFILE_ERRORS.idvReviewOpen.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    if (input.reason === 'max_attempts') return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation' });
    const rows = await listIdv(ctx.tx, p.value.id);
    if (rows.some((r) => r.status === 'passed') && !(await findIdentity(ctx.tx, p.value.id))?.pendingLegalName) return fail(PROFILE_ERRORS.idvAlreadyVerified);
    const calendarId = await contractingCalendarId(ctx.tx);
    return ctx.asWriter('profile', async (w) => {
      const r = await openManualReview(ctx, w, p.value.id, input.reason, calendarId);
      return r.ok ? ok({ identityVerificationId: r.value.id, dueAt: r.value.dueAt.toISOString() }) : r;
    });
  },
});

/**
 * profile.DecideManualIdentityReview (A-04 identity tab): pass (based on a document-only or assisted Didit session, or an
 * unrecorded live video check), request one named check, or refer to T&S with a second approver (R-091).
 */
export const DecideManualIdentityReview = defineCommand({
  name: 'profile.DecideManualIdentityReview',
  input: z.discriminatedUnion('outcome', [
    z.object({ identityVerificationId: z.uuid(), outcome: z.literal('pass'), reasoning: z.string().trim().min(1).max(4000), checkReference: z.object({ kind: z.literal('didit_session'), sessionRef: z.string().min(1).max(200) }).or(z.object({ kind: z.literal('live_video_check') })) }),
    z.object({ identityVerificationId: z.uuid(), outcome: z.literal('request_check'), reasoning: z.string().trim().min(1).max(4000), requestedCheckCode: z.enum(REQUESTED_CHECK_CODES) }),
    z.object({ identityVerificationId: z.uuid(), outcome: z.literal('refer'), reasoning: z.string().trim().min(1).max(4000), secondApproverUserId: z.uuid() }),
  ]),
  output: z.object({ status: z.enum(['passed', 'in_review', 'referred']) }),
  consequential: true,
  reasonFamily: 'IDV',
  commitments: ['C4', 'C15'],
  errors: [PROFILE_ERRORS.sameApprover.code, PROFILE_ERRORS.evidenceRequired.code, PROFILE_ERRORS.conflictExcluded.code],
  authorize: isStaffWith('verification_officer', 'ts_lead'),
  handler: async (ctx, input) => {
    const row = await findIdv(ctx.tx, input.identityVerificationId);
    if (!row || row.method !== 'manual_review') return fail(PROFILE_ERRORS.notFound);
    if (row.status !== 'in_review') return fail(PROFILE_ERRORS.invalidTransition);
    if (!(await staffCan(ctx.tx, 'identity_checks:decide'))) return fail({ code: 'PROFILE.FORBIDDEN', category: 'forbidden' });
    if (await isOwnRowsOfStaff(ctx.tx, ctx.actor.userId as string, row.practitionerId)) return fail(PROFILE_ERRORS.conflictExcluded);
    if (input.outcome === 'refer' && input.secondApproverUserId === ctx.actor.userId) return fail(PROFILE_ERRORS.sameApprover);
    const p = await activePractitioner(ctx.tx, row.practitionerId);
    if (!p.ok) return p;
    const retention = await numberParam(ctx, 'C15.idv_vendor_retention_days');
    const calendarId = await contractingCalendarId(ctx.tx);
    const days = await numberParam(ctx, 'profile.idv_manual_review_business_days');
    if (!days.ok) return days;
    return ctx.asWriter('profile', async (w) => {
      const base = { subject: { type: 'identity_verification', id: row.id }, subjectPractitionerId: row.practitionerId, reasoning: input.reasoning };
      if (input.outcome === 'pass') {
        const dr = await ctx.recordDecision({ ...base, action: 'IDV/manual_pass', reasonCode: PROFILE_REASON_CODES.idvManualPassed, commitments: ['C4', 'C15'], facts: { check: input.checkReference.kind } });
        if (!dr.ok) return dr;
        const sessionRef = input.checkReference.kind === 'didit_session' ? input.checkReference.sessionRef : null;
        await decideManualReview(w, row.id, { status: 'passed', decidedBy: ctx.actor.userId as string, decisionRecordId: dr.value.decisionRecordId, requestedCheckCode: null, slaDueAt: null, provider: sessionRef ? 'didit' : null, vendorSessionRef: sessionRef, vendorDataDeleteOn: sessionRef ? vendorDeleteOn(utcDate(ctx.now), retention.ok ? retention.value.value : 0) : null });
        await lockLegalName(w, row.practitionerId, null);
        const e = await ctx.emit(ProfileIdentityVerificationPassed, { identity_verification_id: tid('idv', row.id), method: 'manual_review', document_country: row.documentCountry }, { aggregateId: row.id, subjectPractitionerId: row.practitionerId });
        return e.ok ? ok({ status: 'passed' as const }) : e;
      }
      if (input.outcome === 'request_check') {
        const dr = await ctx.recordDecision({ ...base, action: 'IDV/request_check', reasonCode: PROFILE_REASON_CODES.idvRequestCheck, commitments: ['C4'], facts: { requested_check_code: input.requestedCheckCode } });
        if (!dr.ok) return dr;
        const due = await addBusinessDays(w, calendarId, ctx.now, days.value.value);
        await decideManualReview(w, row.id, { status: 'in_review', decidedBy: ctx.actor.userId as string, decisionRecordId: dr.value.decisionRecordId, requestedCheckCode: input.requestedCheckCode, slaDueAt: due, provider: null, vendorSessionRef: null, vendorDataDeleteOn: null });
        await ctx.recordAudit({ action: 'edit', objectType: 'identity_verification', objectId: row.id, subjectPractitionerId: row.practitionerId, decisionRecordId: dr.value.decisionRecordId, details: { requested_check_code: input.requestedCheckCode } });
        return ok({ status: 'in_review' as const });
      }
      const dr = await ctx.recordDecision({ ...base, action: 'IDV/refer_ts', reasonCode: PROFILE_REASON_CODES.idvReferred, commitments: ['C4'], secondApproverUserId: input.secondApproverUserId });
      if (!dr.ok) return dr;
      await decideManualReview(w, row.id, { status: 'referred', decidedBy: ctx.actor.userId as string, decisionRecordId: dr.value.decisionRecordId, requestedCheckCode: null, slaDueAt: null, provider: null, vendorSessionRef: null, vendorDataDeleteOn: null });
      // `tid('dcr', …)` takes a **uuid**; `dr.value.decisionRecordId` is already `dcr_…` (00 §9.1).
      const e = await ctx.emit(ProfileIdentityVerificationReferred, { identity_verification_id: tid('idv', row.id), decision_record_id: tid('dcr', toUuid(dr.value.decisionRecordId)) }, { aggregateId: row.id, subjectPractitionerId: row.practitionerId });
      return e.ok ? ok({ status: 'referred' as const }) : e;
    });
  },
});

/** profile.RequestLegalNameChange (E-08, E-47): a locked legal name changes only after a new verification. */
export const RequestLegalNameChange = defineCommand({
  name: 'profile.RequestLegalNameChange',
  input: z.object({ newLegalName: z.string().trim().min(1).max(200), reason: z.string().trim().min(1).max(500) }),
  output: z.object({ pending: z.literal(true) }),
  consequential: false,
  errors: [PROFILE_ERRORS.nameChangePending.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    const identity = await findIdentity(ctx.tx, p.value.id);
    if (!identity?.legalNameLockedAt) return fail({ ...PROFILE_ERRORS.fieldLocked, details: { reason: 'not_locked', route: 'DeclareWorkAuthorisation' } });
    if (identity.pendingLegalName) return fail(PROFILE_ERRORS.nameChangePending);
    return ctx.asWriter('profile', async (w) => {
      await setPendingLegalName(w, p.value.id, input.newLegalName, input.reason);
      await ctx.recordAudit({ action: 'edit', objectType: 'practitioner_identity', objectId: p.value.id, subjectPractitionerId: p.value.id, details: { change: 'legal_name_change_requested' } });
      return ok({ pending: true as const });
    });
  },
});

/** profile.ApplyLegalNameChange (staff, manual): DR IDV/name_change; the system path runs inside the IDV pass. */
export const ApplyLegalNameChange = defineCommand({
  name: 'profile.ApplyLegalNameChange',
  input: z.object({ practitionerId: z.uuid(), identityVerificationId: z.uuid(), reasoning: z.string().trim().min(1).max(4000) }),
  output: z.object({ applied: z.literal(true) }),
  consequential: true,
  reasonFamily: 'IDV',
  errors: [PROFILE_ERRORS.nameMismatch.code, PROFILE_ERRORS.conflictExcluded.code],
  authorize: isStaffWith('verification_officer'),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'identity_checks:decide'))) return fail({ code: 'PROFILE.FORBIDDEN', category: 'forbidden' });
    if (await isOwnRowsOfStaff(ctx.tx, ctx.actor.userId as string, input.practitionerId)) return fail(PROFILE_ERRORS.conflictExcluded);
    const row = await findIdv(ctx.tx, input.identityVerificationId);
    if (!row || row.practitionerId !== input.practitionerId || row.status !== 'passed') return fail(PROFILE_ERRORS.nameMismatch);
    return ctx.asWriter('profile', async (w) => {
      const dr = await ctx.recordDecision({ action: 'IDV/name_change', reasonCode: PROFILE_REASON_CODES.idvNameChange, reasoning: input.reasoning, subject: { type: 'practitioner_identity', id: input.practitionerId }, subjectPractitionerId: input.practitionerId, commitments: ['C15'] });
      if (!dr.ok) return dr;
      if (!(await applyPendingLegalName(w, input.practitionerId))) return fail(PROFILE_ERRORS.notFound);
      const e = await ctx.emit(ProfileProfileUpdated, { practitioner_id: tid('prc', input.practitionerId), sections: ['identity'], confirmed: false }, { aggregateId: input.practitionerId, subjectPractitionerId: input.practitionerId });
      return e.ok ? ok({ applied: true as const }) : e;
    });
  },
});

/** Job command (part of `profile.reconcile_identity_sessions`): sessions past the TTL with no capture → abandoned. */
export const AbandonStaleIdentitySessions = defineCommand({
  name: 'profile.AbandonStaleIdentitySessions',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ abandoned: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const ttl = await numberParam(ctx, 'profile.idv_session_ttl_minutes');
    if (!ttl.ok) return ttl;
    const stale = (await staleSessions(ctx.tx, ttl.value.value, input.batchSize)).filter((r) => r.status === 'started');
    const retention = await numberParam(ctx, 'C15.idv_vendor_retention_days');
    return ctx.asWriter('profile', async (w) => {
      for (const r of stale) {
        await applyIdvResult(w, r.id, { status: 'abandoned', failureCode: null, documentCountry: null, documentType: null, nameMatch: null, checksPassed: [], vendorDataDeleteOn: vendorDeleteOn(utcDate(ctx.now), retention.ok ? retention.value.value : 0), decisionRecordId: null, handoffState: null, terminal: true });
      }
      return ok({ abandoned: stale.length });
    });
  },
});

/** Records the vendor deletion receipt for one session after `deleteSubjectData` succeeded (C15, PRF-12). */
export const RecordVendorDeletion = defineCommand({
  name: 'profile.RecordVendorDeletion',
  input: z.object({ identityVerificationId: z.uuid() }),
  output: z.object({ recorded: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const row = await findIdv(ctx.tx, input.identityVerificationId);
    if (!row) return fail(PROFILE_ERRORS.notFound);
    return ctx.asWriter('profile', async (w) => {
      const recorded = await markVendorDeleted(w, row.id);
      if (recorded) await ctx.recordAudit({ action: 'retention_execute', objectType: 'identity_verification', objectId: row.id, subjectPractitionerId: row.practitionerId, details: { vendor: row.provider ?? 'unknown', deleted: true } });
      return ok({ recorded });
    });
  },
});
