/**
 * Fraud findings (25 §3.4, §4.3; C5, OTS-5, OTS-6): the only gateway to forfeiting held pay. A finding names pay lines
 * that are already held under this case, rests on active payment, conduct or authenticity findings, and is approved
 * by a different person whose role is in `C5.fraud_approver_roles` at the finding's amount. It never deducts pay that
 * is not held (X3, X4); 17 forfeits only after an upheld appeal decision. An overturning appeal reverses it.
 */
import { assertSeparationOfDuties, OpsCaseFraudFindingRecorded, OpsCaseFraudFindingReversed } from '@pantheons/contracts/ops';
import { defineCommand, fail, formatTypedId, ok, toUuid, type CommandContext, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { fraudApproverRoles } from '../domain/parameters';
import { OPS_REASON } from '../domain/reason-codes';
import * as cases from '../infra/cases-repo';
import { commitmentParameter, practitionerFacts, putText, textOf } from '../infra/db';
import { isExcluded } from '../infra/kernel';
import { callUpstream, ListHoldsForCase } from '../infra/upstream';
import { caseForActor, TS_ROLES } from './cases';
import { audit, errorsOf, idempotencyKey, isStaffWith, isSystemFor, ofail, onceForKey, requireCommitmentParameter } from './support';

const uuid = z.uuid();

/** Lines held for the case (17 `ListHoldsForCase`): line → amount; null when 17 cannot answer (fail closed). */
async function heldLines(ctx: CommandContext, caseId: string): Promise<Map<string, { amountMinor: bigint; currency: string }> | null> {
  const h = await callUpstream(ctx.query, ctx.tx, ListHoldsForCase, { caseId });
  if (!h.available) return null;
  const out = new Map<string, { amountMinor: bigint; currency: string }>();
  for (const hold of h.value.filter((x) => x.status === 'active')) {
    const lines = (hold as { lines?: { payLineId: string; amountMinor: string }[] }).lines;
    if (Array.isArray(lines)) for (const l of lines) out.set(l.payLineId, { amountMinor: BigInt(l.amountMinor), currency: hold.currency });
    else for (const id of hold.payLineIds) out.set(id, { amountMinor: 0n, currency: hold.currency });
  }
  return out;
}

export const RecordFraudFinding = defineCommand({
  name: 'ops.RecordFraudFinding',
  consequential: false,
  input: z.object({ caseId: uuid, basisFindingIds: z.array(uuid).min(1).max(20), payLineIds: z.array(uuid).min(1).max(500), reasoning: z.string().trim().min(80).max(10000), idempotencyKey }),
  output: z.object({ fraudFindingId: uuid, amountMinor: z.string(), currency: z.string() }),
  errors: errorsOf('linesNotHeldForCase', 'accountReviewRequired', 'practitionerAccountMissing', 'parameterNotSet', 'dependencyUnavailable'),
  authorize: (actor) => isStaffWith(actor, [...TS_ROLES]),
  handler: async (ctx, input) => {
    const c = await caseForActor(ctx, input.caseId);
    if (!c.ok) return c;
    if (c.value.stage === 'closed') return ofail('conflict');
    if (c.value.accountReviewId === null) return ofail('accountReviewRequired');
    const accountOk = c.value.accountRequestStatus === 'received' || c.value.accountRequestStatus === 'waived' || (c.value.accountRequestStatus === 'requested' && c.value.accountResponseDueAt !== null && c.value.accountResponseDueAt < ctx.now);
    if (!accountOk) return ofail('practitionerAccountMissing');
    const findings = await cases.findings(ctx.tx, c.value.id);
    const valid = new Set(findings.filter((f) => !f.withdrawn && ['payment', 'conduct', 'authenticity'].includes(f.category)).map((f) => f.id));
    if (!input.basisFindingIds.every((id) => valid.has(id))) return ofail('validation', { field: 'basisFindingIds' });
    const standard = await requireCommitmentParameter<string>(ctx, 'C5.fraud_standard_of_proof');
    if (!standard.ok) return standard;
    const held = await heldLines(ctx, c.value.id);
    if (held === null) return ofail('dependencyUnavailable', { query: 'pay.ListHoldsForCase' });
    if (!input.payLineIds.every((l) => held.has(l))) return ofail('linesNotHeldForCase');
    const currencies = new Set(input.payLineIds.map((l) => held.get(l)?.currency));
    if (currencies.size !== 1) return ofail('validation', { field: 'payLineIds', reason: 'one currency per finding' });
    const amount = input.payLineIds.reduce((s, l) => s + (held.get(l)?.amountMinor ?? 0n), 0n);
    const currency = [...currencies][0] as string;
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const sha = await putText(w, input.reasoning);
        const r = await cases.insertFraud(w, { caseId: c.value.id, basis: input.basisFindingIds, lines: input.payLineIds, amountMinor: amount.toString(), currency, standardParamId: standard.value.id, reasoningSha: sha, proposedBy: ctx.actor.userId as string });
        if (!r.ok) return r;
        const id = r.value[0]?.id as string;
        await audit(ctx, 'create', 'fraud_finding', id, { case: c.value.id, lines: input.payLineIds.length, amount_minor: amount.toString(), currency });
        return ok({ fraudFindingId: id, amountMinor: amount.toString(), currency });
      }),
    );
  },
});

