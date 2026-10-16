/**
 * Privacy requests (24 §3.2, §4.10, §5.1; C15): a statutory clock from receipt, a companion ticket for the
 * conversation, and a Decision Record on every outcome. Refusal and partial outcomes are two-person (data owner plus
 * Legal) and state how to complain. Identity for an account holder is checked against the address on file, never a
 * new one; no new identity documents are collected (24 §4.10 item 3).
 */
import { SupportPrivacyRequestDecided, SupportPrivacyRequestExtended, SupportPrivacyRequestOpened } from '@pantheons/contracts/support';
import { defineCommand, fail, idempotencyKeySchema, newRefCode, ok, toUuid, type CommandContext } from '@pantheons/kernel';
import { z } from 'zod';
import { SUPPORT_ERRORS } from '../domain/errors';
import { extendedDueAt, isOpenPrivacy, regimeForCountry, statutoryDueAt, type Regime } from '../domain/privacy';
import { startClock, stopClock } from '../infra/clocks';
import { newUuid } from '../infra/db';
import { insertPrivacy, insertPrivacyEvent, privacyById, updatePrivacy, type PrivacyRow } from '../infra/privacy-repo';
import { readNumber } from '../infra/parameters';
import { routeByKey } from '../infra/tickets-repo';
import { openTicketCore } from './_open';
import { isSignedIn, isStaff, isSupportSystem, hasRole } from './authorize';
import { staffCan } from '../infra/authz';

const REGIME_PARAM: Readonly<Record<Regime, string>> = { gdpr: 'support.privacy_response_days.gdpr', uk_gdpr: 'support.privacy_response_days.uk_gdpr', ccpa_cpra: 'support.privacy_response_days.ccpa_cpra', other: 'support.privacy_response_days.other' };
const EXT_PARAM: Readonly<Record<Regime, string>> = { gdpr: 'support.privacy_extension_days.gdpr', uk_gdpr: 'support.privacy_extension_days.uk_gdpr', ccpa_cpra: 'support.privacy_extension_days.ccpa_cpra', other: 'support.privacy_extension_days.other' };

function actorKind(ctx: CommandContext): string {
  return ctx.actor.kind === 'api_key' ? 'system' : ctx.actor.kind;
}

