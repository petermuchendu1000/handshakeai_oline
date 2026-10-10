/**
 * Shared predicates and helpers for 20's commands (20 §6.1 role × action matrix). Row-level checks are RLS plus the
 * WHERE clauses in infra/; these are the actor-level gates.
 */
import {
  fail,
  hasStaffRole,
  ok,
  type ActorContext,
  type CommandContext,
  type CommitmentId,
  type RecordDecisionInput,
  type RecordedDecision,
  type Result,
  type StaffRole,
} from '@pantheons/kernel';
import { LEDGER_ERRORS } from '../domain/errors';
import { OpsGetCommitmentParameter } from './_ops/upstream';
import type { Thresholds } from '../domain/disclosure';

export { fail, ok };

export function isStaffWith(actor: ActorContext, roles: readonly StaffRole[]): boolean {
  return actor.kind === 'staff' && actor.userId !== null && roles.some((r) => hasStaffRole(actor, r));
}

export function isAnySystem(actor: ActorContext): boolean {
  return actor.kind === 'system' && actor.userId === null;
}

export function isSystemJob(actor: ActorContext, job: string): boolean {
  return actor.kind === 'system' && actor.userId === null && (actor.job === job || actor.job === undefined || actor.job.startsWith('ledger.'));
}

export function userId(ctx: Pick<CommandContext, 'actor'>): string {
  return ctx.actor.userId as string;
}

/** Reads an integer parameter; a missing one fails closed (LEDGER.PARAMETER_MISSING). */
export async function intParam(ctx: Pick<CommandContext, 'getParameter' | 'now'>, key: string): Promise<Result<number>> {
  const r = await ctx.getParameter<unknown>(key, ctx.now);
  if (!r.ok) return fail({ ...LEDGER_ERRORS.parameterMissing, details: { key } });
  const n = Number(r.value.value);
  if (!Number.isFinite(n)) return fail({ ...LEDGER_ERRORS.parameterMissing, details: { key, reason: 'not_numeric' } });
  return ok(n);
}

/**
 * A C-prefixed value is a **commitment** parameter: 20 §2.4 puts it in `ops.commitment_parameters`, not in
 * `platform.config_parameters`, so `ctx.getParameter` can never resolve one (it answered
 * `LEDGER.PARAMETER_MISSING` for `C6.freeze_settle_business_days` and `C6.freeze_due_business_days`, which stopped
 * every quarter from being opened). It is read through 25's `GetCommitmentParameter`, which answers only an
 * **approved** value: a `proposed` value is deliberately not usable, because changing a commitment N is a
 * two-person Ops decision (`COMMIT/parameter`, 25 §4.12). A clean, specific failure is the honest behaviour when
 * the value is still awaiting sign-off, so the error carries the key and says so.
 */
export async function commitmentIntParam(ctx: Pick<CommandContext, 'query' | 'tx'>, key: string): Promise<Result<number>> {
  const r = await ctx.query(OpsGetCommitmentParameter, ctx.tx, { key });
  if (!r.ok) {
    return fail({
      ...LEDGER_ERRORS.parameterMissing,
      details: { key, source: 'ops.commitment_parameters', reason: r.error.code === 'OPS.PARAMETER_NOT_SET' ? 'awaiting_signoff' : r.error.code },
    });
  }
  const n = Number(r.value.value);
  if (!Number.isFinite(n)) return fail({ ...LEDGER_ERRORS.parameterMissing, details: { key, reason: 'not_numeric' } });
  return ok(n);
}

/** Same, but `null` when the parameter is unavailable (disclosure then suppresses: fail closed for the audience). */
export async function optionalIntParam(ctx: Pick<CommandContext, 'getParameter' | 'now'>, key: string): Promise<number | null> {
  const r = await intParam(ctx, key);
  return r.ok ? r.value : null;
}

export async function textParam(ctx: Pick<CommandContext, 'getParameter' | 'now'>, key: string): Promise<Result<string>> {
  const r = await ctx.getParameter<unknown>(key, ctx.now);
  if (!r.ok || typeof r.value.value !== 'string') return fail({ ...LEDGER_ERRORS.parameterMissing, details: { key } });
  return ok(r.value.value);
}

/** Same as `commitmentIntParam`, but `null` when unapproved: disclosure then suppresses (fail closed, 20 §4.3). */
export async function optionalCommitmentIntParam(ctx: Pick<CommandContext, 'query' | 'tx'>, key: string): Promise<number | null> {
  const r = await commitmentIntParam(ctx, key);
  return r.ok ? r.value : null;
}

/**
 * Disclosure thresholds (20 §2.4); each unavailable one is null, which suppresses rather than widens. The two
 * `C6.*` values are commitment parameters and come from 25, the `ledger.*` values from 26 (20 §2.4).
 */
export async function thresholds(ctx: Pick<CommandContext, 'getParameter' | 'now' | 'query' | 'tx'>): Promise<Thresholds> {
  return {
    publicMinN: await optionalCommitmentIntParam(ctx, 'C6.public_min_n'),
    publicMinProjects: await optionalCommitmentIntParam(ctx, 'C6.public_min_projects'),
    nonpersonMinN: await optionalIntParam(ctx, 'ledger.nonperson_min_n'),
    projectMinN: await optionalIntParam(ctx, 'ledger.project_min_n'),
    dominanceMaxShareBps: await optionalIntParam(ctx, 'ledger.dominance_max_share_bps'),
  };
}

export interface LedgerDecision {
  readonly action: `LEDGER/${'definition' | 'method' | 'publish_metric' | 'retire' | 'freeze' | 'publish' | 'restate'}`;
  readonly reasonCode: `LEDGER/${string}`;
  readonly reasoning: string;
  readonly subject: { type: string; id: string };
  readonly secondApproverUserId?: string | null;
  readonly authorisedByDrId?: string | null;
  readonly facts?: Record<string, unknown>;
  readonly commitments?: readonly CommitmentId[];
}

/** Decision Records 20 writes (00 §12.1, 20 §5.1): no subject practitioner; the subject is the metric or quarter. */
export function decide(ctx: Pick<CommandContext, 'recordDecision'>, d: LedgerDecision): Promise<Result<RecordedDecision>> {
  const input: RecordDecisionInput = {
    action: d.action,
    reasonCode: d.reasonCode,
    reasoning: d.reasoning,
    evidence: [],
    subject: d.subject,
    commitments: [...(d.commitments ?? ['C6'])],
    ...(d.secondApproverUserId ? { secondApproverUserId: d.secondApproverUserId } : {}),
    ...(d.authorisedByDrId ? { authorisedByDrId: d.authorisedByDrId } : {}),
    ...(d.facts ? { facts: d.facts } : {}),
  };
  return ctx.recordDecision(input);
}

/** Converts an infra error thrown by a guard trigger (`LEDGER.X: …`) into a result. */
export function triggerError(error: unknown): Result<never> | null {
  const m = /^(LEDGER\.[A-Z_]+):/.exec((error as { message?: string })?.message ?? '');
  if (!m) return null;
  return fail({ code: m[1] as `LEDGER.${string}`, category: 'precondition' });
}
