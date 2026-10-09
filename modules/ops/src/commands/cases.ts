/**
 * T&S cases (25 §3.2, §4.2 steps 1–2, §5.1 "Cases"): open, assign, findings, the evidence locker, the practitioner's
 * account and closure. Restriction proposals live in `proposals.ts`, fraud findings in `fraud.ts`. Every staff command
 * refuses an actor who is the case's subject or in its conflict exclusions (OTS-15).
 */
import { OpsCaseClosed, OpsCaseOpened } from '@pantheons/contracts/ops';
import { defineCommand, fail, formatTypedId, ok, toUuid, type CommandContext, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { disclosureModeFor } from '../domain/parameters';
import { OPS_REASON } from '../domain/reason-codes';
import { CASE_OUTCOMES, closeOutcomeAllowed, type CaseOutcome } from '../domain/state-machines';
import * as cases from '../infra/cases-repo';
import { commitmentParameter, practitionerFacts, putText } from '../infra/db';
import { attachEvidence, computeConflictExclusions, isExcluded, openAccountReview, roleOf, stopOpsClock } from '../infra/kernel';
import * as signals from '../infra/signals-repo';
import { callUpstream, RenderPractitionerNotice } from '../infra/upstream';
import { assertSeparationOfDuties } from '@pantheons/contracts/ops';
import { addBusinessDays, addDaysIso, audit, errorsOf, idempotencyKey, isStaffWith, isSystemFor, ofail, onceForKey, requireCommitmentParameter } from './support';

const uuid = z.uuid();
const CASE_TYPES = ['fraud', 'impersonation', 'account_sharing', 'undisclosed_ai_use', 'confidentiality', 'harassment'] as const;
export const TS_ROLES = ['ts_investigator', 'ts_lead'] as const;

/** RESTRICT reason code that matches a case type (for practitioner-facing notices). */
export const RESTRICT_CODE_FOR: Readonly<Record<string, string>> = {
  fraud: 'RESTRICT/payment_fraud',
  impersonation: 'RESTRICT/identity_mismatch',
  account_sharing: 'RESTRICT/account_sharing',
  undisclosed_ai_use: 'RESTRICT/undisclosed_ai_use',
  confidentiality: 'RESTRICT/confidentiality_breach',
  harassment: 'RESTRICT/harassment',
};

/** Loads a case and refuses an actor who is excluded from it or is its subject (OTS-15). */
export async function caseForActor(ctx: CommandContext, caseId: string): Promise<Result<cases.CaseRow>> {
  const c = await cases.findCase(ctx.tx, caseId);
  if (!c) return ofail('notFound');
  if (ctx.actor.kind === 'staff') {
    if (await isExcluded(ctx.tx, c.id, ctx.actor.userId)) return ofail('actorExcluded');
    const subject = await practitionerFacts(ctx.tx, c.subjectPractitionerId);
    if (subject.userId !== null && subject.userId === ctx.actor.userId) return ofail('actorExcluded');
  }
  return ok(c);
}

/** 25 §4.2 step 1: with disclosure `at_opening` (or the parameter unset) no other step comes before the account request. */
export async function accountRequestGate(ctx: CommandContext, c: cases.CaseRow): Promise<Result<void>> {
  if (c.accountRequestStatus !== 'not_requested') return ok(undefined);
  const p = await commitmentParameter<unknown>(ctx.tx, 'C4.investigation_disclosure_mode', ctx.now);
  const mode = p === null ? null : disclosureModeFor(p.value, c.caseType);
  // [decided in build] An unset parameter is read as `at_opening` (the practitioner is told before anything else).
  return mode === 'at_proposal' ? ok(undefined) : ofail('practitionerAccountMissing', { disclosure: mode ?? 'parameter_unset' });
}

export const OpenCase = defineCommand({
  name: 'ops.OpenCase',
  consequential: true,
  reasonFamily: 'TS-CASE',
  input: z.object({
    caseType: z.enum(CASE_TYPES),
    signalIds: z.array(uuid).max(50).default([]),
    subjectPractitionerId: uuid.optional(),
    origin: z.enum(['signal', 'quality_investigation', 'credential_forgery', 'staff']).default('signal'),
    originRef: z.string().max(120).optional(),
    labOrgId: uuid.optional(),
    caseGroupId: uuid.optional(),
    reasoning: z.string().trim().min(40).max(4000),
    assignToMe: z.boolean().default(true),
    evidence: z.array(z.object({ evidenceItemId: uuid, role: z.enum(['rule_output', 'corroborating', 'primary', 'analysis']), isDetectorOutput: z.boolean().default(false) })).max(50).default([]),
    idempotencyKey,
  }),
  output: z.object({ caseId: uuid, ref: z.string(), decisionRecordId: z.string() }),
  errors: errorsOf('actorExcluded', 'signalNotOpen', 'validation'),
  authorize: (actor) => isStaffWith(actor, [...TS_ROLES]) || isSystemFor(actor, ['ops.on_authenticity_finding', 'ops.on_forgery_suspected']),
  handler: async (ctx, input) => {
    const loaded: signals.SignalRow[] = [];
    for (const id of input.signalIds) {
      const s = await signals.findSignal(ctx.tx, id);
      if (!s || s.status !== 'new') return ofail('signalNotOpen', { signalId: id });
      loaded.push(s);
    }
    const subjectId = input.subjectPractitionerId ?? loaded[0]?.subjectPractitionerId;
    if (!subjectId) return ofail('validation', { field: 'subjectPractitionerId' });
    if (loaded.some((s) => s.subjectPractitionerId !== subjectId)) return ofail('validation', { field: 'signalIds', reason: 'one subject per case' });
    if (loaded.length === 0 && !input.originRef) return ofail('validation', { field: 'originRef', reason: 'a signal or an origin reference' });
    const subject = await practitionerFacts(ctx.tx, subjectId);
    if (ctx.actor.kind === 'staff' && subject.userId === ctx.actor.userId) return ofail('actorExcluded');
    const caseId = await cases.newId(ctx.tx);
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const dr = await ctx.recordDecision({
          action: 'TS-CASE/open', reasonCode: OPS_REASON.caseOpened, reasoning: input.reasoning, subject: { type: 'ts_case', id: caseId },
          subjectPractitionerId: subjectId, ...(input.labOrgId ? { labOrgId: input.labOrgId } : {}), case: { type: 'ts_case', id: caseId }, commitments: ['C4'],
          facts: { case_type: input.caseType, origin: input.origin, signals: input.signalIds.length },
        });
        if (!dr.ok) return dr;
        const assignee = ctx.actor.kind === 'staff' && input.assignToMe ? ctx.actor.userId : null;
        const ins = await cases.insertCase(w, { id: caseId, caseType: input.caseType, subjectPractitionerId: subjectId, labOrgId: input.labOrgId ?? loaded[0]?.labOrgId ?? null, caseGroupId: input.caseGroupId ?? null, origin: input.origin, originRef: input.originRef ?? null, assignedInvestigatorId: assignee, openedDrId: toUuid(dr.value.decisionRecordId) });
        if (!ins.ok) return ins;
        const ref = ins.value[0]?.ref as string;
        const ex = await computeConflictExclusions(w, caseId, subject.userId ? [{ userId: subject.userId, rule: 'is_subject' }] : []);
        if (!ex.ok) return ex;
        const set = await cases.updateCase(w, caseId, 'investigating', { conflict_exclusion_set_id: caseId });
        if (!set.ok) return set;
        for (const s of loaded) {
          const t = await signals.triageSignal(w, s.id, caseId, true);
          if (!t.ok) return t;
          if (!t.value) return ofail('signalNotOpen', { signalId: s.id });
          const stopped = await stopOpsClock(w, await signals.openClockOf(w, 'SLA-TS-TRIAGE', 'ts_signal', s.id), 'triaged_to_case', ctx.actor);
          if (!stopped.ok) return stopped;
        }
        for (const e of input.evidence) {
          const l = await cases.linkEvidence(w, { caseId, findingId: null, evidenceItemId: e.evidenceItemId, role: e.role, isDetectorOutput: e.role === 'rule_output' || e.isDetectorOutput, visible: true, redactionReasonCode: null, action: 'link', unlinkReasonCode: null });
          if (!l.ok) return l;
        }
        const emitted = await ctx.emit(OpsCaseOpened, { case_id: formatTypedId("cas", caseId), case_type: input.caseType, origin: input.origin, ...(input.labOrgId ? { lab_org_id: input.labOrgId } : {}) }, { aggregateId: caseId, subjectPractitionerId: subjectId, tenantId: input.labOrgId ?? null });
        if (!emitted.ok) return emitted;
        return ok({ caseId, ref, decisionRecordId: dr.value.decisionRecordId });
      }),
    );
  },
});

