/**
 * The Commitment Register (25 §3.9–§3.11, §4.8–§4.10; AP1, K4, D-73; 35 R-087, R-116, R-146). Copy goes live only
 * when a commitment is `claimed`, and only `AnnounceCommitment` (the owner with a sign-off holder of another
 * function) moves it there; `claimable` means "ready to announce". The gate requires an owner, an effective version,
 * effective parameters, passing CI and production results, live metrics, valid sign-offs by enough distinct people
 * and, for two-person commitments, at least `ops.two_person_min_eligible_humans` eligible people per SoD rule.
 */
import { approverRolesOf, OpsCommitmentClaimabilityChanged, OpsCommitmentParameterChanged, OpsEnforcementTestFailed, sodPolicy } from '@pantheons/contracts/ops';
import { defineCommand, ok, toUuid, type CommandContext, type Result, type StaffRole } from '@pantheons/kernel';
import { z } from 'zod';
import { decideMove, evaluateGate, gatePasses, parameterSetCanonical, SIGNOFF_ROLE, type GateCheck, type SignoffFacts } from '../domain/claimability';
import { checkEffectiveFrom, commitmentCodeOf, fraudApproverRoles, isValidValue, isWeakening, PARAMETER_KEY_PATTERN, VALUE_TYPES, type ValueType } from '../domain/parameters';
import { AUTO_REVOKE_REASON, OPS_REASON } from '../domain/reason-codes';
import type { Claimability } from '../domain/state-machines';
import { commitmentParameter, numberConfig, putText, staffCan } from '../infra/db';
import * as repo from '../infra/register-repo';
import { callUpstream, GetMetricStatus } from '../infra/upstream';
import { audit, errorsOf, idempotencyKey, isAnyStaff, isOpsSystem, isStaffWith, isSystemFor, ofail, onceForKey } from './support';

const uuid = z.uuid();
const code = z.string().regex(/^C([1-9]|1[0-9]|2[0-2])$/);
const SIGNOFF_ROLES: readonly StaffRole[] = ['data_owner', 'legal_approver', 'finance_approver'];
const FUNCTION_OF_ROLE: Readonly<Record<string, 'ops' | 'legal' | 'finance'>> = { data_owner: 'ops', legal_approver: 'legal', finance_approver: 'finance' };

function signoffFunctionsOf(roles: readonly string[]): ('ops' | 'legal' | 'finance')[] {
  return roles.flatMap((r) => (FUNCTION_OF_ROLE[r] ? [FUNCTION_OF_ROLE[r]] : []));
}

// ---- Gate evaluation (shared by RecomputeClaimability, AnnounceCommitment and the A-27 queries) ----------------

export async function parameterSetSha(ctx: { tx: CommandContext['tx']; now: string }, keys: readonly string[]): Promise<{ sha: string; effective: Set<string> }> {
  const pairs: { key: string; versionNo: number | null }[] = [];
  const effective = new Set<string>();
  for (const key of keys) {
    const v = await repo.effectiveVersionNo(ctx.tx, key, ctx.now);
    pairs.push({ key, versionNo: v });
    if (v !== null) effective.add(key);
  }
  return { sha: await repo.sha(ctx.tx, parameterSetCanonical(pairs)), effective };
}

export async function gateFor(ctx: Pick<CommandContext, 'tx' | 'now' | 'query'>, c: repo.CommitmentRow): Promise<GateCheck[]> {
  const versions = await repo.versionsOf(ctx.tx, c.id);
  const current = versions.find((v) => v.id === c.currentVersionId && v.status === 'effective') ?? versions.find((v) => v.status === 'effective') ?? null;
  const keys = current?.parameterKeys ?? [];
  const { sha, effective } = await parameterSetSha(ctx, keys);
  const ctrls = await repo.controls(ctx.tx, { commitmentId: c.id, activeOnly: true });
  const results = await repo.latestResults(ctx.tx, ctrls.map((x) => x.id));
  const metrics = current && current.metricKeys.length > 0 ? await callUpstream(ctx.query, ctx.tx, GetMetricStatus, { keys: current.metricKeys }) : null;
  const live = metrics === null ? new Set<string>() : metrics.available ? new Set(metrics.value.filter((m) => m.status === 'live_internal' || m.status === 'published').map((m) => m.key)) : null;
  const signoffRows = current ? (await repo.signoffsOf(ctx.tx, c.id)).filter((s) => s.versionId === current.id) : [];
  const latestBySigner = new Map<string, SignoffFacts>();
  for (const s of signoffRows) latestBySigner.set(`${s.fn}:${s.signerId}`, { fn: s.fn, signerId: s.signerId, action: s.action, parameterSetSha256: s.parameterSetSha256, recordedAtMs: Date.parse(s.recordedAt) });
  const revokedAt = c.claimability === 'revoked' ? await repo.lastRevocationAt(ctx.tx, c.id) : null;
  const eligibleByRule = new Map<string, number>();
  const fraudRoles = await commitmentParameter<unknown>(ctx.tx, 'C5.fraud_approver_roles', ctx.now);
  for (const key of new Set(ctrls.map((x) => x.twoPersonRuleKey).filter((k): k is string => k !== null))) {
    const rule = sodPolicy.get(key);
    const roles = rule ? approverRolesOf(rule, fraudRoles ? fraudApproverRoles(fraudRoles.value, 0n) : []) : [];
    eligibleByRule.set(key, roles.length === 0 ? 0 : await repo.eligibleStaffCount(ctx.tx, roles));
  }
  return evaluateGate({
    ownerSet: c.ownerStaffId !== null,
    versionEffective: current !== null,
    parameterKeys: keys,
    parametersEffective: effective,
    controls: ctrls.map((x) => {
      const r = results.get(x.id) ?? [];
      const ci = r.find((y) => y.environment === 'ci');
      const prod = r.find((y) => y.environment === 'production');
      return {
        controlKey: x.controlKey, probeKind: x.probeKind, isRequiredForClaim: x.isRequiredForClaim, twoPersonRuleKey: x.twoPersonRuleKey,
        latestCi: ci ? { outcome: ci.outcome, runAtMs: Date.parse(ci.runAt) } : null,
        latestProduction: prod ? { outcome: prod.outcome, runAtMs: Date.parse(prod.runAt) } : null,
      };
    }),
    nowMs: Date.parse(ctx.now),
    maxResultAgeDays: (await numberConfig(ctx.tx, 'ops.enforcement_result_max_age_days', ctx.now)) ?? 0,
    metricKeys: current?.metricKeys ?? [],
    liveMetrics: live,
    signoffs: [...latestBySigner.values()],
    currentParameterSetSha256: sha,
    minDistinctSigners: (await numberConfig(ctx.tx, 'ops.signoff_min_distinct_people', ctx.now)) ?? Number.POSITIVE_INFINITY,
    revokedAtMs: revokedAt === null ? null : Date.parse(revokedAt),
    requiresTwoPerson: c.requiresTwoPerson,
    eligibleByRule,
    minEligibleHumans: (await numberConfig(ctx.tx, 'ops.two_person_min_eligible_humans', ctx.now)) ?? Number.POSITIVE_INFINITY,
  });
}

