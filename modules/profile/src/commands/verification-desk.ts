/**
 * The verification desk and the registry path (11 §3.3, §4.3, §4.4, §4.7; A-04, E-07; C16, C4, C11):
 * RecordCredentialVerification (staff officer or the system for an exact registry match, expiry and registry outages),
 * the two-person forgery referral, and the expiry and re-check jobs.
 */
import { defineCommand, fail, isSystem, ok, toUuid, type CommandContext, type CommitmentId, type DbTransaction, type Result } from '@pantheons/kernel';
import {
  ProfileCredentialDisciplineFlagFound,
  ProfileCredentialExpired,
  ProfileCredentialForgerySuspected,
  ProfileCredentialNeedsAttention,
  ProfileCredentialUnverifiable,
  ProfileCredentialVerified,
} from '@pantheons/contracts/profile';
import { z } from 'zod';
import {
  ATTENTION_CODES,
  checkVerificationRules,
  credentialMatchV1Schema,
  decisionActionFor,
  isPastExpiry,
  nextCredentialStatus,
  nextRecheckOn,
  PROFILE_REASON_CODES,
  VERIFICATION_METHODS,
  type VerificationResult,
} from '../domain/credentials';
import { PROFILE_ERRORS } from '../domain/errors';
import { attachEvidence, fileFacts, numberParam, pauseClock, stopClock } from '../infra/kernel';
import { expiringCredentials, findCredential, insertVerification, latestVerification, recheckDue, setCredentialState, setPendingReferral, type CredentialRow } from '../infra/credentials-repo';
import { findCredentialType, findRegistry } from '../infra/taxonomy-repo';
import { isOwnRowsOfStaff, isStaffWith, staffCan } from './authorize';
import { clockActor, tid, utcDate } from './support';

export const EXPIRE_CREDENTIALS_JOB = 'profile.expire_credentials';
export const RECHECK_CREDENTIALS_JOB = 'profile.recheck_credentials';

const reasonFor: Partial<Record<VerificationResult, string>> = {
  verified: PROFILE_REASON_CODES.credVerified,
  verified_with_note: PROFILE_REASON_CODES.credVerifiedWithNote,
  needs_attention: PROFILE_REASON_CODES.credRequestInfo,
  unverifiable: PROFILE_REASON_CODES.credUnverifiable,
  expired: PROFILE_REASON_CODES.credExpired,
  forgery_referred: PROFILE_REASON_CODES.credForgery,
};

/** The credential's status for a result, allowing a scheduled re-check of a verified credential (11 §4.7). */
async function effectiveStatus(tx: DbTransaction, c: CredentialRow) {
  if (c.status !== 'verified') return c.status;
  const latest = await latestVerification(tx, c.id);
  return latest && latest.attemptKind === 'scheduled_recheck' && (latest.result === 'pending' || latest.result === 'registry_unavailable') ? 'checking' : c.status;
}

const recordInput = z.object({
  credentialId: z.uuid(),
  method: z.enum(VERIFICATION_METHODS),
  result: z.enum(['verified', 'verified_with_note', 'needs_attention', 'unverifiable', 'expired', 'registry_unavailable']),
  evidenceFileId: z.uuid().nullable().default(null),
  evidenceGrade: z.enum(['primary', 'secondary']).nullable().default(null),
  registryId: z.uuid().nullable().default(null),
  registryCheckedAt: z.iso.datetime({ offset: true }).nullable().default(null),
  matchSummary: credentialMatchV1Schema.nullable().default(null),
  attentionCode: z.enum(ATTENTION_CODES).nullable().default(null),
  attentionDetail: z.string().trim().max(500).nullable().default(null),
  reasoning: z.string().trim().min(1).max(4000).default('Recorded from the primary-source check described by the method and evidence.'),
  reasonCode: z.string().regex(/^CRED\/[a-z_]+$/).optional(),
});

type RecordInput = z.output<typeof recordInput>;