export const AssignCase = defineCommand({
  name: 'ops.AssignCase',
  consequential: false,
  input: z.object({ caseId: uuid, assigneeId: uuid }),
  output: z.object({ caseId: uuid, assigneeId: uuid }),
  errors: errorsOf('actorExcluded', 'forbidden', 'conflict'),
  authorize: (actor, input) => isStaffWith(actor, ['ts_lead']) || (isStaffWith(actor, ['ts_investigator']) && input.assigneeId === actor.userId),
  handler: async (ctx, input) => {
    const c = await caseForActor(ctx, input.caseId);
    if (!c.ok) return c;
    if (c.value.stage === 'closed') return ofail('conflict');
    if (await isExcluded(ctx.tx, c.value.id, input.assigneeId)) return ofail('actorExcluded');
    const subject = await practitionerFacts(ctx.tx, c.value.subjectPractitionerId);
    if (subject.userId === input.assigneeId) return ofail('actorExcluded');
    return ctx.asWriter('ops', async (w) => {
      const ex = await computeConflictExclusions(w, c.value.id, subject.userId ? [{ userId: subject.userId, rule: 'is_subject' }] : []);
      if (!ex.ok) return ex;
      const u = await cases.updateCase(w, c.value.id, null, { assigned_investigator_id: input.assigneeId });
      if (!u.ok) return u;
      await audit(ctx, 'assign', 'ts_case', c.value.id, { assignee: input.assigneeId });
      return ok({ caseId: c.value.id, assigneeId: input.assigneeId });
    });
  },
});