async function moveClaimability(ctx: CommandContext, c: repo.CommitmentRow, to: Claimability, eventKind: string, drId: string | null, causeRef: string | null): Promise<Result<void>> {
  return ctx.asWriter('ops', async (w) => {
    const u = await repo.updateCommitment(w, c.id, { claimability: to }, c.claimability);
    if (!u.ok) return u;
    if (u.value.length === 0) return ofail('conflict');
    const ev = await repo.insertStatusEvent(w, { commitmentId: c.id, from: c.claimability, to, kind: eventKind, causeRef, drId: drId === null ? null : toUuid(drId) });
    if (!ev.ok) return ev;
    const e = await ctx.emit(OpsCommitmentClaimabilityChanged, { commitment_code: c.code, from: c.claimability, to, event_kind: eventKind }, { aggregateId: c.id, ...(drId ? { decisionRecordId: drId } : {}) });
    if (!e.ok) return e;
    return ok(undefined);
  });
}

/** RecomputeClaimability (25 §4.9) inside the caller's transaction; returns the claimability after the move. */
export async function recomputeClaimability(ctx: CommandContext, commitmentId: string, cause: string | null): Promise<Result<{ code: string; from: Claimability; to: Claimability; gate: GateCheck[] }>> {
  const c = await repo.findCommitment(ctx.tx, { id: commitmentId });
  if (!c) return ofail('notFound');
  const gate = await gateFor(ctx, c);
  const move = decideMove(c.claimability, gate);
  if (move.kind === 'none') return ok({ code: c.code, from: c.claimability, to: c.claimability, gate });
  const failed = gate.filter((g) => !g.passes).map((g) => `${g.condition}${g.detail ? ` (${g.detail})` : ''}`).join('; ');
  if (move.kind === 'to_claimable') {
    const dr = await ctx.asWriter('ops', () =>
      ctx.recordDecision({ action: 'COMMIT/claimable', reasonCode: OPS_REASON.commitGatePassed, reasoning: `Every claimability gate condition passes for ${c.code}; it is ready to announce, and copy stays pre-live until announced.`, subject: { type: 'commitment', id: c.id }, commitments: [c.code as `C${number}`] }),
    );
    if (!dr.ok) return dr;
    const m = await moveClaimability(ctx, c, 'claimable', move.eventKind, dr.value.decisionRecordId, cause);
    if (!m.ok) return m;
    return ok({ code: c.code, from: c.claimability, to: 'claimable', gate });
  }
  if (move.kind === 'revoke') {
    // AP4 does not apply: an automatic revocation protects practitioners from untrue claims (25 §3.9).
    const dr = await ctx.asWriter('ops', () =>
      ctx.recordDecision({ action: 'COMMIT/revoke', reasonCode: AUTO_REVOKE_REASON[move.eventKind] as string, reasoning: `Claimability of ${c.code} revoked automatically: ${failed}.`, subject: { type: 'commitment', id: c.id }, commitments: [c.code as `C${number}`], ...(cause ? { proposedByRule: `${move.eventKind}@1` } : {}) }),
    );
    if (!dr.ok) return dr;
    const m = await moveClaimability(ctx, c, 'revoked', move.eventKind, dr.value.decisionRecordId, cause);
    if (!m.ok) return m;
    return ok({ code: c.code, from: c.claimability, to: 'revoked', gate });
  }
  const m = await moveClaimability(ctx, c, 'not_claimable', move.eventKind, null, cause);
  if (!m.ok) return m;
  return ok({ code: c.code, from: c.claimability, to: 'not_claimable', gate });
}

