/**
 * Case → restriction (25 §3.3, §4.2): draft, propose with the preview checklist (G1–G9), second-person approval
 * (G1–G10) that calls 18's kernel OpenAccountReview + ImposeRestriction in the same transaction, rejection and
 * withdrawal. No rule, job or system actor can reach ApproveRestriction (OTS-2, `ops.c4.no_automated_restriction`).
 *
 * [decided in build] ApproveRestriction is not `consequential` in the kernel sense: its Decision Records
 * (REVIEW/open and RESTRICT/impose, with the second approver, snapshot and review route) are written by 18's kernel
 * functions inside this transaction, which cannot return without them; a kernel-level `recordDecision` here would
 * write a second, duplicate DR.
 */
import { lintBannedWords } from '@pantheons/lexicon';
import { assertSeparationOfDuties, OpsCaseRestrictionApproved, OpsCaseRestrictionProposed } from '@pantheons/contracts/ops';
import { defineCommand, fail, formatTypedId, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { OPS_ERRORS } from '../domain/errors';
import { evaluateProposalGuards, PREVIEW_CHECKS, serverChecklist, type GuardFacts, type GuardFailure } from '../domain/proposal-guards';
import * as cases from '../infra/cases-repo';
import { commitmentParameter, numberConfig, practitionerFacts, putText, staffCan, textOf } from '../infra/db';
import { imposeRestriction, isExcluded, openAccountReview, roleOf } from '../infra/kernel';
import { callUpstream, ListHoldsForCase, ListReasonCodes } from '../infra/upstream';
import { caseForActor, TS_ROLES } from './cases';
import { addBusinessDays, addDaysIso, audit, errorsOf, idempotencyKey, isStaffWith, ofail, onceForKey, requireCommitmentParameter } from './support';

const uuid = z.uuid();

function guardFailure(f: GuardFailure): Result<never> {
  if (f.error === 'standingReasonCodeInvalid') return fail({ code: 'STANDING.REASON_CODE_INVALID', category: 'validation', details: { guard: f.guard, ...(f.detail ? { detail: f.detail } : {}) } });
  if (f.error === 'standingRestrictionRequiresEvidence') return fail({ code: 'STANDING.RESTRICTION_REQUIRES_EVIDENCE', category: 'precondition', details: { guard: f.guard, ...(f.detail ? { detail: f.detail } : {}) } });
  const e = OPS_ERRORS[f.error];
  return fail({ code: e.code, category: e.category, details: { guard: f.guard, ...(f.detail ? { detail: f.detail } : {}) } });
}

/** Reads every fact G1–G10 need; upstream answers that are missing fail closed inside the guards. */
export async function guardFacts(ctx: CommandContext, c: cases.CaseRow, p: cases.ProposalRow, approving: boolean, checklist?: Record<string, boolean>): Promise<GuardFacts> {
  const [findings, locker, signals] = await Promise.all([cases.findings(ctx.tx, c.id), cases.locker(ctx.tx, c.id), cases.caseSignals(ctx.tx, c.id)]);
  const reasoning = (await textOf(ctx.tx, p.reasoningSha256)) ?? '';
  const codes = await callUpstream(ctx.query, ctx.tx, ListReasonCodes, { family: 'RESTRICT' });
  const interim = await commitmentParameter<unknown>(ctx.tx, 'C4.permitted_interim_scopes', ctx.now);
  const minChars = (await numberConfig(ctx.tx, 'ops.min_reasoning_chars', ctx.now)) ?? Number.POSITIVE_INFINITY;
  let holds: string[] | null = [];
  if (p.payEffect === 'hold_lines') {
    const h = await callUpstream(ctx.query, ctx.tx, ListHoldsForCase, { caseId: c.id });
    holds = h.available ? h.value.filter((x) => x.status === 'active').map((x) => x.holdId) : null;
  }
  const actorExcluded = (await isExcluded(ctx.tx, c.id, ctx.actor.userId)) || (await practitionerFacts(ctx.tx, c.subjectPractitionerId)).userId === ctx.actor.userId;
  const base: GuardFacts = {
    caseType: c.caseType,
    stage: c.stage,
    approving,
    actor: { userId: ctx.actor.userId ?? '', isAssignee: c.assignedInvestigatorId === ctx.actor.userId, isTsLead: (ctx.actor.staffRoles ?? []).includes('ts_lead'), excluded: approving ? false : actorExcluded },
    findings,
    evidence: locker,
    independentSignalCount: signals.filter((s) => s.isIndependent).length,
    account: { status: c.accountRequestStatus, dueAtPassed: c.accountResponseDueAt !== null && c.accountResponseDueAt < ctx.now },
    proposal: {
      scope: p.scope,
      isInterim: p.isInterim,
      leastRestrictiveRationale: p.leastRestrictiveRationaleSha256 !== null,
      reasonCode: p.reasonCode,
      reasonCodeCurrent: codes.available && codes.value.codes.some((x) => x.reasonCode === p.reasonCode),
      reasoningLength: reasoning.trim().length,
      evidenceItemIds: p.evidenceItemIds,
      payEffect: p.payEffect,
      holdIds: p.holdIds,
      checklist: (checklist ?? p.previewChecklist) as GuardFacts['proposal']['checklist'],
      proposedBy: p.proposedBy,
    },
    minReasoningChars: minChars,
    permittedInterimScopes: interim === null || !Array.isArray(interim.value) ? null : (interim.value as string[]),
    linkedActiveHoldIds: holds,
  };
  if (!approving) return base;
  return {
    ...base,
    approver: {
      userId: ctx.actor.userId ?? '',
      excluded: actorExcluded,
      hasApprovePermission: await staffCan(ctx.tx, 'ts_cases:approve', c.labOrgId),
      isSystem: ctx.actor.kind !== 'staff',
    },
  };
}

export const DraftProposal = defineCommand({
  name: 'ops.DraftProposal',
  consequential: false,
  input: z
    .object({
      caseId: uuid,
      scope: z.enum(['engagement', 'new_briefs', 'referee', 'account']),
      engagementId: uuid.optional(),
      isInterim: z.boolean().default(false),
      reviewOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      leastRestrictiveRationale: z.string().trim().min(20).max(4000).optional(),
      reasonCode: z.string().regex(/^RESTRICT\/[a-z][a-z0-9_]+$/),
      reasoning: z.string().trim().min(1).max(10000),
      evidenceItemIds: z.array(uuid).min(1).max(50),
      payEffect: z.enum(['none', 'hold_lines', 'fraud_finding_required']),
      holdIds: z.array(uuid).max(50).default([]),
      noticeTemplateVersionId: uuid,
      supersedeProposed: z.boolean().default(false),
      idempotencyKey,
    })
    .refine((v) => (v.scope === 'engagement') === (v.engagementId !== undefined), { message: 'engagement scope names its engagement' }),
  output: z.object({ proposalId: uuid, versionNo: z.number().int(), supersededProposalId: uuid.nullable() }),
  errors: errorsOf('conflict', 'caseHasOpenProposal', 'validation'),
  authorize: (actor) => isStaffWith(actor, [...TS_ROLES]),
  handler: async (ctx, input) => {
    const c = await caseForActor(ctx, input.caseId);
    if (!c.ok) return c;
    const open = (await cases.proposalsOf(ctx.tx, c.value.id)).find((p) => p.status === 'draft' || p.status === 'proposed');
    if (open && !(input.supersedeProposed && open.status === 'proposed' && open.proposedBy === ctx.actor.userId)) return ofail('caseHasOpenProposal');
    if (!open && c.value.stage !== 'investigating') return ofail('conflict', { stage: c.value.stage });
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        if (open) {
          const s = await cases.updateProposal(w, open.id, 'proposed', { status: 'superseded' });
          if (!s.ok) return s;
          const back = await cases.updateCase(w, c.value.id, 'restriction_proposed', { stage: 'investigating', active_proposal_id: null });
          if (!back.ok) return back;
        }
        const reasoningSha = await putText(w, input.reasoning);
        const rationaleSha = input.leastRestrictiveRationale ? await putText(w, input.leastRestrictiveRationale) : null;
        const p = await cases.insertProposal(w, {
          caseId: c.value.id, scope: input.scope, engagementId: input.engagementId ?? null, isInterim: input.isInterim, reviewOn: input.reviewOn, rationaleSha,
          reasonCode: input.reasonCode, reasonCodeVersion: 1, reasoningSha, evidenceItemIds: input.evidenceItemIds, payEffect: input.payEffect, holdIds: input.holdIds,
          templateVersionId: input.noticeTemplateVersionId,
        });
        if (!p.ok) return p;
        const row = p.value[0] as { id: string; version_no: number };
        await audit(ctx, 'draft_proposal', 'proposed_action', row.id, { case: c.value.id, scope: input.scope, pay_effect: input.payEffect });
        return ok({ proposalId: row.id, versionNo: row.version_no, supersededProposalId: open?.id ?? null });
      }),
    );
  },
});