export const AttachSignalToCase = defineCommand({
  name: 'ops.AttachSignalToCase',
  consequential: false,
  input: z.object({ caseId: uuid, signalId: uuid, isIndependent: z.boolean().default(true) }),
  output: z.object({ caseId: uuid, signalId: uuid }),
  errors: errorsOf('signalNotOpen', 'conflict', 'validation'),
  authorize: (actor) => isStaffWith(actor, [...TS_ROLES]),
  handler: async (ctx, input) => {
    const c = await caseForActor(ctx, input.caseId);
    if (!c.ok) return c;
    if (c.value.stage === 'closed') return ofail('conflict');
    const s = await signals.findSignal(ctx.tx, input.signalId);
    if (!s || s.status !== 'new') return ofail('signalNotOpen');
    if (s.subjectPractitionerId !== c.value.subjectPractitionerId) return ofail('validation', { reason: 'linked cases share a case group, not signals' });
    return ctx.asWriter('ops', async (w) => {
      const t = await signals.triageSignal(w, s.id, c.value.id, input.isIndependent);
      if (!t.ok) return t;
      if (!t.value) return ofail('signalNotOpen');
      const stopped = await stopOpsClock(w, await signals.openClockOf(w, 'SLA-TS-TRIAGE', 'ts_signal', s.id), 'triaged_to_case', ctx.actor);
      if (!stopped.ok) return stopped;
      await audit(ctx, 'attach_signal', 'ts_case', c.value.id, { signal: s.id, independent: input.isIndependent });
      return ok({ caseId: c.value.id, signalId: s.id });
    });
  },
});