// ---- Commitments, versions, controls --------------------------------------------------------------------------

export const DefineCommitment = defineCommand({
  name: 'ops.DefineCommitment',
  consequential: false,
  input: z.object({ code, nameKey: z.string().min(1).max(200), phase: z.enum(['mvp', 'v1', 'v2']), ownerFunction: z.enum(['ops', 'legal', 'finance', 'research', 'exec']), fallbackCopyKey: z.string().min(1).max(200), requiresTwoPersonControls: z.boolean().default(false) }),
  output: z.object({ commitmentId: uuid }),
  errors: errorsOf('conflict'),
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) =>
    ctx.asWriter('ops', async (w) => {
      const r = await repo.insertCommitment(w, { code: input.code, nameKey: input.nameKey, phase: input.phase, ownerFunction: input.ownerFunction, fallbackCopyKey: input.fallbackCopyKey, requiresTwoPerson: input.requiresTwoPersonControls });
      if (!r.ok) return r;
      const id = r.value[0]?.id;
      if (!id) return ofail('conflict', { code: input.code });
      await audit(ctx, 'create', 'commitment', id, { code: input.code });
      return ok({ commitmentId: id });
    }),
});

export const SetCommitmentOwner = defineCommand({
  name: 'ops.SetCommitmentOwner',
  consequential: true,
  reasonFamily: 'COMMIT',
  input: z.object({ code, ownerUserId: uuid, reasoning: z.string().trim().min(40).max(4000), secondApproverUserId: uuid, idempotencyKey }),
  output: z.object({ code, ownerUserId: uuid, decisionRecordId: z.string() }),
  errors: errorsOf('secondApproverRequired', 'notFound'),
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    if (input.secondApproverUserId === ctx.actor.userId) return ofail('secondApproverRequired');
    const c = await repo.findCommitment(ctx.tx, { code: input.code });
    if (!c) return ofail('notFound');
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const dr = await ctx.recordDecision({ action: 'COMMIT/owner', reasonCode: OPS_REASON.commitOwner, reasoning: input.reasoning, subject: { type: 'commitment', id: c.id }, secondApproverUserId: input.secondApproverUserId, commitments: [c.code as `C${number}`] });
        if (!dr.ok) return dr;
        const u = await repo.updateCommitment(w, c.id, { owner_staff_id: input.ownerUserId });
        if (!u.ok) return u;
        const re = await recomputeClaimability(ctx, c.id, 'owner_changed');
        if (!re.ok) return re;
        return ok({ code: c.code, ownerUserId: input.ownerUserId, decisionRecordId: dr.value.decisionRecordId });
      }),
    );
  },
});

async function ownerOrDataOwner(ctx: CommandContext, c: repo.CommitmentRow): Promise<boolean> {
  return c.ownerStaffId === ctx.actor.userId || (ctx.actor.staffRoles ?? []).includes('data_owner');
}

export const DraftCommitmentVersion = defineCommand({
  name: 'ops.DraftCommitmentVersion',
  consequential: false,
  input: z.object({
    code,
    policyText: z.string().trim().min(40).max(50000),
    policyDocumentVersionId: uuid.optional(),
    metricKeys: z.array(z.string().regex(/^LG-[A-Z0-9-]+$/)).max(20).default([]),
    parameterKeys: z.array(z.string().regex(PARAMETER_KEY_PATTERN)).max(40).default([]),
    enforcingPages: z.array(z.string().regex(/^A-[0-9]{2}$/)).max(20).default([]),
    idempotencyKey,
  }),
  output: z.object({ versionId: uuid, versionNo: z.number().int() }),
  errors: errorsOf('forbidden', 'notFound', 'validation'),
  authorize: isAnyStaff,
  handler: async (ctx, input) => {
    const c = await repo.findCommitment(ctx.tx, { code: input.code });
    if (!c) return ofail('notFound');
    if (!(await ownerOrDataOwner(ctx, c))) return ofail('forbidden');
    if (input.parameterKeys.some((k) => commitmentCodeOf(k) !== c.code)) return ofail('validation', { field: 'parameterKeys' });
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const policySha = await putText(w, input.policyText);
        const r = await repo.insertVersion(w, { commitmentId: c.id, operationalDefinitionKey: `commitment.${c.code}.operational_definition`, policyDocumentVersionId: input.policyDocumentVersionId ?? null, policySha256: policySha, metricKeys: input.metricKeys, parameterKeys: input.parameterKeys, enforcingPages: input.enforcingPages });
        if (!r.ok) return r;
        const row = r.value[0] as { id: string; version_no: number };
        await audit(ctx, 'create', 'commitment_version', row.id, { code: c.code, version_no: row.version_no });
        return ok({ versionId: row.id, versionNo: row.version_no });
      }),
    );
  },
});

