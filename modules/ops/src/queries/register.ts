/**
 * A-27 and the public reads of the Commitment Register (25 §5.2): the register table, a commitment's detail with its
 * gate, public claimability (23's copy gates read it; live copy only at `claimed`), getParameter, the signal-input
 * catalogue (M-11), the separation-of-duties catalogue with eligible-people counts (A-27, A-29) and the v2 moderation
 * log.
 */
import { GetCommitmentDetail, GetCommitmentParameter, GetCommitmentRegister, GetCommitmentStatus, GetModerationLog, GetSignalInputCatalogue, ListSeparationOfDutiesRules, approverRolesOf, sodPolicy } from '@pantheons/contracts/ops';
import { defineQuery, fail, ok, type QueryContext } from '@pantheons/kernel';
import { atReq, commitmentParameter, guarded, numberConfig, sql, staffCan } from '../infra/db';
import { fraudApproverRoles } from '../domain/parameters';
import * as queue from '../infra/queue-repo';
import * as repo from '../infra/register-repo';
import * as signals from '../infra/signals-repo';
import { gateFor, parameterSetSha } from '../commands/register';

const isStaff = (actor: QueryContext['actor']) => actor.kind === 'staff' && actor.userId !== null;

async function row(ctx: QueryContext, c: repo.CommitmentRow) {
  const versions = await repo.versionsOf(ctx.tx, c.id);
  const current = versions.find((v) => v.status === 'effective') ?? null;
  const latest = versions[0] ?? null;
  const ctrls = await repo.controls(ctx.tx, { commitmentId: c.id, activeOnly: true });
  const results = await repo.latestResults(ctx.tx, ctrls.map((x) => x.id));
  let passing = 0;
  let failing = 0;
  for (const x of ctrls) {
    const r = results.get(x.id) ?? [];
    if (r.some((y) => y.outcome === 'fail' || y.outcome === 'error')) failing += 1;
    else if (r.some((y) => y.environment === 'ci' && y.outcome === 'pass') && (x.probeKind === 'ci_only' || r.some((y) => y.environment === 'production' && y.outcome === 'pass'))) passing += 1;
  }
  const sv = current ?? latest;
  const fns = { ops: false, legal: false, finance: false };
  if (sv) {
    const { sha } = await parameterSetSha(ctx, sv.parameterKeys);
    const latestBySigner = new Map<string, repo.SignoffRow>();
    for (const s of (await repo.signoffsOf(ctx.tx, c.id)).filter((x) => x.versionId === sv.id)) latestBySigner.set(`${s.fn}:${s.signerId}`, s);
    for (const s of latestBySigner.values()) if (s.action === 'sign' && s.parameterSetSha256 === sha) fns[s.fn] = true;
  }
  const claims = await repo.claimsOf(ctx.tx, c.id);
  return {
    code: c.code, nameKey: c.nameKey, phase: c.phase, ownerFunction: c.ownerFunction, hasOwner: c.ownerStaffId !== null, ownerIsMe: c.ownerStaffId === ctx.actor.userId,
    versionNo: sv?.versionNo ?? null, versionStatus: sv?.status ?? null, enforcingPages: sv?.enforcingPages ?? [], controls: { total: ctrls.length, passing, failing }, signoffs: fns,
    claimability: c.claimability, claimedOnPages: new Set(claims.filter((x) => x.isLiveVariant).flatMap((x) => x.pageIds)).size, lastBreachAt: c.lastBreachAt, requiresTwoPerson: c.requiresTwoPerson,
  };
}

export const getCommitmentRegister = defineQuery(GetCommitmentRegister, {
  authorize: (actor) => isStaff(actor) || actor.kind === 'system',
  handler: async (ctx) => {
    const all = await repo.listCommitments(ctx.tx);
    const out = [];
    for (const c of all) out.push(await row(ctx, c));
    return ok(out as never);
  },
});

export const getCommitmentDetail = defineQuery(GetCommitmentDetail, {
  authorize: (actor) => isStaff(actor) || actor.kind === 'system',
  handler: async (ctx, input) => {
    const c = await repo.findCommitment(ctx.tx, { code: input.code });
    if (!c) return ok(null);
    const [versions, params, ctrls, signoffs, events, claims] = await Promise.all([repo.versionsOf(ctx.tx, c.id), repo.parametersOf(ctx.tx, c.id), repo.controls(ctx.tx, { commitmentId: c.id }), repo.signoffsOf(ctx.tx, c.id), repo.statusEvents(ctx.tx, c.id), repo.claimsOf(ctx.tx, c.id)]);
    const results = await repo.latestResults(ctx.tx, ctrls.map((x) => x.id));
    const effective = versions.find((v) => v.status === 'effective') ?? versions[0] ?? null;
    const sha = effective ? (await parameterSetSha(ctx, effective.parameterKeys)).sha : '';
    const versionNo = new Map(versions.map((v) => [v.id, v.versionNo]));
    return ok({
      row: await row(ctx, c),
      commitmentId: c.id,
      versions: versions.map((v) => ({ id: v.id, versionNo: v.versionNo, status: v.status, policySha256: v.policySha256, metricKeys: v.metricKeys, parameterKeys: v.parameterKeys, effectiveAt: v.effectiveAt })),
      parameters: params.map((p) => ({ id: p.id, paramKey: p.paramKey, versionNo: p.versionNo, value: p.value, valueType: p.valueType, status: p.status, isWeakening: p.isWeakening, effectiveFrom: p.effectiveFrom, proposedAt: p.proposedAt, approvedAt: p.approvedAt, decisionRef: p.decisionRef, proposedByMe: p.proposedBy === ctx.actor.userId })),
      controls: ctrls.map((x) => ({ id: x.id, controlKey: x.controlKey, testName: x.testName, enforcingModule: x.enforcingModule, probeKind: x.probeKind, twoPersonRuleKey: x.twoPersonRuleKey, isRequiredForClaim: x.isRequiredForClaim, latest: results.get(x.id) ?? [] })),
      signoffs: signoffs.map((s) => ({ function: s.fn, action: s.action, versionNo: versionNo.get(s.versionId) ?? 0, signerIsMe: s.signerId === ctx.actor.userId, recordedAt: s.recordedAt, valid: s.action === 'sign' && effective?.id === s.versionId && s.parameterSetSha256 === sha })),
      statusEvents: events,
      claims,
      gate: await gateFor(ctx as never, c),
    } as never);
  },
});