export const LinkCaseEvidence = defineCommand({
  name: 'ops.LinkCaseEvidence',
  consequential: false,
  input: z
    .object({
      caseId: uuid,
      findingId: uuid.optional(),
      fileId: uuid.optional(),
      evidenceItemId: uuid.optional(),
      mediaKind: z.enum(['document', 'image', 'audio', 'video', 'text', 'log']).default('document'),
      description: z.string().trim().max(2000).optional(),
      role: z.enum(['rule_output', 'corroborating', 'primary', 'practitioner_account', 'analysis']),
      isDetectorOutput: z.boolean().default(false),
      practitionerVisible: z.boolean().default(true),
      redactionReasonCode: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/).optional(),
      identifiesReporter: z.boolean().default(false),
      idempotencyKey,
    })
    .refine((v) => (v.fileId === undefined) !== (v.evidenceItemId === undefined), { message: 'fileId or evidenceItemId' }),
  output: z.object({ caseId: uuid, evidenceItemId: uuid, accountReceived: z.boolean() }),
  errors: ['STANDING.REDACTION_REASON_REQUIRED', ...errorsOf('conflict', 'validation')],
  authorize: (actor) => isStaffWith(actor, [...TS_ROLES]),
  handler: async (ctx, input) => {
    const c = await caseForActor(ctx, input.caseId);
    if (!c.ok) return c;
    if (c.value.stage !== 'investigating') return ofail('conflict', { stage: c.value.stage });
    if (input.role !== 'practitioner_account') {
      const gate = await accountRequestGate(ctx, c.value);
      if (!gate.ok) return gate;
    }
    // A-22 edge: harassment cases protect the reporter (redaction reason auto-filled).
    const protectsReporter = input.identifiesReporter || (c.value.caseType === 'harassment' && input.redactionReasonCode === 'protects_reporter');
    const visible = protectsReporter ? false : input.practitionerVisible;
    const redaction = protectsReporter ? 'protects_reporter' : (input.redactionReasonCode ?? null);
    if (!visible && redaction === null) return fail({ code: 'STANDING.REDACTION_REASON_REQUIRED', category: 'validation' });
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        let evidenceItemId = input.evidenceItemId ?? null;
        if (input.fileId) {
          const a = await attachEvidence(w, { fileId: input.fileId, mediaKind: input.mediaKind, description: input.description ?? null, subjectPractitionerId: c.value.subjectPractitionerId, labOrgId: c.value.labOrgId, caseId: c.value.id, actor: ctx.actor });
          if (!a.ok) return a;
          evidenceItemId = a.value.evidenceItemId;
        }
        const l = await cases.linkEvidence(w, { caseId: c.value.id, findingId: input.findingId ?? null, evidenceItemId: evidenceItemId as string, role: input.role, isDetectorOutput: input.role === 'rule_output' || input.isDetectorOutput, visible, redactionReasonCode: redaction, action: 'link', unlinkReasonCode: null });
        if (!l.ok) return l;
        // [decided in build] The practitioner's account arrives as an evidence item of role practitioner_account.
        let received = false;
        if (input.role === 'practitioner_account' && c.value.accountRequestStatus === 'requested') {
          const u = await cases.updateCase(w, c.value.id, 'investigating', { account_request_status: 'received' });
          if (!u.ok) return u;
          received = true;
        }
        await audit(ctx, 'link_evidence', 'ts_case', c.value.id, { evidence_item: evidenceItemId, role: input.role, visible });
        return ok({ caseId: c.value.id, evidenceItemId: evidenceItemId as string, accountReceived: received });
      }),
    );
  },
});

export const UnlinkCaseEvidence = defineCommand({
  name: 'ops.UnlinkCaseEvidence',
  consequential: false,
  input: z.object({ caseId: uuid, evidenceItemId: uuid, findingId: uuid.optional(), reasonCode: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/), idempotencyKey }),
  output: z.object({ caseId: uuid, evidenceItemId: uuid }),
  errors: errorsOf('conflict', 'notFound'),
  authorize: (actor) => isStaffWith(actor, [...TS_ROLES]),
  handler: async (ctx, input) => {
    const c = await caseForActor(ctx, input.caseId);
    if (!c.ok) return c;
    if (c.value.stage !== 'investigating') return ofail('conflict', { stage: c.value.stage });
    const current = (await cases.locker(ctx.tx, c.value.id)).find((e) => e.evidenceItemId === input.evidenceItemId && e.findingId === (input.findingId ?? null));
    if (!current) return ofail('notFound');
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const l = await cases.linkEvidence(w, { caseId: c.value.id, findingId: input.findingId ?? null, evidenceItemId: input.evidenceItemId, role: current.role, isDetectorOutput: current.isDetectorOutput, visible: current.isPractitionerVisible, redactionReasonCode: current.redactionReasonCode, action: 'unlink', unlinkReasonCode: input.reasonCode });
        if (!l.ok) return l;
        await audit(ctx, 'unlink_evidence', 'ts_case', c.value.id, { evidence_item: input.evidenceItemId, reason: input.reasonCode });
        return ok({ caseId: c.value.id, evidenceItemId: input.evidenceItemId });
      }),
    );
  },
});