export const ProposeRestriction = defineCommand({
  name: 'ops.ProposeRestriction',
  consequential: false,
  input: z.object({
    proposalId: uuid,
    /** The investigator's ticks on the A-22 preview sheet; the server decides what it can (G9). */
    previewChecklist: z.object(Object.fromEntries(PREVIEW_CHECKS.map((k) => [k, z.boolean()])) as Record<(typeof PREVIEW_CHECKS)[number], z.ZodBoolean>).partial(),
    /** The rendered E-41 / S-28 text the investigator saw (from ops.GetProposalPreview); becomes the DR snapshot. */
    practitionerSnapshot: z.string().trim().min(1).max(20000),
  }),
  output: z.object({ proposalId: uuid, caseId: uuid, checklist: z.record(z.string(), z.boolean()) }),
  errors: errorsOf('caseNotAssignedToActor', 'actorExcluded', 'findingRequiresEvidence', 'detectorOnlyEvidence', 'practitionerAccountMissing', 'scopeNotLeastRestrictive', 'interimScopeNotPermitted', 'reasoningTooShort', 'holdNotLinked', 'previewChecklistIncomplete'),
  authorize: (actor) => isStaffWith(actor, [...TS_ROLES]),
  handler: async (ctx, input) => {
    const p = await cases.findProposal(ctx.tx, input.proposalId);
    if (!p) return ofail('notFound');
    const c = await caseForActor(ctx, p.caseId);
    if (!c.ok) return c;
    if (p.status !== 'draft') return ofail('conflict', { status: p.status });
    const draftFacts = await guardFacts(ctx, c.value, p, false);
    const banned = lintBannedWords(input.practitionerSnapshot, { audience: 'practitioner', standing: true }).map((f) => f.termId);
    const locker = new Map(draftFacts.evidence.map((e) => [e.evidenceItemId, e]));
    const evidenceOk = p.evidenceItemIds.every((id) => {
      const e = locker.get(id);
      return e !== undefined && (e.isPractitionerVisible || e.redactionReasonCode !== null);
    });
    const checklist = serverChecklist({ ticks: input.previewChecklist, reasoningLength: draftFacts.proposal.reasoningLength, minReasoningChars: draftFacts.minReasoningChars, evidenceOk, bannedTerms: banned, snapshotText: input.practitionerSnapshot, payEffect: p.payEffect });
    const failures = evaluateProposalGuards({ ...draftFacts, proposal: { ...draftFacts.proposal, checklist } });
    if (failures.length > 0) {
      // Every blocked attempt is a control-bypass attempt (Ops §0.10): recorded, then refused.
      await ctx.asWriter('ops', () => audit(ctx, 'control_blocked', 'proposed_action', p.id, { guards: failures.map((f) => f.guard) }));
      return guardFailure(failures[0] as GuardFailure);
    }
    return ctx.asWriter('ops', async (w) => {
      const snapSha = await putText(w, input.practitionerSnapshot);
      const u = await cases.updateProposal(w, p.id, 'draft', { status: 'proposed', preview_checklist: checklist, practitioner_snapshot_sha256: snapSha, proposed_by: ctx.actor.userId, proposed_at: ctx.now });
      if (!u.ok) return u;
      if (u.value.length === 0) return ofail('conflict');
      const cs = await cases.updateCase(w, c.value.id, 'investigating', { stage: 'restriction_proposed', active_proposal_id: p.id });
      if (!cs.ok) return cs;
      if (cs.value.length === 0) return ofail('conflict');
      const e = await ctx.emit(OpsCaseRestrictionProposed, { case_id: formatTypedId('cas', c.value.id), proposal_id: formatTypedId('pac', p.id), scope: p.scope, pay_effect: p.payEffect }, { aggregateId: c.value.id, subjectPractitionerId: c.value.subjectPractitionerId, tenantId: c.value.labOrgId });
      if (!e.ok) return e;
      return ok({ proposalId: p.id, caseId: c.value.id, checklist });
    });
  },
});