export const ApproveFraudFinding = defineCommand({
  name: 'ops.ApproveFraudFinding',
  consequential: true,
  reasonFamily: 'FRAUD',
  commitments: ['C5'],
  input: z.object({ fraudFindingId: uuid, reasonCode: z.string().regex(/^FRAUD\/[a-z][a-z0-9_]+$/).default('FRAUD/payment_fraud') }),
  output: z.object({ fraudFindingId: uuid, decisionRecordId: z.string() }),
  errors: errorsOf('secondApproverRequired', 'approverRoleNotPermitted', 'actorExcluded', 'linesNotHeldForCase', 'parameterNotSet'),
  authorize: (actor) => isStaffWith(actor, ['ts_lead', 'legal_approver']),
  handler: async (ctx, input) => {
    const f = await cases.findFraud(ctx.tx, input.fraudFindingId);
    if (!f) return ofail('notFound');
    if (f.status !== 'proposed') return ofail('conflict', { status: f.status });
    const c = await cases.findCase(ctx.tx, f.caseId);
    if (!c) return ofail('notFound');
    const rolesParam = await requireCommitmentParameter<unknown>(ctx, 'C5.fraud_approver_roles');
    if (!rolesParam.ok) return rolesParam;
    const allowed = fraudApproverRoles(rolesParam.value.value, BigInt(f.amountMinor));
    const subject = await practitionerFacts(ctx.tx, c.subjectPractitionerId);
    const excluded = await isExcluded(ctx.tx, c.id, ctx.actor.userId);
    const sod = assertSeparationOfDuties({
      ruleKey: 'fraud.find', actorUserId: f.proposedBy, secondApproverUserId: ctx.actor.userId, secondApproverRoles: ctx.actor.staffRoles ?? [], resolvedApproverRoles: allowed,
      subjectUserId: subject.userId, excludedUserIds: excluded ? [ctx.actor.userId as string] : [],
    });
    if (!sod.ok) {
      await ctx.asWriter('ops', () => audit(ctx, 'control_blocked', 'fraud_finding', f.id, { sod: sod.code }));
      return ofail(sod.code === 'OPS.APPROVER_ROLE_NOT_PERMITTED' ? 'approverRoleNotPermitted' : sod.code === 'OPS.SECOND_APPROVER_REQUIRED' ? 'secondApproverRequired' : 'actorExcluded');
    }
    const approverRole = (ctx.actor.staffRoles ?? []).find((r) => allowed.includes(r)) as 'ts_lead' | 'legal_approver';
    const held = await heldLines(ctx, c.id);
    if (held === null) return ofail('dependencyUnavailable', { query: 'pay.ListHoldsForCase' });
    if (!f.affectedPayLineIds.every((l) => held.has(l))) return ofail('linesNotHeldForCase');
    const reasoning = (await textOf(ctx.tx, f.reasoningSha256)) ?? '';
    const locker = await cases.locker(ctx.tx, c.id);
    const evidence = locker.filter((e) => e.findingId !== null && f.basisFindingIds.includes(e.findingId));
    const standard = await commitmentParameter<string>(ctx.tx, 'C5.fraud_standard_of_proof', ctx.now);
    return ctx.asWriter('ops', async (w) => {
      const dr = await ctx.recordDecision({
        action: 'FRAUD/find', reasonCode: input.reasonCode, reasoning, subject: { type: 'fraud_finding', id: f.id }, subjectPractitionerId: c.subjectPractitionerId,
        case: { type: 'ts_case', id: c.id }, secondApproverUserId: f.proposedBy, commitments: ['C5'],
        evidence: evidence.map((e) => ({ evidenceItemId: e.evidenceItemId, visible: e.isPractitionerVisible, ...(e.redactionReasonCode ? { redactionReasonCode: e.redactionReasonCode } : {}) })),
        facts: { pay_line_ids: f.affectedPayLineIds, amount_minor: f.amountMinor, currency: f.currency, standard_of_proof: standard?.value ?? null },
      });
      if (!dr.ok) return dr;
      const u = await cases.updateFraud(w, f.id, 'proposed', { status: 'approved', approved_by: ctx.actor.userId, approver_role: approverRole, approved_at: ctx.now, dr_id: toUuid(dr.value.decisionRecordId) });
      if (!u.ok) return u;
      if (u.value.length === 0) return ofail('conflict');
      const e = await ctx.emit(
        OpsCaseFraudFindingRecorded,
        { case_id: formatTypedId('cas', c.id), fraud_finding_id: formatTypedId('frf', f.id), pay_line_ids: f.affectedPayLineIds, amount: { amount_minor: f.amountMinor, currency: f.currency }, decision_record_id: dr.value.decisionRecordId },
        { aggregateId: c.id, subjectPractitionerId: c.subjectPractitionerId, tenantId: c.labOrgId },
      );
      if (!e.ok) return e;
      return ok({ fraudFindingId: f.id, decisionRecordId: dr.value.decisionRecordId });
    });
  },
});