export const AddFinding = defineCommand({
  name: 'ops.AddFinding',
  consequential: false,
  input: z
    .object({
      caseId: uuid,
      category: z.enum(['conduct', 'identity', 'payment', 'authenticity', 'confidentiality', 'analysis']),
      ruleRefKind: z.enum(['agreement_clause', 'community_rule', 'engagement_policy', 'standard_clause']).optional(),
      ruleRef: z.string().trim().min(1).max(120).optional(),
      statement: z.string().trim().min(20).max(10000),
      idempotencyKey,
    })
    .refine((v) => v.category === 'analysis' || (v.ruleRefKind !== undefined && v.ruleRef !== undefined), { message: 'a finding cites a rule' }),
  output: z.object({ caseId: uuid, findingId: uuid, findingNo: z.number().int() }),
  errors: errorsOf('validation', 'conflict'),
  authorize: (actor) => isStaffWith(actor, [...TS_ROLES]),
  handler: async (ctx, input) => {
    const c = await caseForActor(ctx, input.caseId);
    if (!c.ok) return c;
    if (c.value.stage !== 'investigating') return ofail('conflict', { stage: c.value.stage });
    const gate = await accountRequestGate(ctx, c.value);
    if (!gate.ok) return gate;
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const sha = await putText(w, input.statement);
        const f = await cases.addFinding(w, { caseId: c.value.id, category: input.category, ruleRefKind: input.ruleRefKind ?? null, ruleRef: input.ruleRef ?? null, statementSha256: sha });
        if (!f.ok) return f;
        const row = f.value[0] as { id: string; finding_no: number };
        await audit(ctx, 'add_finding', 'ts_case', c.value.id, { finding: row.id, category: input.category });
        return ok({ caseId: c.value.id, findingId: row.id, findingNo: row.finding_no });
      }),
    );
  },
});

export const WithdrawFinding = defineCommand({
  name: 'ops.WithdrawFinding',
  consequential: false,
  input: z.object({ caseId: uuid, findingId: uuid, reason: z.string().trim().min(10).max(4000), idempotencyKey }),
  output: z.object({ findingId: uuid }),
  errors: errorsOf('findingInApprovedAction', 'notFound', 'conflict'),
  authorize: (actor) => isStaffWith(actor, [...TS_ROLES]),
  handler: async (ctx, input) => {
    const c = await caseForActor(ctx, input.caseId);
    if (!c.ok) return c;
    const f = (await cases.findings(ctx.tx, c.value.id)).find((x) => x.id === input.findingId);
    if (!f) return ofail('notFound');
    if (f.withdrawn) return ofail('conflict');
    if (await cases.findingCitedByApprovedProposal(ctx.tx, c.value.id)) return ofail('findingInApprovedAction');
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const sha = await putText(w, input.reason);
        const r = await cases.withdrawFinding(w, { id: f.id, caseId: c.value.id, findingNo: f.findingNo, category: f.category }, sha);
        if (!r.ok) return r;
        await audit(ctx, 'withdraw_finding', 'ts_case', c.value.id, { finding: f.id });
        return ok({ findingId: f.id });
      }),
    );
  },
});