export const WithdrawProposal = defineCommand({
  name: 'ops.WithdrawProposal',
  consequential: false,
  input: z.object({ proposalId: uuid, reason: z.string().trim().min(10).max(4000) }),
  output: z.object({ proposalId: uuid }),
  errors: errorsOf('conflict', 'forbidden'),
  authorize: (actor) => isStaffWith(actor, [...TS_ROLES]),
  handler: async (ctx, input) => {
    const p = await cases.findProposal(ctx.tx, input.proposalId);
    if (!p) return ofail('notFound');
    if (p.status !== 'draft' && p.status !== 'proposed') return ofail('conflict');
    const isLead = (ctx.actor.staffRoles ?? []).includes('ts_lead');
    if (p.status === 'proposed' && p.proposedBy !== ctx.actor.userId && !isLead) return ofail('forbidden');
    const c = await caseForActor(ctx, p.caseId);
    if (!c.ok) return c;
    return ctx.asWriter('ops', async (w) => {
      const u = await cases.updateProposal(w, p.id, p.status, { status: 'withdrawn' });
      if (!u.ok) return u;
      if (c.value.stage === 'restriction_proposed') {
        const back = await cases.updateCase(w, c.value.id, 'restriction_proposed', { stage: 'investigating', active_proposal_id: null });
        if (!back.ok) return back;
      }
      await audit(ctx, 'withdraw_proposal', 'proposed_action', p.id, { reason: input.reason });
      return ok({ proposalId: p.id });
    });
  },
});