export const RejectFraudFinding = defineCommand({
  name: 'ops.RejectFraudFinding',
  consequential: false,
  input: z.object({ fraudFindingId: uuid, reason: z.string().trim().min(20).max(4000) }),
  output: z.object({ fraudFindingId: uuid }),
  errors: errorsOf('conflict', 'secondApproverRequired'),
  authorize: (actor) => isStaffWith(actor, ['ts_lead', 'legal_approver']),
  handler: async (ctx, input) => decideProposed(ctx, input.fraudFindingId, 'rejected', input.reason),
});

export const WithdrawFraudFinding = defineCommand({
  name: 'ops.WithdrawFraudFinding',
  consequential: false,
  input: z.object({ fraudFindingId: uuid, reason: z.string().trim().min(10).max(4000) }),
  output: z.object({ fraudFindingId: uuid }),
  errors: errorsOf('conflict', 'forbidden'),
  authorize: (actor) => isStaffWith(actor, [...TS_ROLES]),
  handler: async (ctx, input) => decideProposed(ctx, input.fraudFindingId, 'withdrawn', input.reason),
});

async function decideProposed(ctx: CommandContext, id: string, to: 'rejected' | 'withdrawn', reason: string): Promise<Result<{ fraudFindingId: string }>> {
  const f = await cases.findFraud(ctx.tx, id);
  if (!f) return ofail('notFound');
  if (f.status !== 'proposed') return ofail('conflict');
  if (to === 'rejected' && f.proposedBy === ctx.actor.userId) return ofail('secondApproverRequired');
  if (to === 'withdrawn' && f.proposedBy !== ctx.actor.userId && !(ctx.actor.staffRoles ?? []).includes('ts_lead')) return ofail('forbidden');
  const c = await caseForActor(ctx, f.caseId);
  if (!c.ok) return c;
  return ctx.asWriter('ops', async (w) => {
    const u = await cases.updateFraud(w, f.id, 'proposed', { status: to });
    if (!u.ok) return u;
    await putText(w, reason);
    await audit(ctx, to === 'rejected' ? 'reject' : 'withdraw', 'fraud_finding', f.id);
    return ok({ fraudFindingId: f.id });
  });
}

