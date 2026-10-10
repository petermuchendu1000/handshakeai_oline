/**
 * Shared pieces of ops commands: authorisation predicates (25 §6.1), the error helper, idempotency keys (25 §5.1
 * "All staff commands take an idempotencyKey … stored in platform.idempotency_keys for 24 h"), the commitment and
 * operational parameter reads, and the role label recorded on DRs (D-40: role, never a name).
 */
import { fail, idempotencyScopeFor, ok, type ActorContext, type CommandContext, type ErrorCode, type Result, type StaffRole } from '@pantheons/kernel';
import { z } from 'zod';
import { OPS_ERRORS, type OpsErrorName } from '../domain/errors';
import { commitmentParameter, numberConfig, sha256Of, sql } from '../infra/db';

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
 * Runs a write group once per idempotency key (platform.claim_idempotency_key / complete_idempotency_key). A
 * replay returns the stored response; a key reused with a different input is refused. Call inside asWriter.
 *
 * The scope is `idempotencyScopeFor`, not the bare `ctx.actor.userId`: `ck_idempotency_keys__scope` accepts only
 * `user:<uuid>`, `api_key:<uuid>` or `system`, so a bare uuid aborted the transaction and every ops command taking
 * an `idempotencyKey` failed for a signed-in staff actor with an opaque `OPS.INTERNAL {"sqlstate":"25P02"}`.
 * `null` means the actor can hold no scope at all, which only an anonymous caller can be; no ops command that
 * takes an `idempotencyKey` authorises one, so it is a wiring mistake and throws rather than silently running the
 * group without its replay guard.
 */
export async function onceForKey<T>(ctx: CommandContext, writer: CommandContext['tx'], key: string | undefined, input: unknown, fn: () => Promise<Result<T>>): Promise<Result<T>> {
  if (key === undefined) return fn();
  const scope = idempotencyScopeFor(ctx.actor);
  if (scope === null) throw new Error(`${ctx.command}: an idempotency key needs an actor that can hold a scope; ${ctx.actor.kind} cannot`);
  const requestSha = await sha256Of(writer, JSON.stringify(input));
  const claimed = await sql(writer)<{ outcome: string; response: unknown }[]>`select outcome, response from platform.claim_idempotency_key(${scope}, ${ctx.command}, ${key}, ${requestSha})`;
  if (claimed[0]?.outcome === 'replay') return ok(claimed[0].response as T);
  const result = await fn();
  if (result.ok) await sql(writer)`select platform.complete_idempotency_key(${scope}, ${ctx.command}, ${key}, ${sql(writer).json((result.value ?? null) as never)}, 200)`;
  return result;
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