export const RejectProposal = defineCommand({
  name: 'ops.RejectProposal',
  consequential: false,
  input: z.object({ proposalId: uuid, reason: z.string().trim().min(20).max(4000) }),
  output: z.object({ proposalId: uuid }),
  errors: errorsOf('conflict', 'secondApproverRequired', 'actorExcluded'),
  authorize: (actor) => isStaffWith(actor, ['ts_lead', 'legal_approver']),
  handler: async (ctx, input) => {
    const p = await cases.findProposal(ctx.tx, input.proposalId);
    if (!p) return ofail('notFound');
    if (p.status !== 'proposed') return ofail('conflict');
    if (p.proposedBy === ctx.actor.userId) return ofail('secondApproverRequired');
    const c = await caseForActor(ctx, p.caseId);
    if (!c.ok) return c;
    return ctx.asWriter('ops', async (w) => {
      const sha = await putText(w, input.reason);
      const u = await cases.updateProposal(w, p.id, 'proposed', { status: 'rejected', rejected_reason_sha256: sha });
      if (!u.ok) return u;
      const back = await cases.updateCase(w, c.value.id, 'restriction_proposed', { stage: 'investigating', active_proposal_id: null });
      if (!back.ok) return back;
      await audit(ctx, 'reject_proposal', 'proposed_action', p.id);
      return ok({ proposalId: p.id });
    });
  },
});

