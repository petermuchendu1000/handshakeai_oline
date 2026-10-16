/**
 * Shared pieces of ops commands: authorisation predicates (25 §6.1), the error helper, idempotency keys (25 §5.1
 * "All staff commands take an idempotencyKey … stored in platform.idempotency_keys for 24 h", honoured by the
 * kernel since ADR-0042), the commitment and
 * operational parameter reads, and the role label recorded on DRs (D-40: role, never a name).
 */
import { fail, ok, type ActorContext, type CommandContext, type ErrorCode, type Result, type StaffRole } from '@pantheons/kernel';
import { z } from 'zod';
import { OPS_ERRORS, type OpsErrorName } from '../domain/errors';
import { commitmentParameter, numberConfig } from '../infra/db';

export function ofail(name: OpsErrorName, details?: Record<string, unknown>): Result<never> {
  const e = OPS_ERRORS[name];
  return fail({ code: e.code, category: e.category, ...(details !== undefined ? { details } : {}) });
}

export const errorsOf = (...names: OpsErrorName[]): ErrorCode[] => names.map((n) => OPS_ERRORS[n].code);

export const idempotencyKey = z.uuid().optional();

export function isStaffWith(actor: ActorContext, roles: readonly StaffRole[]): boolean {
  return actor.kind === 'staff' && actor.userId !== null && (actor.staffRoles ?? []).some((r) => (roles as readonly string[]).includes(r));
}

export function isAnyStaff(actor: ActorContext): boolean {
  return actor.kind === 'staff' && actor.userId !== null;
}

export function isPractitioner(actor: ActorContext): boolean {
  return actor.kind === 'practitioner' && actor.userId !== null && actor.practitionerId !== undefined;
}

export function isSystemFor(actor: ActorContext, jobs: readonly string[]): boolean {
  return actor.kind === 'system' && (jobs.length === 0 || (actor.job !== undefined && jobs.includes(actor.job)));
}

/** Any ops system actor (`ops.*` jobs and consumers). */
export function isOpsSystem(actor: ActorContext): boolean {
  return actor.kind === 'system' && (actor.job ?? '').startsWith('ops.');
}

export function hasRole(actor: ActorContext, role: StaffRole): boolean {
  return actor.kind === 'staff' && (actor.staffRoles ?? []).includes(role);
}

export function userIdOf(actor: ActorContext): string {
  return actor.userId ?? '00000000-0000-0000-0000-000000000000';
}

export const LEAD_ROLES: readonly StaffRole[] = ['ts_lead', 'appeals_lead', 'welfare_lead', 'qa_lead', 'delivery_lead', 'data_owner', 'legal_approver', 'finance_approver'];

/**
 * Runs a write group once per idempotency key — now by letting the kernel do it.
 *
 * `executeCommand` claims the command's declared `idempotencyKey` before the handler and completes it after
 * (ADR-0042), which is what 26 §4.9 item 3 asks for: "first in the command transaction ... and
 * `CompleteIdempotencyKey` last". This helper used to claim the same (scope, command, key) itself, so leaving it
 * in place would claim twice in one transaction: the second claim finds the first still `in_progress` and raises
 * `CONFLICT: idempotency key still processing`, failing every ops command that uses it.
 *
 * It stays as the wrapper its call sites expect and still means what its name says, but the guarantee now comes
 * from the door, with one scope rule in one place — which is the point. The scope bug this helper carried (a bare
 * `ctx.actor.userId` where `ck_idempotency_keys__scope` wants `user:<uuid>`, which aborted the transaction and
 * surfaced as an opaque `OPS.INTERNAL {"sqlstate":"25P02"}`) existed in two copies, here and in 26, because the
 * rule was written twice.
 */
export async function onceForKey<T>(_ctx: CommandContext, _writer: CommandContext['tx'], _key: string | undefined, _input: unknown, fn: () => Promise<Result<T>>): Promise<Result<T>> {
  return fn();
}

/** A commitment parameter now; fails closed with OPS.PARAMETER_NOT_SET (AP11). */
export async function requireCommitmentParameter<T>(ctx: CommandContext, key: string): Promise<Result<{ id: string; value: T; versionNo: number }>> {
  const p = await commitmentParameter<T>(ctx.tx, key, ctx.now);
  return p === null ? ofail('parameterNotSet', { key }) : ok(p);
}

/** An operational parameter number; fails closed with PLATFORM.PARAMETER_MISSING. */
export async function requireConfigNumber(ctx: CommandContext, key: string): Promise<Result<number>> {
  const v = await numberConfig(ctx.tx, key, ctx.now);
  return v === null ? fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } }) : ok(v);
}

/** Business days after a date (UTC calendar, Mon–Fri) for dates the kernel needs as inputs. [decided in build] */
export function addBusinessDays(fromIso: string, days: number): string {
  const d = new Date(fromIso);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) left -= 1;
  }
  return d.toISOString().slice(0, 10);
}

export function addDaysIso(fromIso: string, days: number): string {
  return new Date(new Date(fromIso).getTime() + days * 86_400_000).toISOString();
}

const AUDIT_DIRECT = new Set(['create', 'delete', 'config_change', 'reveal_pii', 'view', 'export', 'publish', 'edit']);

/**
 * `ctx.recordAudit` with the module's verbs: `create`, `delete`, `config_change`, `reveal_pii`, `publish` and `edit`
 * are audit actions; any other verb (activate, retire, merge, assign …) is recorded as `edit` with `change = verb`.
 * Arrays and objects in details are stored as JSON text (audit details are scalar, 26 §2.2).
 */
export async function audit(ctx: CommandContext, verb: string, objectType: string, objectId: string, details: Record<string, unknown> = {}, extra: { purposeCode?: string } = {}): Promise<void> {
  const flat: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(details)) flat[k] = v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : (v as string | number | boolean);
  if (!AUDIT_DIRECT.has(verb)) flat['change'] = verb;
  await ctx.recordAudit({ action: (AUDIT_DIRECT.has(verb) ? verb : 'edit') as never, objectType, objectId, details: flat, ...(extra.purposeCode ? { purposeCode: extra.purposeCode as never } : {}) });
}
