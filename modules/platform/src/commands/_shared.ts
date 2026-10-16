/**
 * Shared pieces of Platform's own commands: authorisation predicates for 26 §6.1's role columns, the error
 * helper, and the idempotency-key wrapper every staff command takes (26 §4.9).
 */
import { fail, ok, type ActorContext, type CommandContext, type DbTransaction, type ErrorCode, type Result, type StaffRole } from '@pantheons/kernel';
import { z } from 'zod';
import { PLATFORM_ERRORS, type PlatformError } from '../domain/errors';
import { sql } from '../infra/db';

export type PlatformErrorName = keyof typeof PLATFORM_ERRORS;

export function pfail(name: PlatformErrorName, details?: Record<string, unknown>): Result<never> {
  const e: PlatformError = PLATFORM_ERRORS[name];
  return fail({ code: e.code, category: e.category, ...(details !== undefined ? { details } : {}) });
}

export const errorsOf = (...names: PlatformErrorName[]): ErrorCode[] => names.map((n) => PLATFORM_ERRORS[n].code as ErrorCode);

export const idempotencyKey = z.uuid().optional();
export const reasonText = z.string().min(3).max(500);

export function isStaffWith(actor: ActorContext, roles: readonly StaffRole[]): boolean {
  return actor.kind === 'staff' && actor.userId !== null && (actor.staffRoles ?? []).some((r) => (roles as readonly string[]).includes(r));
}

export function isAnyStaff(actor: ActorContext): boolean {
  return actor.kind === 'staff' && actor.userId !== null;
}

export function isSystemFor(actor: ActorContext, jobs: readonly string[]): boolean {
  return actor.kind === 'system' && (jobs.length === 0 || (actor.job !== undefined && jobs.includes(actor.job)));
}

/** Any `platform.*` job or consumer. */
export function isPlatformSystem(actor: ActorContext): boolean {
  return actor.kind === 'system' && (actor.job ?? '').startsWith('platform.');
}

export function userIdOf(actor: ActorContext): string | null {
  return actor.userId;
}

/**
 * 26 §6.1: the roles holding each configure permission. Platform has no permission table of its own in code —
 * the database's `app.staff_can` is authoritative for reads; these lists are the actor-level gate commands apply
 * before any SQL runs (37 §2 "actor-level check; row-level is RLS").
 */
export const ROLES = {
  /** `config:configure`, `flags:configure`, `jobs:configure` (26 §6.1 `fnd` plus the owning module's lead). */
  configure: ['data_owner', 'security_admin'] as readonly StaffRole[],
  /** `incidents:write`, `security:configure` (26 §6.1 `sec`). */
  securityAdmin: ['security_admin'] as readonly StaffRole[],
  /** `retention:configure` needs both a legal approver and a data owner (26 §3.5). */
  legalApprover: ['legal_approver'] as readonly StaffRole[],
  dataOwner: ['data_owner'] as readonly StaffRole[],
  /** `jobs:write`, `outbox:write`. */
  platformOps: ['security_admin', 'data_owner'] as readonly StaffRole[],
  /** `support:read` for the `ERR-` lookup. */
  support: ['support_agent', 'security_admin'] as readonly StaffRole[],
} as const;

async function sha256Of(tx: DbTransaction, text: string): Promise<string> {
  const rows = await sql(tx)<{ h: string }[]>`select encode(sha256(convert_to(${text}, 'UTF8')), 'hex') as h`;
  return rows[0]?.h as string;
}

/**
 * The scope an idempotency key is claimed under (26 §2.2 `idempotency_keys`).
 *
 * `ck_idempotency_keys__scope` admits exactly `user:<uuid>`, `api_key:<uuid>` and the literal `system`. This
 * used to pass `ctx.actor.userId ?? ctx.actor.job ?? 'anonymous'`, so all three branches were wrong: a signed-in
 * actor wrote a bare uuid, a job wrote a job NAME, and an anonymous caller wrote `anonymous`. Each failed the
 * check constraint, which aborted the transaction and surfaced as an opaque `25P02` with the cause only in the
 * Postgres log — so EVERY platform command taking an `idempotencyKey` failed for a signed-in actor. The same
 * line exists in `modules/ops/src/commands/support.ts`; `platform.normalise_idempotency_scope` (migration
 * 20261010400500) is the upstream fix that stops any caller getting it wrong again.
 *
 * An anonymous actor has no scope to claim under, so it fails closed with a named error rather than writing a
 * row under a scope somebody else could collide with.
 */
export function idempotencyScope(actor: ActorContext): Result<string> {
  if (actor.kind === 'api_key' && actor.apiKeyId !== undefined) return ok(`api_key:${actor.apiKeyId}`);
  if (actor.userId !== null) return ok(`user:${actor.userId}`);
  if (actor.kind === 'system') return ok('system');
  return pfail('idempotencyScopeInvalid', { actorKind: actor.kind });
}

/**
 * Runs a write group once per idempotency key (26 §4.9, §3.3) — now by letting the kernel do it.
 *
 * `executeCommand` claims the command's declared `idempotencyKey` before the handler and completes it after
 * (ADR-0049), which is what 26 §4.9 item 3 actually asks for: "first in the command transaction ... and
 * `CompleteIdempotencyKey` last". This helper used to claim the same (scope, command, key) itself, so leaving it
 * in place would claim twice in one transaction: the second claim finds the first still `in_progress` and raises
 * `CONFLICT: idempotency key still processing`, failing every command that uses it.
 *
 * It stays as the wrapper its ~25 call sites expect, and still means exactly what its name says — the group runs
 * once per key — but the guarantee now comes from the door. The kernel's version is also strictly wider: it
 * covers the whole command rather than one write group, and the response it stores is the command's validated
 * output, so a replay returns what the first caller was handed (26 §3.3).
 */
export async function onceForKey<T>(
  _ctx: CommandContext,
  _writer: DbTransaction,
  _key: string | undefined,
  _input: unknown,
  fn: () => Promise<Result<T>>,
): Promise<Result<T>> {
  return fn();
}

export { sha256Of };