/** The body of RecordCredentialVerification, shared by the staff desk and the system registry path. */
export async function recordVerification(ctx: CommandContext, input: RecordInput): Promise<Result<{ verificationId: string; status: string }>> {
  const c = await findCredential(ctx.tx, input.credentialId);
  if (!c) return fail(PROFILE_ERRORS.notFound);
  const staff = ctx.actor.kind === 'staff';
  if (staff) {
    if (!(await staffCan(ctx.tx, 'credentials:decide', c.fieldId))) return fail({ code: 'PROFILE.FORBIDDEN', category: 'forbidden' });
    if (await isOwnRowsOfStaff(ctx.tx, ctx.actor.userId as string, c.practitionerId)) return fail(PROFILE_ERRORS.conflictExcluded);
  }
  const exact = input.matchSummary !== null && input.matchSummary.name === 'exact' && input.matchSummary.number === 'exact' && input.matchSummary.status === 'active' && !input.matchSummary.disciplineFlag;
  const rule = checkVerificationRules({ method: input.method, result: input.result, evidenceGrade: input.evidenceGrade, registryId: input.registryId, evidenceFileId: input.evidenceFileId, decidedByKind: staff ? 'staff' : 'system', exactRegistryMatch: exact, attentionCode: input.attentionCode });
  if (rule === 'method_required') return fail(PROFILE_ERRORS.methodRequired);
  if (rule === 'evidence_required' || rule === 'grade_invalid') return fail({ ...PROFILE_ERRORS.evidenceRequired, details: { missing: rule === 'grade_invalid' ? ['evidence_grade'] : ['evidence_file', 'evidence_grade'] } });
  if (rule === 'human_actor_required') return fail(PROFILE_ERRORS.humanActorRequired);
  if (rule === 'attention_code_required') return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation', details: { missing: ['attention_code'] } });
  const status = await effectiveStatus(ctx.tx, c);
  const next = input.result === 'registry_unavailable' ? (status === 'checking' ? 'checking' : null) : nextCredentialStatus(status, { kind: 'result', result: input.result });
  if (next === null) return fail(PROFILE_ERRORS.invalidTransition);
  if (input.registryId && !(await findRegistry(ctx.tx, input.registryId))) return fail(PROFILE_ERRORS.notFound);
  const evidenceFile = input.evidenceFileId ? await fileFacts(ctx.tx, input.evidenceFileId) : null;
  if (input.evidenceFileId && (!evidenceFile || evidenceFile.bucket !== 'evidence')) return fail(PROFILE_ERRORS.evidenceRequired);
  const type = await findCredentialType(ctx.tx, c.credentialTypeId);
  const recheckDays = await numberParam(ctx, 'profile.credential_recheck_days');
  if (!recheckDays.ok) return recheckDays;

  return ctx.asWriter('profile', async (w) => {
    let evidenceItemId: string | null = null;
    if (input.evidenceFileId) {
      const item = await attachEvidence(w, { fileId: input.evidenceFileId, practitionerId: c.practitionerId, capturedBy: { kind: staff ? 'staff' : 'system', userId: ctx.actor.userId }, description: null, mediaKind: evidenceFile?.mimeType === 'application/json' ? 'json_snapshot' : 'document', correlationId: ctx.actor.correlationId, sourceRef: { type: 'credential', id: c.id } });
      if (!item.ok) return item;
      evidenceItemId = item.value;
    }
    const action = decisionActionFor(input.result);
    let drId: string | null = null;
    if (action) {
      const commitments: CommitmentId[] = input.result === 'unverifiable' ? ['C16', 'C4'] : input.result === 'verified' || input.result === 'verified_with_note' ? ['C16', 'C11'] : ['C16'];
      const dr = await ctx.recordDecision({
        action,
        reasonCode: input.reasonCode ?? (reasonFor[input.result] as string),
        reasoning: input.reasoning,
        evidence: evidenceItemId ? [{ evidenceItemId, visible: true }] : [],
        subject: { type: 'credential', id: c.id },
        subjectPractitionerId: c.practitionerId,
        commitments,
        ...(c.fieldId ? { actorFieldId: c.fieldId } : {}),
        facts: { method: input.method, result: input.result, evidence_grade: input.evidenceGrade, registry_id: input.registryId },
      });
      if (!dr.ok) return dr;
      drId = toUuid(dr.value.decisionRecordId);
    }
    const latest = await latestVerification(w, c.id);
    const vid = await insertVerification(w, {
      credentialId: c.id, attemptKind: latest?.attemptKind ?? 'initial', method: input.method, result: input.result, evidenceGrade: input.result.startsWith('verified') ? input.evidenceGrade : null,
      registryId: input.registryId, registryCheckedAt: input.registryCheckedAt, matchSummary: input.matchSummary, evidenceItemId, decisionRecordId: drId,
      decidedByKind: staff ? 'staff' : 'system', decidedBy: staff ? ctx.actor.userId : null, secondApproverId: null, recordedBy: ctx.actor.userId,
    });
    const ca = clockActor(ctx);
    const today = utcDate(ctx.now);
    switch (input.result) {
      case 'verified':
      case 'verified_with_note':
        await setCredentialState(w, c.id, { status: 'verified', currentVerificationId: vid, verified: true, nextRecheckOn: type?.category === 'licence' || type?.hasExpiry ? nextRecheckOn(today, recheckDays.value.value) : null });
        if (c.slaClockId) await stopClock(w, c.slaClockId, 'verified', ca);
        break;
      case 'needs_attention':
        await setCredentialState(w, c.id, { status: 'needs_attention', currentVerificationId: c.status === 'verified' ? null : vid, attentionCode: input.attentionCode, attentionDetail: input.attentionDetail });
        // `waiting_for_practitioner_documents`, the reason `SLA-CRED-VERIFY` actually allows
        // (`20261010400000_platform_calendar_readers_and_clock_catalogue.sql:280`; 26 §2.2 gives it as the
        // example). `waiting_for_practitioner` is `SLA-PAY-DISPUTE`'s reason and `platform.pause_clock`
        // refuses it here with `PLATFORM.PAUSE_REASON_NOT_ALLOWED` (22023), which rolled the whole command
        // back — so no credential could ever enter `needs_attention` and the E-03/E-07 loop was dead.
        if (c.slaClockId && drId) await pauseClock(w, c.slaClockId, 'waiting_for_practitioner_documents', drId, ca);
        break;
      case 'unverifiable':
        await setCredentialState(w, c.id, { status: 'unverifiable', currentVerificationId: vid });
        if (c.slaClockId) await stopClock(w, c.slaClockId, 'unverifiable', ca);
        break;
      case 'expired':
        await setCredentialState(w, c.id, { status: 'expired', currentVerificationId: vid });
        if (c.slaClockId) await stopClock(w, c.slaClockId, 'expired', ca);
        break;
      case 'registry_unavailable':
        // The clock keeps running: we never pause for our vendor's outage (A-04).
        break;
    }
    await ctx.recordAudit({ action: 'edit', objectType: 'credential', objectId: c.id, subjectPractitionerId: c.practitionerId, decisionRecordId: drId, details: { result: input.result, method: input.method } });
    const meta = { aggregateId: c.id, subjectPractitionerId: c.practitionerId };
    if (input.result === 'verified' || input.result === 'verified_with_note') {
      const e = await ctx.emit(ProfileCredentialVerified, { credential_id: tid('crd', c.id), credential_type_id: tid('cty', c.credentialTypeId), field_id: c.fieldId ? tid('fld', c.fieldId) : tid('cty', c.credentialTypeId), method: input.method, evidence_grade: input.evidenceGrade, verified_at: ctx.now, expires_on: c.expiresOn as string }, meta);
      if (!e.ok) return e;
    } else if (input.result === 'needs_attention') {
      const e = await ctx.emit(ProfileCredentialNeedsAttention, { credential_id: tid('crd', c.id), attention_code: input.attentionCode }, meta);
      if (!e.ok) return e;
    } else if (input.result === 'unverifiable') {
      const e = await ctx.emit(ProfileCredentialUnverifiable, { credential_id: tid('crd', c.id), decision_record_id: tid('dcr', drId as string) }, meta);
      if (!e.ok) return e;
    } else if (input.result === 'expired') {
      const e = await ctx.emit(ProfileCredentialExpired, { credential_id: tid('crd', c.id), basis: 'registry_lapsed', decision_record_id: tid('dcr', drId as string) }, meta);
      if (!e.ok) return e;
    }
    if (input.matchSummary?.disciplineFlag && input.registryId) {
      // Never an automatic decline: the flag goes to T&S and the desk (A-04).
      const e = await ctx.emit(ProfileCredentialDisciplineFlagFound, { credential_id: tid('crd', c.id), registry_id: tid('rgy', input.registryId) }, meta);
      if (!e.ok) return e;
    }
    return ok({ verificationId: vid, status: next });
  });
}