export const reverseInput = z.object({
  fraudFindingId: uuid,
  reasoning: z.string().trim().min(40).max(10000),
  /** The appeal DR that overturned the decision (system path). */
  causeDrId: z.string().optional(),
  /** Correction path: ts_lead + legal_approver. */
  secondApproverUserId: uuid.optional(),
  secondApproverRoles: z.array(z.string()).default([]),
});

export const ReverseFraudFinding = defineCommand({
  name: 'ops.ReverseFraudFinding',
  consequential: true,
  reasonFamily: 'FRAUD',
  commitments: ['C5'],
  input: reverseInput,
  output: z.object({ fraudFindingId: uuid, decisionRecordId: z.string() }),
  errors: errorsOf('conflict', 'secondApproverRequired', 'approverRoleNotPermitted'),
  authorize: (actor) => isStaffWith(actor, ['ts_lead', 'legal_approver']) || isSystemFor(actor, ['ops.on_appeal_decided']),
  handler: async (ctx, input) => reverseFraud(ctx, input),
});

export async function reverseFraud(ctx: CommandContext, input: z.output<typeof reverseInput>): Promise<Result<{ fraudFindingId: string; decisionRecordId: string }>> {
  const f = await cases.findFraud(ctx.tx, input.fraudFindingId);
  if (!f) return ofail('notFound');
  if (f.status !== 'approved' || f.drId === null) return ofail('conflict', { status: f.status });
  const c = await cases.findCase(ctx.tx, f.caseId);
  if (!c) return ofail('notFound');
  if (ctx.actor.kind === 'staff') {
    const sod = assertSeparationOfDuties({ ruleKey: 'case.account_waiver', actorUserId: ctx.actor.userId as string, actorRoles: ctx.actor.staffRoles ?? [], secondApproverUserId: input.secondApproverUserId ?? null, secondApproverRoles: input.secondApproverRoles });
    // ts_lead + legal_approver (25 §5.1): the waiver rule has exactly that shape (legal second approver).
    if (!sod.ok) return ofail(sod.code === 'OPS.APPROVER_ROLE_NOT_PERMITTED' ? 'approverRoleNotPermitted' : 'secondApproverRequired');
  } else if (!input.causeDrId) {
    return fail({ code: 'OPS.VALIDATION', category: 'validation', details: { field: 'causeDrId' } });
  }
  return ctx.asWriter('ops', async (w) => {
    const dr = await ctx.recordDecision({
      action: 'FRAUD/reverse', reasonCode: ctx.actor.kind === 'system' ? OPS_REASON.fraudAppealOverturned : OPS_REASON.fraudCorrection, reasoning: input.reasoning,
      subject: { type: 'fraud_finding', id: f.id }, subjectPractitionerId: c.subjectPractitionerId, case: { type: 'ts_case', id: c.id }, reversesDrId: f.drId as string, reversalKind: 'overturn',
      ...(input.causeDrId ? { authorisedByDrId: input.causeDrId } : {}), ...(input.secondApproverUserId ? { secondApproverUserId: input.secondApproverUserId } : {}), commitments: ['C5'],
    });
    if (!dr.ok) return dr;
    const u = await cases.updateFraud(w, f.id, 'approved', { status: 'reversed', reversed_by_dr_id: toUuid(dr.value.decisionRecordId), reversed_at: ctx.now });
    if (!u.ok) return u;
    const e = await ctx.emit(OpsCaseFraudFindingReversed, { case_id: formatTypedId('cas', c.id), fraud_finding_id: formatTypedId('frf', f.id), reverses_decision_record_id: formatTypedId('dcr', f.drId as string) }, { aggregateId: c.id, subjectPractitionerId: c.subjectPractitionerId });
    if (!e.ok) return e;
    return ok({ fraudFindingId: f.id, decisionRecordId: dr.value.decisionRecordId });
  });
}