export const SubmitCommitmentVersionForSignoff = defineCommand({
  name: 'ops.SubmitCommitmentVersionForSignoff',
  consequential: false,
  input: z.object({ versionId: uuid }),
  output: z.object({ versionId: uuid }),
  errors: errorsOf('metricUnknown', 'validation', 'conflict', 'forbidden', 'dependencyUnavailable'),
  authorize: isAnyStaff,
  handler: async (ctx, input) => {
    const v = await repo.findVersion(ctx.tx, input.versionId);
    if (!v) return ofail('notFound');
    const c = await repo.findCommitment(ctx.tx, { id: v.commitmentId });
    if (!c) return ofail('notFound');
    if (!(await ownerOrDataOwner(ctx, c))) return ofail('forbidden');
    if (v.status !== 'draft') return ofail('conflict');
    if (v.metricKeys.length === 0) return ofail('validation', { field: 'metricKeys' });
    const params = await repo.parametersOf(ctx.tx, c.id);
    const missing = v.parameterKeys.filter((k) => !params.some((p) => p.paramKey === k));
    if (missing.length > 0) return ofail('validation', { field: 'parameterKeys', missing });
    const metrics = await callUpstream(ctx.query, ctx.tx, GetMetricStatus, { keys: v.metricKeys });
    if (!metrics.available) return ofail('dependencyUnavailable', { query: 'ledger.GetMetricStatus' });
    const unknown = v.metricKeys.filter((k) => !metrics.value.some((m) => m.key === k));
    if (unknown.length > 0) return ofail('metricUnknown', { keys: unknown });
    return ctx.asWriter('ops', async (w) => {
      const u = await repo.updateVersion(w, v.id, 'draft', { status: 'in_signoff' });
      if (!u.ok) return u;
      await audit(ctx, 'submit', 'commitment_version', v.id);
      return ok({ versionId: v.id });
    });
  },
});

export const ReturnCommitmentVersion = defineCommand({
  name: 'ops.ReturnCommitmentVersion',
  consequential: false,
  input: z.object({ versionId: uuid, reason: z.string().trim().min(20).max(4000) }),
  output: z.object({ versionId: uuid }),
  errors: errorsOf('conflict', 'signerRoleMismatch'),
  authorize: (actor) => isStaffWith(actor, [...SIGNOFF_ROLES]),
  handler: async (ctx, input) => {
    const v = await repo.findVersion(ctx.tx, input.versionId);
    if (!v) return ofail('notFound');
    if (v.status !== 'in_signoff') return ofail('conflict');
    return ctx.asWriter('ops', async (w) => {
      const u = await repo.updateVersion(w, v.id, 'in_signoff', { status: 'draft' });
      if (!u.ok) return u;
      await putText(w, input.reason);
      await audit(ctx, 'return', 'commitment_version', v.id);
      return ok({ versionId: v.id });
    });
  },
});

export const DefineEnforcementControl = defineCommand({
  name: 'ops.DefineEnforcementControl',
  consequential: false,
  input: z.object({
    code,
    controlKey: z.string().regex(/^C([1-9]|1[0-9]|2[0-2])\.[a-z0-9_.]+$/),
    testName: z.string().regex(/^(iam|profile|vetting|labs|staffing|work|quality|pay|standing|record|ledger|delivery|comms|content|support|ops|platform|sec|e2e)(\.[a-z0-9_]+)+$/),
    enforcingModule: z.string().regex(/^[a-z]+$/),
    commandName: z.string().regex(/^[a-z]+\.[A-Z][A-Za-z0-9]+$/).optional(),
    probeKind: z.enum(['ci_only', 'prod_probe', 'both']).default('ci_only'),
    twoPersonRuleKey: z.string().optional(),
    isRequiredForClaim: z.boolean().default(true),
  }),
  output: z.object({ controlId: uuid }),
  errors: errorsOf('conflict', 'forbidden', 'validation'),
  authorize: isAnyStaff,
  handler: async (ctx, input) => {
    const c = await repo.findCommitment(ctx.tx, { code: input.code });
    if (!c) return ofail('notFound');
    if (!(await ownerOrDataOwner(ctx, c))) return ofail('forbidden');
    if (!input.controlKey.startsWith(`${c.code}.`)) return ofail('validation', { field: 'controlKey' });
    if (input.twoPersonRuleKey && !sodPolicy.get(input.twoPersonRuleKey)) return ofail('validation', { field: 'twoPersonRuleKey' });
    return ctx.asWriter('ops', async (w) => {
      const r = await repo.insertControl(w, { commitmentId: c.id, controlKey: input.controlKey, descriptionKey: `control.${input.testName}`, enforcingModule: input.enforcingModule, commandName: input.commandName ?? null, testName: input.testName, probeKind: input.probeKind, twoPersonRuleKey: input.twoPersonRuleKey ?? null, isRequiredForClaim: input.isRequiredForClaim });
      if (!r.ok) return r;
      await audit(ctx, 'create', 'enforcement_control', r.value[0]?.id as string, { control_key: input.controlKey, test_name: input.testName });
      const re = await recomputeClaimability(ctx, c.id, 'control_defined');
      if (!re.ok) return re;
      return ok({ controlId: r.value[0]?.id as string });
    });
  },
});

// ---- Parameters -----------------------------------------------------------------------------------------------

