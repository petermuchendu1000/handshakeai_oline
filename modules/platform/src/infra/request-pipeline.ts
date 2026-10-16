/**
 * Request pipeline kernel commands (26 §4.9): CheckRateLimit, ClaimIdempotencyKey / CompleteIdempotencyKey and
 * RecordErrorReference. Each runs in the caller's transaction (error references: in their own short one).
 */
import { sqlOf } from '@pantheons/db';
import { fail, IdempotencyRefused, instantFromEpochMs, ok, type ActorContext, type DbTransaction, type IdempotencyStore, type Instant, type Result } from '@pantheons/kernel';
import { idempotencyScope, sha256Of } from '../commands/_shared';

export interface RateLimitDecision {
  readonly allowed: boolean;
  /** Absolute retry time when blocked (00 §11: shown as a time, never a countdown). */
  readonly retryAt: Instant | null;
  readonly hitCount: number;
}

/** `subjectKey` is `<kind>:<id or keyed hash>`; never a raw IP or email (rate_limit_counters check). */
export async function checkRateLimit(tx: DbTransaction, input: { policyKey: string; subjectKey: string; limit: number; windowSeconds: number }): Promise<RateLimitDecision> {
  const rows = await sqlOf(tx)<{ allowed: boolean; retry_at: Date | null; hit_count: number }[]>`
    select allowed, retry_at, hit_count from platform.check_rate_limit(${input.policyKey}, ${input.subjectKey}, ${input.limit}, ${input.windowSeconds})`;
  const row = rows[0];
  if (!row) throw new Error('platform.check_rate_limit returned no row');
  return { allowed: row.allowed, retryAt: row.retry_at ? instantFromEpochMs(row.retry_at.getTime()) : null, hitCount: row.hit_count };
}

export type IdempotencyClaim = { readonly outcome: 'claimed' } | { readonly outcome: 'replay'; readonly response: unknown };

/**
 * Claim an idempotency key for one actor (26 §4.9).
 *
 * Takes the ACTOR rather than a scope string on purpose. `ck_idempotency_keys__scope` admits only
 * `user:<uuid>`, `api_key:<uuid>` and `system`, and a caller that builds that string by hand gets it wrong —
 * which is exactly what happened in two modules at once, where a bare uuid failed the constraint, aborted the
 * transaction and surfaced as an opaque `25P02`. This is the HTTP request path, so it is where a non-command
 * caller would next build the value; taking the actor makes the whole class unrepresentable here.
 */
export async function claimIdempotencyKey(
  tx: DbTransaction,
  input: { actor: ActorContext; command: string; key: string; requestSha256: string },
): Promise<Result<IdempotencyClaim>> {
  const scoped = idempotencyScope(input.actor);
  if (!scoped.ok) return scoped;
  const scope = scoped.value;
  try {
    const rows = await sqlOf(tx)<{ outcome: 'claimed' | 'replay'; response: unknown }[]>`
      select outcome, response from platform.claim_idempotency_key(${scope}, ${input.command}, ${input.key}, ${input.requestSha256})`;
    const row = rows[0];
    if (!row) throw new Error('platform.claim_idempotency_key returned no row');
    return ok(row.outcome === 'replay' ? { outcome: 'replay', response: row.response } : { outcome: 'claimed' });
  } catch (error) {
    // The kernel raises with the AppError code first (00 §11); the transaction is aborted either way.
    const message = error instanceof Error ? error.message : '';
    if (message.startsWith('PLATFORM.IDEMPOTENCY_KEY_REUSED')) return fail({ code: 'PLATFORM.IDEMPOTENCY_KEY_REUSED', category: 'validation' });
    if (message.startsWith('CONFLICT')) return fail({ code: 'PLATFORM.CONFLICT', category: 'conflict' });
    throw error;
  }
}

/** The completion half, scoped from the same actor so a claim and its completion cannot land on different scopes. */
export async function completeIdempotencyKey(tx: DbTransaction, input: { actor: ActorContext; command: string; key: string; response: unknown; status?: number }): Promise<Result<void>> {
  const scoped = idempotencyScope(input.actor);
  if (!scoped.ok) return scoped;
  const sql = sqlOf(tx);
  await sql`select platform.complete_idempotency_key(${scoped.value}, ${input.command}, ${input.key}, ${sql.json(input.response as never)}, ${input.status ?? null})`;
  return ok(undefined);
}

/**
 * The kernel's `IdempotencyStore` port (26 §4.9 item 3), wired by the composition root so `executeCommand` claims
 * a declared `idempotencyKey` before the handler and completes it after.
 *
 * It exists because the kernel may not reach a database (`kernel-has-no-io`: it depends on zod only), and because
 * eleven commands declared the key and never referenced it again — the key was validated and discarded, so a
 * double-submitted form wrote a second row (ADR-0049). The request is hashed HERE rather than in the kernel for
 * the same reason, with the same SQL expression `onceForKey` uses, so a key claimed by either route carries the
 * same `request_sha256` and PLT-24 holds across both.
 */
export function pgIdempotencyStore(): IdempotencyStore {
  /**
   * A refusal from the kernel function has already aborted the transaction, so it must leave as a throw to
   * survive `asWriter`'s role restore — `IdempotencyRefused` carries the reason. `claimIdempotencyKey` keeps
   * returning a `Result` for its other caller, the lab API route, which is outside a writer block.
   */
  const refusals = new Set(['PLATFORM.IDEMPOTENCY_KEY_REUSED', 'PLATFORM.CONFLICT', 'PLATFORM.IDEMPOTENCY_SCOPE_INVALID']);
  return {
    async claim(tx, input) {
      const requestSha256 = await sha256Of(tx, JSON.stringify(input.request));
      const claimed = await claimIdempotencyKey(tx, { actor: input.actor, command: input.command, key: input.key, requestSha256 });
      if (!claimed.ok && refusals.has(claimed.error.code)) throw new IdempotencyRefused(claimed.error);
      return claimed;
    },
    async complete(tx, input) {
      const done = await completeIdempotencyKey(tx, { actor: input.actor, command: input.command, key: input.key, response: input.response ?? null, status: 200 });
      if (!done.ok && refusals.has(done.error.code)) throw new IdempotencyRefused(done.error);
      return done;
    },
  };
}

/** RecordErrorReference (26 §4.9 item 4): call in its own transaction, never the failed one. */
export async function recordErrorReference(tx: DbTransaction, input: { correlationId: string; errorCode: string; httpStatus: number; pageId?: string; component?: string }): Promise<string> {
  const rows = await sqlOf(tx)<{ code: string }[]>`
    select platform.record_error_reference(${input.correlationId}, ${input.errorCode}, ${input.httpStatus}, ${input.pageId ?? null}, ${input.component ?? null}) as code`;
  const code = rows[0]?.code;
  if (!code) throw new Error('platform.record_error_reference returned no code');
  return code;
}