/** profile.RecordCredentialVerification (A-04; system for exact registry matches, expiry and outages). */
export const RecordCredentialVerification = defineCommand({
  name: 'profile.RecordCredentialVerification',
  input: recordInput,
  output: z.object({ verificationId: z.uuid(), status: z.string() }),
  consequential: true,
  reasonFamily: 'CRED',
  commitments: ['C16', 'C4', 'C11'],
  errors: [PROFILE_ERRORS.evidenceRequired.code, PROFILE_ERRORS.methodRequired.code, PROFILE_ERRORS.humanActorRequired.code, PROFILE_ERRORS.conflictExcluded.code],
  authorize: (actor) => isSystem(actor) || isStaffWith('verification_officer')(actor),
  handler: async (ctx, input) => {
    // A registry outage decides nothing and records no DR: it has its own command (RecordRegistryUnavailable).
    if (input.result === 'registry_unavailable') return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation', details: { result: 'registry_unavailable' } });
    return recordVerification(ctx, input);
  },
});

/** Same body as RecordCredentialVerification for `registry_unavailable` only: no decision, no DR (11 §3.3). */
export const RecordRegistryUnavailable = defineCommand({
  name: 'profile.RecordRegistryUnavailable',
  input: z.object({ credentialId: z.uuid(), registryId: z.uuid() }),
  output: z.object({ verificationId: z.uuid(), status: z.string() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: (ctx, input) => recordVerification(ctx, recordInput.parse({ credentialId: input.credentialId, method: 'registry_api', result: 'registry_unavailable', registryId: input.registryId })),
});

/** profile.ProposeForgeryReferral (A-04): stores the proposal; the verification row is written only on approval. */
export const ProposeForgeryReferral = defineCommand({
  name: 'profile.ProposeForgeryReferral',
  input: z.object({ credentialId: z.uuid(), evidenceFileId: z.uuid(), reasoning: z.string().trim().min(1).max(4000) }),
  output: z.object({ pending: z.literal(true) }),
  consequential: false,
  errors: [PROFILE_ERRORS.referralPending.code, PROFILE_ERRORS.evidenceRequired.code, PROFILE_ERRORS.conflictExcluded.code],
  authorize: isStaffWith('verification_officer'),
  handler: async (ctx, input) => {
    const c = await findCredential(ctx.tx, input.credentialId);
    if (!c) return fail(PROFILE_ERRORS.notFound);
    if (!(await staffCan(ctx.tx, 'credentials:decide', c.fieldId))) return fail({ code: 'PROFILE.FORBIDDEN', category: 'forbidden' });
    if (await isOwnRowsOfStaff(ctx.tx, ctx.actor.userId as string, c.practitionerId)) return fail(PROFILE_ERRORS.conflictExcluded);
    if (c.status !== 'checking') return fail(PROFILE_ERRORS.invalidTransition);
    if (c.pendingReferralBy) return fail(PROFILE_ERRORS.referralPending);
    const file = await fileFacts(ctx.tx, input.evidenceFileId);
    if (!file || file.bucket !== 'evidence') return fail(PROFILE_ERRORS.evidenceRequired);
    return ctx.asWriter('profile', async (w) => {
      const item = await attachEvidence(w, { fileId: input.evidenceFileId, practitionerId: c.practitionerId, capturedBy: { kind: 'staff', userId: ctx.actor.userId }, description: input.reasoning.slice(0, 500), mediaKind: 'document', correlationId: ctx.actor.correlationId, sourceRef: { type: 'credential', id: c.id } });
      if (!item.ok) return item;
      await setPendingReferral(w, c.id, ctx.actor.userId, item.value);
      await ctx.recordAudit({ action: 'edit', objectType: 'credential', objectId: c.id, subjectPractitionerId: c.practitionerId, details: { change: 'forgery_referral_proposed' } });
      return ok({ pending: true as const });
    });
  },
});

/** profile.ApproveForgeryReferral (A-04, two-person rule): approver ≠ proposer; DR CRED/refer_forgery; clock paused. */
export const ApproveForgeryReferral = defineCommand({
  name: 'profile.ApproveForgeryReferral',
  input: z.object({ credentialId: z.uuid(), approve: z.boolean(), reasoning: z.string().trim().min(1).max(4000) }),
  output: z.object({ outcome: z.enum(['referred', 'rejected']) }),
  consequential: true,
  reasonFamily: 'CRED',
  commitments: ['C4', 'C16'],
  errors: [PROFILE_ERRORS.sameApprover.code, PROFILE_ERRORS.conflictExcluded.code],
  authorize: isStaffWith('verification_officer', 'ts_lead'),
  handler: async (ctx, input) => {
    const c = await findCredential(ctx.tx, input.credentialId);
    if (!c || !c.pendingReferralBy || !c.pendingReferralEvidenceItemId) return fail(PROFILE_ERRORS.notFound);
    if (c.pendingReferralBy === ctx.actor.userId) return fail(PROFILE_ERRORS.sameApprover);
    if (await isOwnRowsOfStaff(ctx.tx, ctx.actor.userId as string, c.practitionerId)) return fail(PROFILE_ERRORS.conflictExcluded);
    const proposer = c.pendingReferralBy;
    const evidenceItemId = c.pendingReferralEvidenceItemId;
    return ctx.asWriter('profile', async (w) => {
      if (!input.approve) {
        await setPendingReferral(w, c.id, null, null);
        // A rejected proposal changes no outcome; it is still a decision about the proposal, recorded with a DR.
        const dr = await ctx.recordDecision({ action: 'CRED/refer_forgery', reasonCode: PROFILE_REASON_CODES.credForgery, reasoning: input.reasoning, evidence: [{ evidenceItemId, visible: true }], subject: { type: 'credential', id: c.id }, subjectPractitionerId: c.practitionerId, commitments: ['C4', 'C16'], facts: { outcome: 'rejected', proposed_by: proposer } });
        if (!dr.ok) return dr;
        await ctx.recordAudit({ action: 'edit', objectType: 'credential', objectId: c.id, subjectPractitionerId: c.practitionerId, decisionRecordId: dr.value.decisionRecordId, details: { change: 'forgery_referral_rejected' } });
        return ok({ outcome: 'rejected' as const });
      }
      const dr = await ctx.recordDecision({
        action: 'CRED/refer_forgery', reasonCode: PROFILE_REASON_CODES.credForgery, reasoning: input.reasoning,
        evidence: [{ evidenceItemId, visible: true }], subject: { type: 'credential', id: c.id },
        subjectPractitionerId: c.practitionerId, commitments: ['C4', 'C16'], secondApproverUserId: ctx.actor.userId as string, facts: { proposed_by: proposer },
      });
      if (!dr.ok) return dr;
      // `ctx.recordDecision` answers the **typed** id `dcr_…` (00 §9.1). Converted once, here, so only one
      // form of the id exists below: the uuid for the uuid sinks, and `tid('dcr', …)` for the event payload.
      // Passing the typed id back into `tid('dcr', …)` is `TypeError: Not a UUID: dcr_…` (the same shape as
      // the correct site at line 119 above).
      const drUuid = toUuid(dr.value.decisionRecordId);
      const latest = await latestVerification(w, c.id);
      await insertVerification(w, { credentialId: c.id, attemptKind: latest?.attemptKind ?? 'initial', method: latest?.method ?? 'document_review', result: 'forgery_referred', evidenceGrade: null, registryId: latest?.registryId ?? null, registryCheckedAt: null, matchSummary: null, evidenceItemId, decisionRecordId: drUuid, decidedByKind: 'staff', decidedBy: proposer, secondApproverId: ctx.actor.userId, recordedBy: ctx.actor.userId });
      await setPendingReferral(w, c.id, null, null);
      if (c.slaClockId) await pauseClock(w, c.slaClockId, 'referred_to_trust_and_safety', drUuid, clockActor(ctx));
      const e = await ctx.emit(ProfileCredentialForgerySuspected, { credential_id: tid('crd', c.id), decision_record_id: tid('dcr', drUuid) }, { aggregateId: c.id, subjectPractitionerId: c.practitionerId });
      return e.ok ? ok({ outcome: 'referred' as const }) : e;
    });
  },
});

/**
 * Job `profile.expire_credentials` (11 §4.7): verified credentials past `expires_on` → expired with DR CRED/expire
 * (system actor, factual rule; open question 5). The notice is a renewal prompt, never an account review (D-42).
 */
export const ExpireCredential = defineCommand({
  name: 'profile.ExpireCredential',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ expired: z.number().int().nonnegative() }),
  // A batch: one DR CRED/expire per credential it expires (a run with nothing due decides nothing).
  consequential: false,
  authorize: (actor) => isSystem(actor, EXPIRE_CREDENTIALS_JOB),
  handler: async (ctx, input) => {
    const today = utcDate(ctx.now);
    const due = (await expiringCredentials(ctx.tx, today, input.batchSize)).filter((c) => isPastExpiry(c.expiresOn, today));
    return ctx.asWriter('profile', async (w) => {
      for (const c of due) {
        const dr = await ctx.recordDecision({ action: 'CRED/expire', reasonCode: PROFILE_REASON_CODES.credExpired, reasoning: `The credential's expiry date ${c.expiresOn} has passed.`, subject: { type: 'credential', id: c.id }, subjectPractitionerId: c.practitionerId, commitments: ['C16'], proposedByRule: 'profile.expire_credentials@v1', facts: { basis: 'expiry_date', expires_on: c.expiresOn } });
        if (!dr.ok) return dr;
        const vid = await insertVerification(w, { credentialId: c.id, attemptKind: 'scheduled_recheck', method: c.method ?? 'document_review', result: 'expired', evidenceGrade: null, registryId: null, registryCheckedAt: null, matchSummary: null, evidenceItemId: null, decisionRecordId: toUuid(dr.value.decisionRecordId), decidedByKind: 'system', decidedBy: null, secondApproverId: null, recordedBy: null });
        await setCredentialState(w, c.id, { status: 'expired', currentVerificationId: vid });
        // `tid('dcr', …)` takes a **uuid**; `dr.value.decisionRecordId` is already `dcr_…` (00 §9.1). The meta
        // field is the one place that does take the typed form.
        const e = await ctx.emit(ProfileCredentialExpired, { credential_id: tid('crd', c.id), basis: 'expiry_date', decision_record_id: tid('dcr', toUuid(dr.value.decisionRecordId)) }, { aggregateId: c.id, subjectPractitionerId: c.practitionerId, decisionRecordId: dr.value.decisionRecordId });
        if (!e.ok) return e;
      }
      return ok({ expired: due.length });
    });
  },
});

/**
 * Job `profile.recheck_credentials` (11 §4.7): a `scheduled_recheck` pending row per due credential, capped per run by
 * `profile.recheck_daily_cap`; the credential stays verified until the new result.
 */
export const RecheckCredentials = defineCommand({
  name: 'profile.RecheckCredentials',
  input: z.object({}),
  output: z.object({ started: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, RECHECK_CREDENTIALS_JOB),
  handler: async (ctx) => {
    const cap = await numberParam(ctx, 'profile.recheck_daily_cap');
    if (!cap.ok) return cap;
    const due = await recheckDue(ctx.tx, utcDate(ctx.now), cap.value.value);
    return ctx.asWriter('profile', async (w) => {
      for (const c of due) {
        await insertVerification(w, { credentialId: c.id, attemptKind: 'scheduled_recheck', method: c.method ?? 'document_review', result: 'pending', evidenceGrade: null, registryId: c.method === 'registry_api' || c.method === 'registry_manual' ? c.registryId : null, registryCheckedAt: null, matchSummary: null, evidenceItemId: null, decisionRecordId: null, decidedByKind: 'system', decidedBy: null, secondApproverId: null, recordedBy: null });
      }
      return ok({ started: due.length });
    });
  },
});