export const SetCommitmentParameter = defineCommand({
  name: 'ops.SetCommitmentParameter',
  consequential: false,
  input: z.object({
    paramKey: z.string().regex(PARAMETER_KEY_PATTERN),
    value: z.unknown(),
    valueType: z.enum(VALUE_TYPES),
    unitKey: z.string().max(80).optional(),
    allowedValues: z.array(z.unknown()).optional(),
    effectiveFrom: z.iso.datetime({ offset: true }),
    rationale: z.string().trim().min(40).max(4000),
    decisionRef: z.string().regex(/^D-[0-9]{2,3}$/).optional(),
    idempotencyKey,
  }),
  output: z.object({ parameterId: uuid, versionNo: z.number().int(), isWeakening: z.boolean() }),
  errors: errorsOf('parameterTypeInvalid', 'weakeningNoticeTooShort', 'forbidden', 'notFound'),
  authorize: isAnyStaff,
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'commitment_parameters:configure'))) return ofail('forbidden');
    const c = await repo.findCommitment(ctx.tx, { code: commitmentCodeOf(input.paramKey) });
    if (!c) return ofail('notFound');
    if (!isValidValue(input.value, input.valueType as ValueType, input.allowedValues ?? null)) return ofail('parameterTypeInvalid');
    const previous = await repo.latestApproved(ctx.tx, input.paramKey);
    const weakening = previous === null ? false : isWeakening(input.paramKey, input.valueType as ValueType, previous.value, input.value);
    const notice = (await numberConfig(ctx.tx, 'ops.weakening_notice_days', ctx.now)) ?? Number.POSITIVE_INFINITY;
    const check = checkEffectiveFrom({ nowMs: Date.parse(ctx.now), effectiveFromMs: Date.parse(input.effectiveFrom), weakening, noticeDays: notice });
    if (!check.ok) return weakening ? ofail('weakeningNoticeTooShort', { earliest: new Date(check.earliestMs).toISOString() }) : ofail('validation', { field: 'effectiveFrom' });
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const sha = await putText(w, input.rationale);
        const r = await repo.insertParameter(w, { key: input.paramKey, commitmentId: c.id, value: input.value, valueType: input.valueType, unitKey: input.unitKey ?? null, allowedValues: input.allowedValues ?? null, isWeakening: weakening, effectiveFrom: input.effectiveFrom, rationaleSha: sha, proposedBy: ctx.actor.userId as string, decisionRef: input.decisionRef ?? null });
        if (!r.ok) return r;
        const row = r.value[0] as { id: string; version_no: number };
        await audit(ctx, 'create', 'commitment_parameter', row.id, { key: input.paramKey, version_no: row.version_no, is_weakening: weakening });
        return ok({ parameterId: row.id, versionNo: row.version_no, isWeakening: weakening });
      }),
    );
  },
});

/** Approver ≠ proposer; the owner, or (owner proposed, or no owner role applies) a sign-off holder of another function. */
async function mayApproveParameter(ctx: CommandContext, c: repo.CommitmentRow, p: repo.ParameterRow): Promise<boolean> {
  if (p.proposedBy === ctx.actor.userId) return false;
  if (c.ownerStaffId === null) return false;
  if (c.ownerStaffId === ctx.actor.userId) return true;
  if (p.proposedBy !== c.ownerStaffId) return false;
  const fns = signoffFunctionsOf(ctx.actor.staffRoles ?? []);
  return fns.some((f) => f !== c.ownerFunction) && (await staffCan(ctx.tx, 'commitment_parameters:approve'));
}

export const ApproveCommitmentParameter = defineCommand({
  name: 'ops.ApproveCommitmentParameter',
  consequential: true,
  reasonFamily: 'COMMIT',
  commitments: ['C6'],
  input: z.object({ parameterId: uuid, reasoning: z.string().trim().min(40).max(4000) }),
  output: z.object({ parameterId: uuid, decisionRecordId: z.string(), claimability: z.string() }),
  errors: errorsOf('secondApproverRequired', 'conflict', 'notFound'),
  authorize: isAnyStaff,
  handler: async (ctx, input) => {
    const p = await repo.findParameter(ctx.tx, input.parameterId);
    if (!p) return ofail('notFound');
    if (p.status !== 'proposed') return ofail('conflict');
    const c = await repo.findCommitment(ctx.tx, { id: p.commitmentId });
    if (!c) return ofail('notFound');
    if (!(await mayApproveParameter(ctx, c, p))) return ofail('secondApproverRequired');
    return ctx.asWriter('ops', async (w) => {
      const dr = await ctx.recordDecision({ action: 'COMMIT/parameter', reasonCode: OPS_REASON.commitParameter, reasoning: input.reasoning, subject: { type: 'commitment_parameter', id: p.id }, secondApproverUserId: p.proposedBy, commitments: [c.code as `C${number}`, 'C6'], facts: { key: p.paramKey, version_no: p.versionNo, is_weakening: p.isWeakening } });
      if (!dr.ok) return dr;
      const u = await repo.decideParameter(w, p.id, 'approved', { approvedBy: ctx.actor.userId as string, approvedAt: ctx.now, drId: toUuid(dr.value.decisionRecordId) });
      if (!u.ok) return u;
      if (u.value.length === 0) return ofail('conflict');
      const e = await ctx.emit(OpsCommitmentParameterChanged, { commitment_code: c.code, param_key: p.paramKey, version_no: p.versionNo, effective_from: p.effectiveFrom, is_weakening: p.isWeakening, decision_record_id: dr.value.decisionRecordId }, { aggregateId: c.id });
      if (!e.ok) return e;
      const re = await recomputeClaimability(ctx, c.id, `parameter:${p.paramKey}@${p.versionNo}`);
      if (!re.ok) return re;
      return ok({ parameterId: p.id, decisionRecordId: dr.value.decisionRecordId, claimability: re.value.to });
    });
  },
});