/** 18's OpenAccountReview kind `information_request` (no restriction, no pay effect): the practitioner sees it on E-41. */
export const RequestPractitionerAccount = defineCommand({
  name: 'ops.RequestPractitionerAccount',
  // The DR (REVIEW/request_information) is written by 18's kernel OpenAccountReview in this transaction.
  consequential: false,
  input: z.object({
    caseId: uuid,
    questions: z.string().trim().min(40).max(4000),
    clauseRef: z.string().trim().min(1).max(120),
    reasoning: z.string().trim().min(40).max(4000),
    idempotencyKey,
  }),
  output: z.object({ caseId: uuid, accountReviewId: uuid, accountReviewRef: z.string(), respondByAt: z.string() }),
  errors: errorsOf('conflict', 'parameterNotSet', 'dependencyUnavailable'),
  authorize: (actor) => isStaffWith(actor, [...TS_ROLES]),
  handler: async (ctx, input) => {
    const c = await caseForActor(ctx, input.caseId);
    if (!c.ok) return c;
    if (c.value.stage !== 'investigating' || c.value.accountRequestStatus !== 'not_requested') return ofail('conflict');
    const windowDays = await requireCommitmentParameter<number>(ctx, 'C4.account_response_window_days');
    if (!windowDays.ok) return windowDays;
    const appealDays = await requireCommitmentParameter<number>(ctx, 'C4.appeal_sla_business_days');
    if (!appealDays.ok) return appealDays;
    const respondByAt = addDaysIso(ctx.now, windowDays.value.value);
    const decisionPromisedOn = addBusinessDays(respondByAt, appealDays.value.value);
    const subject = await practitionerFacts(ctx.tx, c.value.subjectPractitionerId);
    const notice = await callUpstream(ctx.query, ctx.tx, RenderPractitionerNotice, {
      typeKey: 'standing.information_requested', facts: { respond_by_at: respondByAt, questions: input.questions, clause_ref: input.clauseRef }, locale: ctx.actor.locale, timeZone: ctx.actor.timeZone,
    });
    if (!notice.available) return ofail('dependencyUnavailable', { query: 'comms.RenderPractitionerNotice', code: notice.code });
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const review = await openAccountReview(w, {
          commandExecutionId: input.idempotencyKey ?? (await cases.newId(w)), practitionerId: c.value.subjectPractitionerId, subjectUserId: subject.userId, kind: 'information_request',
          category: 'information_request', caseId: c.value.id, openedByRole: roleOf(ctx.actor, TS_ROLES), respondByAt, decisionPromisedOn, reasoning: input.reasoning, linkedHoldIds: [],
          reasons: [{ reasonCode: OPS_REASON.caseOpened, sentence: input.questions, clauseRef: input.clauseRef, resolutionHint: 'Tell us your account of what happened before the date shown.', evidence: [] }],
          snapshot: { templateVersionId: notice.value.templateVersionId, channel: 'email', text: notice.value.textBody }, commitments: ['C4'], actor: ctx.actor,
        });
        if (!review.ok) return review;
        const u = await cases.updateCase(w, c.value.id, 'investigating', {
          account_request_status: 'requested', account_requested_at: ctx.now, account_response_due_at: respondByAt, account_review_id: review.value.accountReviewId,
          practitioner_informed_at: c.value.practitionerInformedAt ?? ctx.now,
        });
        if (!u.ok) return u;
        await audit(ctx, 'request_account', 'ts_case', c.value.id, { account_review: review.value.accountReviewId, respond_by_at: respondByAt });
        return ok({ caseId: c.value.id, accountReviewId: review.value.accountReviewId, accountReviewRef: review.value.ref, respondByAt });
      }),
    );
  },
});

/** Two-person (ts_lead + legal_approver, DR TS-CASE/account_waiver) for fraud, account sharing and impersonation only. */
export const WaiveAccountRequest = defineCommand({
  name: 'ops.WaiveAccountRequest',
  consequential: true,
  reasonFamily: 'TS-CASE',
  input: z.object({ caseId: uuid, reasoning: z.string().trim().min(80).max(4000), secondApproverUserId: uuid, secondApproverRoles: z.array(z.string()).default([]), idempotencyKey }),
  output: z.object({ caseId: uuid, decisionRecordId: z.string() }),
  errors: errorsOf('secondApproverRequired', 'approverRoleNotPermitted', 'approverNotIndependent', 'validation', 'conflict'),
  authorize: (actor) => isStaffWith(actor, [...TS_ROLES]),
  handler: async (ctx, input) => {
    const c = await caseForActor(ctx, input.caseId);
    if (!c.ok) return c;
    if (!['fraud', 'account_sharing', 'impersonation'].includes(c.value.caseType)) return ofail('validation', { reason: 'case type' });
    if (c.value.stage !== 'investigating' || c.value.accountRequestStatus === 'waived' || c.value.accountRequestStatus === 'received') return ofail('conflict');
    const subject = await practitionerFacts(ctx.tx, c.value.subjectPractitionerId);
    const sod = assertSeparationOfDuties({
      ruleKey: 'case.account_waiver', actorUserId: ctx.actor.userId as string, actorRoles: ctx.actor.staffRoles ?? [], secondApproverUserId: input.secondApproverUserId,
      secondApproverRoles: input.secondApproverRoles, subjectUserId: subject.userId, excludedUserIds: (await isExcluded(ctx.tx, c.value.id, input.secondApproverUserId)) ? [input.secondApproverUserId] : [],
    });
    if (!sod.ok) return ofail(sod.code === 'OPS.APPROVER_ROLE_NOT_PERMITTED' ? 'approverRoleNotPermitted' : sod.code === 'OPS.APPROVER_NOT_INDEPENDENT' ? 'approverNotIndependent' : 'secondApproverRequired');
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const dr = await ctx.recordDecision({ action: 'TS-CASE/account_waiver', reasonCode: OPS_REASON.accountWaiver, reasoning: input.reasoning, subject: { type: 'ts_case', id: c.value.id }, subjectPractitionerId: c.value.subjectPractitionerId, case: { type: 'ts_case', id: c.value.id }, secondApproverUserId: input.secondApproverUserId, commitments: ['C4'] });
        if (!dr.ok) return dr;
        const u = await cases.updateCase(w, c.value.id, 'investigating', { account_request_status: 'waived', account_waiver_dr_id: toUuid(dr.value.decisionRecordId) });
        if (!u.ok) return u;
        return ok({ caseId: c.value.id, decisionRecordId: dr.value.decisionRecordId });
      }),
    );
  },
});