export const OpenPrivacyRequest = defineCommand({
  name: 'support.OpenPrivacyRequest',
  input: z.object({
    requestType: z.enum(['access', 'correct', 'restrict', 'object', 'erase']),
    regime: z.enum(['gdpr', 'uk_gdpr', 'ccpa_cpra', 'other']).optional(),
    residenceCountry: z.string().length(2).optional(),
    description: z.string().trim().max(5000).optional(),
    dataCategories: z.array(z.string().max(60)).max(30).default([]),
    requesterKind: z.enum(['practitioner', 'lab_member', 'visitor', 'authorised_agent']),
    requesterEmail: z.email().max(320).optional(),
    subjectPractitionerId: z.uuid().optional(),
    captchaVerified: z.boolean().optional(),
    // 26 §2.2's own rule (8–255); `max(100)` with no floor let a 1–7 character key through zod and into
    // `ck_idempotency_keys__key`, aborting the transaction with an opaque `25P02` (ADR-0049).
    idempotencyKey: idempotencyKeySchema().optional(),
  }),
  output: z.object({ privacyRequestId: z.uuid(), ref: z.string(), ticketId: z.uuid().nullable(), dueAt: z.string() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.captchaFailed.code, SUPPORT_ERRORS.rateLimited.code, SUPPORT_ERRORS.parameterNotSet.code],
  authorize: (actor) => isSignedIn(actor) || actor.kind === 'anonymous' || hasRole(actor, ['data_owner', 'support_agent']),
  handler: async (ctx, input) => {
    if (ctx.actor.kind === 'anonymous' && input.captchaVerified !== true) return fail(SUPPORT_ERRORS.captchaFailed);
    if (ctx.actor.kind === 'anonymous' && input.requesterEmail === undefined) return fail(SUPPORT_ERRORS.rateLimited);
    const regime: Regime = input.regime ?? regimeForCountry(input.residenceCountry ?? null);
    const days = await readNumber(ctx, REGIME_PARAM[regime]);
    if (!days.ok) return fail({ ...SUPPORT_ERRORS.parameterNotSet, details: { regime } });
    const requesterUserId = ctx.actor.kind === 'practitioner' || ctx.actor.kind === 'lab_member' ? ctx.actor.userId : null;
    const identityStatus = ctx.actor.aal === 'aal2' && requesterUserId !== null ? 'verified_session' : 'pending';
    const route = await routeByKey(ctx.tx, 'privacy');
    if (route === null) return fail(SUPPORT_ERRORS.routeNotAvailable);
    const privacyRequestId = newUuid(ctx.now);
    const ref = newRefCode('PV');
    const dueAt = statutoryDueAt(regime, ctx.now, days.value);
    return ctx.asWriter('support', async (w) => {
      const target = await readNumber(ctx, REGIME_PARAM[regime]);
      if (!target.ok) return target;
      const started = await startClock(w, { clockCode: 'SLA-PRIVACY-RESPONSE', subjectType: 'privacy_request', subjectId: privacyRequestId, targetValue: target.value, parameterVersionRef: `${REGIME_PARAM[regime]}@1`, labOrgId: null, practitionerId: input.subjectPractitionerId ?? ctx.actor.practitionerId ?? null, dueAt, actor: ctx.actor });
      if (!started.ok) return started;
      // The companion conversation ticket (route `privacy`, no ticket clock — the statutory clock is the one that runs).
      const ticket = await openTicketCore(ctx, w, {
        route, audience: ctx.actor.kind === 'lab_member' ? 'lab' : ctx.actor.kind === 'anonymous' ? 'visitor' : 'practitioner', originChannel: ctx.actor.kind === 'anonymous' ? 'public_form' : 'in_app', originPageId: ctx.actor.kind === 'anonymous' ? 'S-14' : 'E-49',
        requesterUserId, requesterPractitionerId: ctx.actor.practitionerId ?? null, requesterEmail: ctx.actor.kind === 'anonymous' ? input.requesterEmail ?? null : null, requesterEmailSha256: null,
        labOrgId: ctx.actor.kind === 'lab_member' ? ctx.actor.labOrgId ?? null : null, projectId: null, subject: `Privacy request: ${input.requestType}`, body: input.description && input.description.length > 0 ? input.description : 'Privacy request.', priority: null,
        links: [{ kind: 'privacy_request', id: privacyRequestId, ref }], fileIds: [], errorRefCode: null, aiAnswerId: null, includeAiAnswer: false, aiAnswerText: null,
        firstMessage: { authorKind: 'requester', visibility: 'public', source: ctx.actor.kind === 'anonymous' ? 'app' : 'app', inboundMessageId: null, emailMessageKeySha256: null },
        startedAt: null, followUpOfTicketId: null, openedDetail: { privacy_ref: ref }, noClock: true,
      });
      if (!ticket.ok) return ticket;
      await insertPrivacy(w, { id: privacyRequestId, ref, requestType: input.requestType, regime, requesterKind: input.requesterKind, requesterUserId, subjectPractitionerId: input.subjectPractitionerId ?? ctx.actor.practitionerId ?? null, requesterEmail: ctx.actor.kind === 'anonymous' ? input.requesterEmail ?? null : null, description: input.description ?? null, dataCategories: input.dataCategories, identityStatus, identityMethod: identityStatus === 'verified_session' ? 'session' : null, receivedAt: ctx.now, clockId: started.value.clockId, dueAt: started.value.dueAt, ticketId: ticket.value.ticketId });
      await insertPrivacyEvent(w, { privacyRequestId, eventType: 'received', fromStatus: null, toStatus: 'received', decisionRecordId: null, detail: { regime, request_type: input.requestType }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      const e = await ctx.emit(SupportPrivacyRequestOpened, { privacy_request_id: privacyRequestId, ref, request_type: input.requestType, regime, ...(input.subjectPractitionerId ?? ctx.actor.practitionerId ? { subject_practitioner_id: input.subjectPractitionerId ?? ctx.actor.practitionerId } : {}), due_at: started.value.dueAt }, { aggregateId: privacyRequestId, subjectPractitionerId: input.subjectPractitionerId ?? ctx.actor.practitionerId ?? null });
      if (!e.ok) return e;
      return ok({ privacyRequestId, ref, ticketId: ticket.value.ticketId, dueAt: started.value.dueAt });
    });
  },
});

async function staffPrivacy(ctx: CommandContext, id: string, decide = false): Promise<PrivacyRow | 'forbidden' | null> {
  const row = await privacyById(ctx.tx, id);
  if (row === null) return null;
  if (!(await staffCan(ctx.tx, decide ? 'privacy_requests:decide' : 'privacy_requests:write'))) return 'forbidden';
  return row;
}

export const RequestPrivacyIdentityCheck = defineCommand({
  name: 'support.RequestPrivacyIdentityCheck',
  input: z.object({ privacyRequestId: z.uuid(), method: z.enum(['email_code', 'idv_reuse', 'agent_authorisation']) }),
  output: z.object({ identityStatus: z.string() }),
  consequential: false,
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    const row = await staffPrivacy(ctx, input.privacyRequestId);
    if (row === null || row === 'forbidden') return fail(row === null ? SUPPORT_ERRORS.notFound : SUPPORT_ERRORS.privacyIdentityUnverified);
    if (row.status !== 'received') return fail(SUPPORT_ERRORS.invalidState);
    return ctx.asWriter('support', async (w) => {
      await updatePrivacy(w, row.id, { status: 'verifying_identity', identity_status: 'pending', identity_method: input.method });
      await insertPrivacyEvent(w, { privacyRequestId: row.id, eventType: 'started', fromStatus: 'received', toStatus: 'verifying_identity', decisionRecordId: null, detail: { method: input.method }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      return ok({ identityStatus: 'pending' });
    });
  },
});

export const VerifyPrivacyRequester = defineCommand({
  name: 'support.VerifyPrivacyRequester',
  input: z.object({ privacyRequestId: z.uuid(), outcome: z.enum(['verified', 'failed']) }),
  output: z.object({ identityStatus: z.string() }),
  consequential: false,
  authorize: (actor) => isStaff(actor) || isSignedIn(actor),
  handler: async (ctx, input) => {
    const row = await privacyById(ctx.tx, input.privacyRequestId);
    if (row === null) return fail(SUPPORT_ERRORS.notFound);
    if (row.status !== 'verifying_identity') return fail(SUPPORT_ERRORS.invalidState);
    return ctx.asWriter('support', async (w) => {
      await updatePrivacy(w, row.id, { identity_status: input.outcome, ...(input.outcome === 'verified' ? { status: 'in_progress' } : {}) });
      await insertPrivacyEvent(w, { privacyRequestId: row.id, eventType: 'identity_checked', fromStatus: 'verifying_identity', toStatus: input.outcome === 'verified' ? 'in_progress' : 'verifying_identity', decisionRecordId: null, detail: { outcome: input.outcome }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      return ok({ identityStatus: input.outcome });
    });
  },
});

export const StartPrivacyRequest = defineCommand({
  name: 'support.StartPrivacyRequest',
  input: z.object({ privacyRequestId: z.uuid() }),
  output: z.object({ started: z.literal(true) }),
  consequential: false,
  errors: [SUPPORT_ERRORS.privacyIdentityUnverified.code],
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    const row = await staffPrivacy(ctx, input.privacyRequestId);
    if (row === null || row === 'forbidden') return fail(row === null ? SUPPORT_ERRORS.notFound : SUPPORT_ERRORS.privacyIdentityUnverified);
    if (row.status !== 'received' || row.identityStatus !== 'verified_session') return fail(SUPPORT_ERRORS.privacyIdentityUnverified);
    const staffId = await (await import('../infra/authz')).currentStaffMemberId(ctx.tx);
    return ctx.asWriter('support', async (w) => {
      await updatePrivacy(w, row.id, { status: 'in_progress', assignee_staff_id: staffId });
      await insertPrivacyEvent(w, { privacyRequestId: row.id, eventType: 'started', fromStatus: 'received', toStatus: 'in_progress', decisionRecordId: null, detail: {}, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      return ok({ started: true as const });
    });
  },
});

export const ExtendPrivacyRequest = defineCommand({
  name: 'support.ExtendPrivacyRequest',
  input: z.object({ privacyRequestId: z.uuid(), reasonCode: z.enum(['complexity', 'number_of_requests']), reasoning: z.string().trim().min(40).max(4000) }),
  output: z.object({ newDueAt: z.string(), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'PRIVACY',
  errors: [SUPPORT_ERRORS.privacyExtensionTooLate.code],
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    const row = await staffPrivacy(ctx, input.privacyRequestId, true);
    if (row === null || row === 'forbidden') return fail(row === null ? SUPPORT_ERRORS.notFound : SUPPORT_ERRORS.secondApproverRequired);
    if (row.status !== 'in_progress') return fail(SUPPORT_ERRORS.privacyExtensionTooLate);
    const extDays = await readNumber(ctx, EXT_PARAM[row.regime]);
    if (!extDays.ok) return extDays;
    const newDueAt = extendedDueAt(row.regime, row.receivedAt, row.dueAt, extDays.value);
    return ctx.asWriter('support', async (w) => {
      const dr = await ctx.recordDecision({ action: 'PRIVACY/extend', reasonCode: `PRIVACY/${input.reasonCode}`, reasoning: input.reasoning, subject: { type: 'privacy_request', id: row.id }, subjectPractitionerId: row.subjectPractitionerId ?? undefined, commitments: ['C15'], facts: { regime: row.regime, new_due_at: newDueAt } });
      if (!dr.ok) return dr;
      const stopped = await stopClock(w, row.clockId, 'extended_with_notice', ctx.actor);
      if (!stopped.ok) return stopped;
      const extTarget = await readNumber(ctx, EXT_PARAM[row.regime]);
      if (!extTarget.ok) return extTarget;
      const started = await startClock(w, { clockCode: 'SLA-PRIVACY-EXTENSION', subjectType: 'privacy_request', subjectId: row.id, targetValue: extTarget.value, parameterVersionRef: `${EXT_PARAM[row.regime]}@1`, labOrgId: null, practitionerId: row.subjectPractitionerId, dueAt: newDueAt, actor: ctx.actor });
      if (!started.ok) return started;
      await updatePrivacy(w, row.id, { status: 'extended', extension_reason_code: input.reasonCode, clock_id: started.value.clockId, due_at: started.value.dueAt });
      await insertPrivacyEvent(w, { privacyRequestId: row.id, eventType: 'extended', fromStatus: 'in_progress', toStatus: 'extended', decisionRecordId: toUuid(dr.value.decisionRecordId), detail: { reason_code: input.reasonCode, new_due_at: started.value.dueAt }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      const e = await ctx.emit(SupportPrivacyRequestExtended, { privacy_request_id: row.id, new_due_at: started.value.dueAt, decision_record_id: dr.value.decisionRecordId }, { aggregateId: row.id, subjectPractitionerId: row.subjectPractitionerId, decisionRecordId: dr.value.decisionRecordId });
      if (!e.ok) return e;
      return ok({ newDueAt: started.value.dueAt, decisionRecordId: toUuid(dr.value.decisionRecordId) });
    });
  },
});

export const RecordPrivacyFulfilment = defineCommand({
  name: 'support.RecordPrivacyFulfilment',
  input: z.object({ privacyRequestId: z.uuid(), refs: z.array(z.object({ module: z.string(), kind: z.string(), id: z.string() })).default([]), responseText: z.string().trim().min(1).max(10_000) }),
  output: z.object({ decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'PRIVACY',
  authorize: (actor) => isStaff(actor) || isSupportSystem(actor),
  handler: async (ctx, input) => {
    const row = await privacyById(ctx.tx, input.privacyRequestId);
    if (row === null) return fail(SUPPORT_ERRORS.notFound);
    if (!isSupportSystem(ctx.actor) && !(await staffCan(ctx.tx, 'privacy_requests:write'))) return fail(SUPPORT_ERRORS.privacyIdentityUnverified);
    if (!isOpenPrivacy(row.status)) return fail(SUPPORT_ERRORS.invalidState);
    return ctx.asWriter('support', async (w) => {
      const dr = await ctx.recordDecision({ action: 'PRIVACY/fulfil', reasonCode: 'PRIVACY/fulfilled', reasoning: input.responseText, subject: { type: 'privacy_request', id: row.id }, subjectPractitionerId: row.subjectPractitionerId ?? undefined, commitments: ['C15'], facts: { refs: input.refs } });
      if (!dr.ok) return dr;
      const stopped = await stopClock(w, row.clockId, 'decided', ctx.actor);
      if (!stopped.ok) return stopped;
      await updatePrivacy(w, row.id, { status: 'fulfilled', decision_record_id: toUuid(dr.value.decisionRecordId), fulfilment_refs: input.refs, closed_at: ctx.now });
      await insertPrivacyEvent(w, { privacyRequestId: row.id, eventType: 'decided', fromStatus: row.status, toStatus: 'fulfilled', decisionRecordId: toUuid(dr.value.decisionRecordId), detail: { outcome: 'fulfilled' }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      const e = await ctx.emit(SupportPrivacyRequestDecided, { privacy_request_id: row.id, outcome: 'fulfilled', decision_record_id: dr.value.decisionRecordId }, { aggregateId: row.id, subjectPractitionerId: row.subjectPractitionerId, decisionRecordId: dr.value.decisionRecordId });
      if (!e.ok) return e;
      return ok({ decisionRecordId: toUuid(dr.value.decisionRecordId) });
    });
  },
});

export const DecidePrivacyRequest = defineCommand({
  name: 'support.DecidePrivacyRequest',
  input: z.object({ privacyRequestId: z.uuid(), outcome: z.enum(['partial', 'refuse']), reasonCode: z.enum(['legal_obligation_to_retain', 'manifestly_unfounded', 'identity_not_verified', 'third_party_rights', 'not_our_data']), reasoning: z.string().trim().min(40).max(4000), responseText: z.string().trim().min(1).max(10_000), secondApproverUserId: z.uuid() }),
  output: z.object({ decisionRecordId: z.uuid(), status: z.string() }),
  consequential: true,
  reasonFamily: 'PRIVACY',
  errors: [SUPPORT_ERRORS.secondApproverRequired.code],
  authorize: (actor) => hasRole(actor, ['data_owner', 'legal_approver']),
  handler: async (ctx, input) => {
    const row = await privacyById(ctx.tx, input.privacyRequestId);
    if (row === null) return fail(SUPPORT_ERRORS.notFound);
    if (!(await staffCan(ctx.tx, 'privacy_requests:decide'))) return fail(SUPPORT_ERRORS.secondApproverRequired);
    if (!isOpenPrivacy(row.status)) return fail(SUPPORT_ERRORS.invalidState);
    if (input.secondApproverUserId === ctx.actor.userId) return fail(SUPPORT_ERRORS.secondApproverRequired);
    const status = input.outcome === 'partial' ? 'partially_fulfilled' : 'refused';
    return ctx.asWriter('support', async (w) => {
      const dr = await ctx.recordDecision({ action: input.outcome === 'partial' ? 'PRIVACY/partial' : 'PRIVACY/refuse', reasonCode: `PRIVACY/${input.reasonCode}`, reasoning: input.reasoning, subject: { type: 'privacy_request', id: row.id }, subjectPractitionerId: row.subjectPractitionerId ?? undefined, secondApproverUserId: input.secondApproverUserId, commitments: ['C15'], reviewRoute: { type: 'supervisory_authority', slaCode: 'SLA-PRIVACY-RESPONSE' }, facts: { outcome: status } });
      if (!dr.ok) return dr;
      const stopped = await stopClock(w, row.clockId, 'decided', ctx.actor);
      if (!stopped.ok) return stopped;
      await updatePrivacy(w, row.id, { status, decision_record_id: toUuid(dr.value.decisionRecordId), closed_at: ctx.now });
      await insertPrivacyEvent(w, { privacyRequestId: row.id, eventType: 'decided', fromStatus: row.status, toStatus: status, decisionRecordId: toUuid(dr.value.decisionRecordId), detail: { outcome: status, reason_code: input.reasonCode }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      const e = await ctx.emit(SupportPrivacyRequestDecided, { privacy_request_id: row.id, outcome: status, decision_record_id: dr.value.decisionRecordId }, { aggregateId: row.id, subjectPractitionerId: row.subjectPractitionerId, decisionRecordId: dr.value.decisionRecordId });
      if (!e.ok) return e;
      return ok({ decisionRecordId: toUuid(dr.value.decisionRecordId), status });
    });
  },
});

export const WithdrawPrivacyRequest = defineCommand({
  name: 'support.WithdrawPrivacyRequest',
  input: z.object({ privacyRequestId: z.uuid() }),
  output: z.object({ withdrawn: z.literal(true) }),
  consequential: false,
  authorize: (actor) => isSignedIn(actor),
  handler: async (ctx, input) => {
    const row = await privacyById(ctx.tx, input.privacyRequestId);
    if (row === null || row.requesterUserId !== ctx.actor.userId) return fail(SUPPORT_ERRORS.notFound);
    if (!isOpenPrivacy(row.status)) return fail(SUPPORT_ERRORS.invalidState);
    return ctx.asWriter('support', async (w) => {
      const stopped = await stopClock(w, row.clockId, 'withdrawn_by_requester', ctx.actor);
      if (!stopped.ok) return stopped;
      await updatePrivacy(w, row.id, { status: 'withdrawn', closed_at: ctx.now });
      await insertPrivacyEvent(w, { privacyRequestId: row.id, eventType: 'withdrawn', fromStatus: row.status, toStatus: 'withdrawn', decisionRecordId: null, detail: {}, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      return ok({ withdrawn: true as const });
    });
  },
});