async function closeParameter(ctx: CommandContext, id: string, to: 'rejected' | 'withdrawn', reason: string) {
  const p = await repo.findParameter(ctx.tx, id);
  if (!p) return ofail('notFound');
  if (p.status !== 'proposed') return ofail('conflict');
  if (to === 'withdrawn' && p.proposedBy !== ctx.actor.userId) return ofail('forbidden');
  if (to === 'rejected' && p.proposedBy === ctx.actor.userId) return ofail('secondApproverRequired');
  return ctx.asWriter('ops', async (w) => {
    const u = await repo.decideParameter(w, p.id, to, {});
    if (!u.ok) return u;
    await putText(w, reason);
    await audit(ctx, to === 'rejected' ? 'reject' : 'withdraw', 'commitment_parameter', p.id, { key: p.paramKey });
    return ok({ parameterId: p.id });
  });
}

export const RejectCommitmentParameter = defineCommand({
  name: 'ops.RejectCommitmentParameter',
  consequential: false,
  input: z.object({ parameterId: uuid, reason: z.string().trim().min(20).max(4000) }),
  output: z.object({ parameterId: uuid }),
  errors: errorsOf('conflict', 'secondApproverRequired'),
  authorize: (actor) => isStaffWith(actor, [...SIGNOFF_ROLES]),
  handler: async (ctx, input) => closeParameter(ctx, input.parameterId, 'rejected', input.reason),
});

export const WithdrawCommitmentParameter = defineCommand({
  name: 'ops.WithdrawCommitmentParameter',
  consequential: false,
  input: z.object({ parameterId: uuid, reason: z.string().trim().min(10).max(4000) }),
  output: z.object({ parameterId: uuid }),
  errors: errorsOf('conflict', 'forbidden'),
  authorize: isAnyStaff,
  handler: async (ctx, input) => closeParameter(ctx, input.parameterId, 'withdrawn', input.reason),
});

// ---- Sign-offs --------------------------------------------------------------------------------------------------

const signoffInput = z.object({ versionId: uuid, function: z.enum(['ops', 'legal', 'finance']), reasoning: z.string().trim().min(40).max(4000) });

async function signoff(ctx: CommandContext, input: z.output<typeof signoffInput>, action: 'sign' | 'withdraw') {
  if (!(ctx.actor.staffRoles ?? []).includes(SIGNOFF_ROLE[input.function])) return ofail('signerRoleMismatch');
  const v = await repo.findVersion(ctx.tx, input.versionId);
  if (!v) return ofail('notFound');
  if (v.status !== 'in_signoff' && v.status !== 'effective') return ofail('conflict', { status: v.status });
  const c = await repo.findCommitment(ctx.tx, { id: v.commitmentId });
  if (!c) return ofail('notFound');
  const { sha } = await parameterSetSha(ctx, v.parameterKeys);
  return ctx.asWriter('ops', async (w) => {
    const dr = await ctx.recordDecision({ action: 'COMMIT/signoff', reasonCode: OPS_REASON.commitSignoff, reasoning: input.reasoning, subject: { type: 'commitment_version', id: v.id }, commitments: [c.code as `C${number}`], facts: { function: input.function, action, parameter_set_sha256: sha } });
    if (!dr.ok) return dr;
    const ins = await repo.insertSignoff(w, { commitmentId: c.id, versionId: v.id, fn: input.function, action, signerId: ctx.actor.userId as string, parameterSetSha256: sha, drId: toUuid(dr.value.decisionRecordId) });
    if (!ins.ok) return ins;
    let versionStatus = v.status;
    if (action === 'sign' && v.status === 'in_signoff') {
      // The third valid sign-off makes the version effective (25 §3.10), by enough distinct people.
      const all = (await repo.signoffsOf(w, c.id)).filter((s) => s.versionId === v.id);
      const latest = new Map<string, repo.SignoffRow>();
      for (const s of all) latest.set(`${s.fn}:${s.signerId}`, s);
      const valid = [...latest.values()].filter((s) => s.action === 'sign' && s.parameterSetSha256 === sha);
      const fns = new Set(valid.map((s) => s.fn));
      const people = new Set(valid.map((s) => s.signerId));
      const minPeople = (await numberConfig(w, 'ops.signoff_min_distinct_people', ctx.now)) ?? Number.POSITIVE_INFINITY;
      if (fns.size === 3 && people.size >= minPeople) {
        const prev = (await repo.versionsOf(w, c.id)).find((x) => x.status === 'effective');
        if (prev) {
          const s = await repo.updateVersion(w, prev.id, 'effective', { status: 'superseded' });
          if (!s.ok) return s;
        }
        const e = await repo.updateVersion(w, v.id, 'in_signoff', { status: 'effective', effective_at: ctx.now });
        if (!e.ok) return e;
        const cu = await repo.updateCommitment(w, c.id, { current_version_id: v.id });
        if (!cu.ok) return cu;
        versionStatus = 'effective';
      }
    }
    const re = await recomputeClaimability(ctx, c.id, `signoff:${input.function}`);
    if (!re.ok) return re;
    return ok({ signoffId: ins.value[0]?.id as string, versionStatus, claimability: re.value.to, decisionRecordId: dr.value.decisionRecordId });
  });
}