export const ApproveRestriction = defineCommand({
  name: 'ops.ApproveRestriction',
  consequential: false,
  commitments: ['C4', 'C5'],
  input: z.object({ proposalId: uuid, resolutionHint: z.string().trim().min(10).max(2000).default('Ask for a review if you think this is wrong; an independent reviewer decides.'), idempotencyKey }),
  output: z.object({ proposalId: uuid, caseId: uuid, accountReviewId: uuid, restrictionId: uuid, decisionRecordId: z.string() }),
  errors: [...errorsOf('secondApproverRequired', 'actorExcluded', 'approverRoleNotPermitted', 'parameterNotSet'), 'STANDING.RESTRICTION_REQUIRES_EVIDENCE', 'STANDING.REVIEW_ROUTE_REQUIRED'],
  authorize: (actor) => isStaffWith(actor, ['ts_lead', 'legal_approver']),
  handler: async (ctx, input) => {
    const p = await cases.findProposal(ctx.tx, input.proposalId);
    if (!p) return ofail('notFound');
    if (p.status !== 'proposed') return ofail('conflict', { status: p.status });
    const c = await cases.findCase(ctx.tx, p.caseId);
    if (!c) return ofail('notFound');
    const facts = await guardFacts(ctx, c, p, true);
    const failures = evaluateProposalGuards(facts);
    const subject = await practitionerFacts(ctx.tx, c.subjectPractitionerId);
    const sod = assertSeparationOfDuties({
      ruleKey: 'restriction.impose', actorUserId: p.proposedBy ?? '', actorRoles: [], secondApproverUserId: ctx.actor.userId, secondApproverRoles: ctx.actor.staffRoles ?? [],
      subjectUserId: subject.userId, excludedUserIds: facts.approver?.excluded ? [ctx.actor.userId as string] : [],
    });
    if (failures.length > 0 || !sod.ok) {
      await ctx.asWriter('ops', () => audit(ctx, 'control_blocked', 'proposed_action', p.id, { guards: failures.map((f) => f.guard), sod: sod.ok ? null : sod.code }));
      if (failures.length > 0) return guardFailure(failures[0] as GuardFailure);
      return fail({ code: (sod as { code: string }).code as never, category: 'forbidden' });
    }
    const appealDays = await requireCommitmentParameter<number>(ctx, 'C4.appeal_sla_business_days');
    if (!appealDays.ok) return appealDays;
    const windowDays = await requireCommitmentParameter<number>(ctx, 'C4.account_response_window_days');
    if (!windowDays.ok) return windowDays;
    const [reasoning, snapshot, rationale] = await Promise.all([textOf(ctx.tx, p.reasoningSha256), textOf(ctx.tx, p.practitionerSnapshotSha256), textOf(ctx.tx, p.leastRestrictiveRationaleSha256)]);
    if (reasoning === null || snapshot === null) return ofail('previewChecklistIncomplete', { detail: 'snapshot or reasoning erased' });
    const locker = new Map(facts.evidence.map((e) => [e.evidenceItemId, e]));
    const evidence = p.evidenceItemIds.map((id) => ({ evidenceItemId: id, visible: locker.get(id)?.isPractitionerVisible ?? false, redactionReasonCode: locker.get(id)?.redactionReasonCode ?? null }));
    const finding = facts.findings.find((f) => f.kind === 'assert' && !f.withdrawn && f.ruleRef !== null);
    const respondByAt = addDaysIso(ctx.now, windowDays.value.value);
    const decisionPromisedOn = addBusinessDays(respondByAt, appealDays.value.value);
    const approverRole = roleOf(ctx.actor, ['ts_lead', 'legal_approver']);
    const snap = { templateVersionId: p.noticeTemplateVersionId, channel: 'email', text: snapshot };
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        // [decided in build] 18's ImposeRestriction attaches only to a `review` account review, so an information
        // request opened earlier stays as the record of the request and a review is opened for the restriction.
        const review = await openAccountReview(w, {
          commandExecutionId: await cases.newId(w), practitionerId: c.subjectPractitionerId, subjectUserId: subject.userId, kind: 'review', category: c.caseType,
          caseId: c.id, openedByRole: approverRole, respondByAt, decisionPromisedOn, reasoning, linkedHoldIds: p.payEffect === 'hold_lines' ? p.holdIds : [],
          reasons: [{ reasonCode: p.reasonCode, sentence: reasoning, clauseRef: finding?.ruleRef ?? 'Practitioner Agreement', resolutionHint: input.resolutionHint, evidence }],
          snapshot: snap, secondApproverUserId: p.proposedBy, secondApproverRole: 'ts_investigator', commitments: ['C4', 'C5'], actor: ctx.actor,
        });
        if (!review.ok) return review;
        const restriction = await imposeRestriction(w, {
          commandExecutionId: await cases.newId(w), accountReviewId: review.value.accountReviewId, scope: p.scope, engagementId: p.engagementId, kind: p.isInterim ? 'interim' : 'final',
          reviewOn: p.reviewOn, reasonCode: p.reasonCode, reasoning, leastRestrictiveNote: rationale, evidence, secondApproverUserId: p.proposedBy as string, secondApproverRole: 'ts_investigator',
          snapshot: snap, commitments: ['C4', 'C5'], actor: ctx.actor, actorRole: approverRole,
        });
        if (!restriction.ok) return restriction;
        const u = await cases.updateProposal(w, p.id, 'proposed', {
          status: 'approved', approved_by: ctx.actor.userId, approved_at: ctx.now, decision_dr_id: restriction.value.decisionRecordId,
          account_review_id: review.value.accountReviewId, restriction_id: restriction.value.restrictionId,
        });
        if (!u.ok) return u;
        if (u.value.length === 0) return ofail('conflict');
        const cs = await cases.updateCase(w, c.id, 'restriction_proposed', { stage: 'notice_sent', account_review_id: review.value.accountReviewId, practitioner_informed_at: c.practitionerInformedAt ?? ctx.now });
        if (!cs.ok) return cs;
        const drTyped = formatTypedId('dcr', restriction.value.decisionRecordId);
        const e = await ctx.emit(
          OpsCaseRestrictionApproved,
          { case_id: formatTypedId('cas', c.id), proposal_id: formatTypedId('pac', p.id), account_review_id: formatTypedId('arv', review.value.accountReviewId), restriction_id: formatTypedId('rst', restriction.value.restrictionId), decision_record_id: drTyped },
          { aggregateId: c.id, subjectPractitionerId: c.subjectPractitionerId, tenantId: c.labOrgId, decisionRecordId: drTyped },
        );
        if (!e.ok) return e;
        return ok({ proposalId: p.id, caseId: c.id, accountReviewId: review.value.accountReviewId, restrictionId: restriction.value.restrictionId, decisionRecordId: drTyped });
      }),
    );
  },
});