/** Public (no internal detail): what 23's copy gates and the public pages read (35 R-116). */
export const getCommitmentStatus = defineQuery(GetCommitmentStatus, {
  handler: async (ctx, input) => {
    const rows = await sql(ctx.tx)<{ code: string; claimability: 'not_claimable' | 'claimable' | 'claimed' | 'revoked'; updated_at: Date }[]>`select code, claimability, updated_at from ops.commitment_status_public_rows()`;
    return ok(rows.filter((r) => !input.code || r.code === input.code).map((r) => ({ code: r.code, claimability: r.claimability, asOf: atReq(r.updated_at) })) as never);
  },
});

/** getParameter (00 §12.3): staff and system read any key; anonymous, practitioner and lab callers only public keys. */
export const getCommitmentParameterQuery = defineQuery(GetCommitmentParameter, {
  handler: async (ctx, input) => {
    const at = input.at ?? ctx.now;
    const privileged = ctx.actor.kind === 'staff' || ctx.actor.kind === 'system';
    const r = await guarded(ctx.tx, (s) =>
      privileged
        ? s<{ parameter_id: string; param_key: string; version_no: number; value: unknown; value_type: string; unit_key: string | null; effective_from: Date }[]>`select parameter_id, param_key, version_no, value, value_type, unit_key, effective_from from ops.get_commitment_parameter(${input.key}, ${at}::timestamptz)`
        : s<{ parameter_id: string; param_key: string; version_no: number; value: unknown; value_type: string; unit_key: string | null; effective_from: Date }[]>`select parameter_id, param_key, version_no, value, value_type, unit_key, effective_from from ops.get_public_commitment_parameter(${input.key}, ${at}::timestamptz)`,
    );
    if (!r.ok) return r;
    const p = r.value[0];
    if (!p) return fail({ code: 'OPS.PARAMETER_NOT_SET', category: 'precondition', details: { key: input.key } });
    return ok({ key: p.param_key, parameterId: p.parameter_id, value: p.value, valueType: p.value_type, unitKey: p.unit_key, versionNo: p.version_no, effectiveFrom: atReq(p.effective_from) } as never);
  },
});

export const getSignalInputCatalogue = defineQuery(GetSignalInputCatalogue, {
  handler: async (ctx) => {
    const cat = await signals.catalogue(ctx.tx);
    return ok(cat.filter((c) => c.isActive).map((c) => ({ inputKey: c.inputKey, descriptionKey: c.descriptionKey, c9Class: c.c9Class, disclosedOnM11Version: c.disclosedOnM11Version, sourceModule: c.sourceModule, decisionRef: c.decisionRef })));
  },
});

export const listSeparationOfDutiesRules = defineQuery(ListSeparationOfDutiesRules, {
  authorize: isStaff,
  handler: async (ctx) => {
    const canCount = await staffCan(ctx.tx, 'commitments:read');
    const minimum = await numberConfig(ctx.tx, 'ops.two_person_min_eligible_humans', ctx.now);
    const fraudRoles = await commitmentParameter<unknown>(ctx.tx, 'C5.fraud_approver_roles', ctx.now);
    const rules = [];
    for (const r of sodPolicy.rules) {
      const roles = approverRolesOf(r, fraudRoles ? fraudApproverRoles(fraudRoles.value, 0n) : []);
      rules.push({
        key: r.key, actions: [...r.actions], actorRoles: [...r.actorRoles], approverRoles: [...r.approverRoles], twoPerson: r.twoPerson, differentTeam: String(r.differentTeam), fieldGate: String(r.fieldGate), commitments: [...r.commitments],
        eligibleApprovers: canCount && r.twoPerson && roles.length > 0 ? await repo.eligibleStaffCount(ctx.tx, roles) : null, minimum: r.twoPerson ? minimum : null,
      });
    }
    return ok({ version: sodPolicy.version, rules });
  },
});

export const getModerationLog = defineQuery(GetModerationLog, {
  handler: async (ctx) => {
    const entries = await queue.moderationLog(ctx.tx);
    const canDecide = ctx.actor.kind === 'staff' && (await staffCan(ctx.tx, 'moderation:decide'));
    return ok({ entries, queue: canDecide ? await queue.moderationQueue(ctx.tx) : null } as never);
  },
});