const signoffOutput = z.object({ signoffId: uuid, versionStatus: z.string(), claimability: z.string(), decisionRecordId: z.string() });

export const SignOffCommitment = defineCommand({
  name: 'ops.SignOffCommitment',
  consequential: true,
  reasonFamily: 'COMMIT',
  input: signoffInput,
  output: signoffOutput,
  errors: errorsOf('signerRoleMismatch', 'conflict'),
  authorize: (actor) => isStaffWith(actor, [...SIGNOFF_ROLES]),
  handler: async (ctx, input) => signoff(ctx, input, 'sign'),
});

export const WithdrawSignOff = defineCommand({
  name: 'ops.WithdrawSignOff',
  consequential: true,
  reasonFamily: 'COMMIT',
  input: signoffInput,
  output: signoffOutput,
  errors: errorsOf('signerRoleMismatch', 'conflict'),
  authorize: (actor) => isStaffWith(actor, [...SIGNOFF_ROLES]),
  handler: async (ctx, input) => signoff(ctx, input, 'withdraw'),
});

// ---- Announce, withdraw, revoke, recompute ---------------------------------------------------------------------

export const AnnounceCommitment = defineCommand({
  name: 'ops.AnnounceCommitment',
  consequential: true,
  reasonFamily: 'COMMIT',
  input: z.object({ code, reasoning: z.string().trim().min(40).max(4000), secondApproverUserId: uuid, secondApproverRoles: z.array(z.string()).min(1) }),
  output: z.object({ code, claimability: z.literal('claimed'), decisionRecordId: z.string() }),
  errors: errorsOf('notClaimable', 'forbidden', 'secondApproverRequired'),
  authorize: isAnyStaff,
  handler: async (ctx, input) => {
    const c = await repo.findCommitment(ctx.tx, { code: input.code });
    if (!c) return ofail('notFound');
    if (c.ownerStaffId !== ctx.actor.userId) return ofail('forbidden', { reason: 'only the commitment owner announces' });
    if (input.secondApproverUserId === ctx.actor.userId) return ofail('secondApproverRequired');
    const fns = signoffFunctionsOf(input.secondApproverRoles);
    if (!fns.some((f) => f !== c.ownerFunction)) return ofail('secondApproverRequired', { reason: 'a sign-off holder of another function' });
    if (c.claimability !== 'claimable') return ofail('notClaimable', { claimability: c.claimability });
    const gate = await gateFor(ctx, c);
    if (!gatePasses(gate)) return ofail('notClaimable', { failing: gate.filter((g) => !g.passes).map((g) => g.condition) });
    return ctx.asWriter('ops', async () => {
      const dr = await ctx.recordDecision({ action: 'COMMIT/announce', reasonCode: OPS_REASON.commitAnnounce, reasoning: input.reasoning, subject: { type: 'commitment', id: c.id }, secondApproverUserId: input.secondApproverUserId, commitments: [c.code as `C${number}`] });
      if (!dr.ok) return dr;
      return ok(dr.value);
    }).then(async (dr) => {
      if (!dr.ok) return dr;
      const m = await moveClaimability(ctx, c, 'claimed', 'announced', dr.value.decisionRecordId, null);
      if (!m.ok) return m;
      return ok({ code: c.code, claimability: 'claimed' as const, decisionRecordId: dr.value.decisionRecordId });
    });
  },
});

export const WithdrawCommitmentAnnouncement = defineCommand({
  name: 'ops.WithdrawCommitmentAnnouncement',
  consequential: true,
  reasonFamily: 'COMMIT',
  input: z.object({ code, reasoning: z.string().trim().min(40).max(4000) }),
  output: z.object({ code, claimability: z.literal('claimable'), decisionRecordId: z.string() }),
  errors: errorsOf('conflict', 'forbidden'),
  authorize: isAnyStaff,
  handler: async (ctx, input) => {
    const c = await repo.findCommitment(ctx.tx, { code: input.code });
    if (!c) return ofail('notFound');
    if (c.ownerStaffId !== ctx.actor.userId) return ofail('forbidden');
    if (c.claimability !== 'claimed') return ofail('conflict');
    const dr = await ctx.asWriter('ops', () => ctx.recordDecision({ action: 'COMMIT/withdraw_announcement', reasonCode: OPS_REASON.commitWithdrawAnnouncement, reasoning: input.reasoning, subject: { type: 'commitment', id: c.id }, commitments: [c.code as `C${number}`] }));
    if (!dr.ok) return dr;
    const m = await moveClaimability(ctx, c, 'claimable', 'announcement_withdrawn', dr.value.decisionRecordId, null);
    if (!m.ok) return m;
    return ok({ code: c.code, claimability: 'claimable' as const, decisionRecordId: dr.value.decisionRecordId });
  },
});

