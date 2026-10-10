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
 * Runs a write group once per idempotency key (26 §4.9, §3.3). A replay returns the stored response; the same key
 * with a different request is refused with `PLATFORM.IDEMPOTENCY_KEY_REUSED`. Call inside `asWriter`.
 */
export async function onceForKey<T>(
  ctx: CommandContext,
  writer: DbTransaction,
  key: string | undefined,
  input: unknown,
  fn: () => Promise<Result<T>>,
): Promise<Result<T>> {
  if (key === undefined) return fn();
  const scope = ctx.actor.userId ?? ctx.actor.job ?? 'anonymous';
  const requestSha = await sha256Of(writer, JSON.stringify(input));
  const claimed = await sql(writer)<{ outcome: string; response: unknown }[]>`
    select outcome, response from platform.claim_idempotency_key(${scope}, ${ctx.command}, ${key}, ${requestSha})`;
  if (claimed[0]?.outcome === 'replay') return ok(claimed[0].response as T);
  const result = await fn();
  if (!result.ok) return result;
  const s = sql(writer);
  await s`select platform.complete_idempotency_key(${scope}, ${ctx.command}, ${key}, ${s.json(result.value as never)}, 200)`;
  return result;
}

export { sha256Of };