export const closeCaseInput = z.object({ caseId: uuid, outcome: z.enum(CASE_OUTCOMES), reasoning: z.string().trim().min(40).max(4000), reasonCode: z.string().regex(/^TS-CASE\/[a-z][a-z0-9_]+$/).optional(), causeDrId: z.string().optional() });

export const CloseCase = defineCommand({
  name: 'ops.CloseCase',
  consequential: true,
  reasonFamily: 'TS-CASE',
  input: closeCaseInput,
  output: z.object({ caseId: uuid, outcome: z.string(), decisionRecordId: z.string() }),
  errors: errorsOf('caseHasOpenProposal', 'invalidTransition', 'conflict'),
  authorize: (actor) => isStaffWith(actor, [...TS_ROLES]) || isSystemFor(actor, ['ops.on_appeal_decided', 'ops.on_restriction_lifted']),
  handler: async (ctx, input) => closeCase(ctx, input),
});

export async function closeCase(ctx: CommandContext, input: z.output<typeof closeCaseInput>): Promise<Result<{ caseId: string; outcome: string; decisionRecordId: string }>> {
  const c = await caseForActor(ctx, input.caseId);
  if (!c.ok) return c;
  if (c.value.stage === 'closed') return ofail('conflict', { stage: 'closed' });
  if (!closeOutcomeAllowed(c.value.stage, input.outcome as CaseOutcome)) return ofail('invalidTransition', { stage: c.value.stage, outcome: input.outcome });
  const open = (await cases.proposalsOf(ctx.tx, c.value.id)).some((p) => p.status === 'draft' || p.status === 'proposed');
  if (open) return ofail('caseHasOpenProposal');
  const code = input.reasonCode ?? (['restriction_upheld', 'restriction_overturned', 'restriction_lifted', 'fraud_finding_upheld', 'fraud_finding_reversed'].includes(input.outcome) ? OPS_REASON.caseRestrictionOutcome : `TS-CASE/${input.outcome}`);
  return ctx.asWriter('ops', async (w) => {
    const dr = await ctx.recordDecision({
      action: 'TS-CASE/close', reasonCode: code, reasoning: input.reasoning, subject: { type: 'ts_case', id: c.value.id }, subjectPractitionerId: c.value.subjectPractitionerId,
      case: { type: 'ts_case', id: c.value.id }, commitments: ['C4'], ...(input.causeDrId ? { authorisedByDrId: input.causeDrId } : {}), facts: { outcome: input.outcome },
    });
    if (!dr.ok) return dr;
    const u = await cases.updateCase(w, c.value.id, c.value.stage, { stage: 'closed', outcome: input.outcome, closed_at: ctx.now, closed_dr_id: toUuid(dr.value.decisionRecordId) });
    if (!u.ok) return u;
    if (u.value.length === 0) return ofail('conflict');
    const e = await ctx.emit(OpsCaseClosed, { case_id: formatTypedId('cas', c.value.id), outcome: input.outcome, decision_record_id: dr.value.decisionRecordId }, { aggregateId: c.value.id, subjectPractitionerId: c.value.subjectPractitionerId, tenantId: c.value.labOrgId });
    if (!e.ok) return e;
    return ok({ caseId: c.value.id, outcome: input.outcome, decisionRecordId: dr.value.decisionRecordId });
  });
}