export const RevokeClaimability = defineCommand({
  name: 'ops.RevokeClaimability',
  consequential: true,
  reasonFamily: 'COMMIT',
  input: z.object({ code, reasoning: z.string().trim().min(40).max(4000) }),
  output: z.object({ code, claimability: z.literal('revoked'), decisionRecordId: z.string() }),
  errors: errorsOf('conflict', 'forbidden'),
  authorize: isAnyStaff,
  handler: async (ctx, input) => {
    const c = await repo.findCommitment(ctx.tx, { code: input.code });
    if (!c) return ofail('notFound');
    const holder = (ctx.actor.staffRoles ?? []).some((r) => (SIGNOFF_ROLES as readonly string[]).includes(r));
    if (c.ownerStaffId !== ctx.actor.userId && !holder) return ofail('forbidden');
    if (c.claimability !== 'claimable' && c.claimability !== 'claimed') return ofail('conflict');
    const dr = await ctx.asWriter('ops', () => ctx.recordDecision({ action: 'COMMIT/revoke', reasonCode: OPS_REASON.commitRevokedByHolder, reasoning: input.reasoning, subject: { type: 'commitment', id: c.id }, commitments: [c.code as `C${number}`] }));
    if (!dr.ok) return dr;
    const m = await moveClaimability(ctx, c, 'revoked', 'revoked_by_holder', dr.value.decisionRecordId, null);
    if (!m.ok) return m;
    return ok({ code: c.code, claimability: 'revoked' as const, decisionRecordId: dr.value.decisionRecordId });
  },
});

export const RecomputeClaimability = defineCommand({
  name: 'ops.RecomputeClaimability',
  // Records a DR only when claimability moves (COMMIT/claimable or COMMIT/revoke); a no-op recompute records none.
  consequential: false,
  input: z.object({ codes: z.array(code).max(22).optional(), cause: z.string().max(200).optional() }),
  output: z.object({ results: z.array(z.object({ code: z.string(), from: z.string(), to: z.string() })) }),
  authorize: (actor) => isOpsSystem(actor),
  handler: async (ctx, input) => {
    const all = await repo.listCommitments(ctx.tx);
    const results: { code: string; from: string; to: string }[] = [];
    for (const c of all.filter((x) => !input.codes || input.codes.includes(x.code))) {
      const r = await recomputeClaimability(ctx, c.id, input.cause ?? ctx.actor.job ?? null);
      if (!r.ok) return r;
      results.push({ code: r.value.code, from: r.value.from, to: r.value.to });
    }
    return ok({ results });
  },
});

// ---- Enforcement test results ----------------------------------------------------------------------------------

export const recordResultInput = z.object({
  testName: z.string().min(3).max(200),
  environment: z.enum(['ci', 'staging', 'production']),
  runKind: z.enum(['ci', 'probe']),
  commitSha: z.string().regex(/^[0-9a-f]{40}$/),
  outcome: z.enum(['pass', 'fail', 'error', 'skipped']),
  runAt: z.iso.datetime({ offset: true }),
  jobRunId: uuid.optional(),
  ciRunUrl: z.string().regex(/^https:\/\/github\.com\//).optional(),
});

export async function recordResult(ctx: CommandContext, input: z.output<typeof recordResultInput>): Promise<Result<{ resultId: string | null; revoked: string[] }>> {
  const control = await repo.controlByTestName(ctx.tx, input.testName);
  if (!control) {
    await ctx.asWriter('ops', () => audit(ctx, 'unknown_test_name', 'enforcement_control', '00000000-0000-0000-0000-000000000000', { test_name: input.testName, commit_sha: input.commitSha }));
    return ofail('unknownTestName', { testName: input.testName });
  }
  const ins = await ctx.asWriter('ops', (w) => repo.insertResult(w, { controlId: control.id, testName: input.testName, environment: input.environment, runKind: input.runKind, commitSha: input.commitSha, outcome: input.outcome, runAt: input.runAt, jobRunId: input.jobRunId ?? null, ciRunUrl: input.ciRunUrl ?? null }));
  if (!ins.ok) return ins;
  const resultId = ins.value[0]?.id ?? null;
  const revoked: string[] = [];
  if (resultId !== null && input.outcome !== 'pass' && input.outcome !== 'skipped') {
    const e = await ctx.asWriter('ops', () => ctx.emit(OpsEnforcementTestFailed, { control_key: control.controlKey, test_name: input.testName, environment: input.environment, commit_sha: input.commitSha }, { aggregateId: control.id }));
    if (!e.ok) return e;
    const re = await recomputeClaimability(ctx, control.commitmentId, `etr:${resultId}`);
    if (!re.ok) return re;
    if (re.value.to === 'revoked' && re.value.from !== 'revoked') revoked.push(re.value.code);
  }
  return ok({ resultId, revoked });
}

export const RecordEnforcementTestResult = defineCommand({
  name: 'ops.RecordEnforcementTestResult',
  consequential: false,
  input: recordResultInput,
  output: z.object({ resultId: uuid.nullable(), revoked: z.array(z.string()) }),
  errors: errorsOf('unknownTestName'),
  authorize: (actor) => isSystemFor(actor, ['ops.record_enforcement_tests', 'ops.run_control_probes']),
  handler: async (ctx, input) => recordResult(ctx, input),
});
