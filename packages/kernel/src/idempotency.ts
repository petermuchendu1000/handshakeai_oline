/**
 * Idempotency keys (00 §8.5, 26 §3.3, §4.9 item 3).
 *
 * 26 §4.9 item 3 says a command that clients retry "call[s] `ClaimIdempotencyKey(scope, command, key,
 * request_sha256)` FIRST in the command transaction and `CompleteIdempotencyKey` LAST". Nothing in the kernel did
 * that, so every command had to remember to do it in its own handler — and eleven of them declared
 * `idempotencyKey` in their input schema and never referenced it again. The key was validated by zod and thrown
 * away: an input that looks like it provides retry safety and does nothing. `executeCommand` now claims and
 * completes the key itself, so the guarantee comes from the door rather than from each handler remembering
 * (ADR-0049).
 *
 * The kernel may not touch a database (`kernel-has-no-io` in `tooling/arch/dependency-cruiser.cjs`: it depends on
 * zod only), so the claim is a PORT the composition root wires to 26's `security definer` functions — the same
 * shape as `DecisionRecorder` and `AuditRecorder`. Idempotency keys are an allowed platform kernel write inside
 * the caller's transaction (00 §2, 03 §2.6 rule 3), and `ClaimIdempotencyKey` / `CompleteIdempotencyKey` are
 * already declared kernel commands in `kernel-commands.ts`.
 */
import { z } from 'zod';
import type { ActorContext } from './actor';
import type { AppError, Result } from './result';
import type { DbTransaction } from './transaction';

/**
 * The canonical declared format for a client-supplied idempotency key.
 *
 * The authority is 26 §2.2 `platform.idempotency_keys`, which defines the column as
 * `key text check (char_length(key) between 8 and 255)` — text, not uuid. This schema mirrors that check exactly,
 * so a key that zod accepts is a key the table accepts and a key the table accepts is a key zod accepts.
 *
 * It is deliberately NOT `z.uuid()`. `00` §10's command snippet shows `z.string().uuid()` but is labelled
 * "illustrative", and `13` §5.1 says "UUID" for module 13's own commands; neither overrides the owning module's
 * table definition. UUID-only would also break the lab public API, whose `Idempotency-Key` request header (00 §10,
 * 26 §2.2) is a client-chosen opaque string, and it already bit a real caller: `tooling/seed/src/profiles/slice.ts`
 * carries a comment that a readable `seed-…` label is refused by `work.ReserveNextBrief` with
 * `WORK.INPUT_INVALID {idempotencyKey, invalid_format}`.
 */
export const IDEMPOTENCY_KEY_MIN_LENGTH = 8;
export const IDEMPOTENCY_KEY_MAX_LENGTH = 255;

/** `z.string().min(8).max(255)` (26 §2.2). Use this rather than spelling the bounds out again. */
export function idempotencyKeySchema(): z.ZodString {
  return z.string().min(IDEMPOTENCY_KEY_MIN_LENGTH).max(IDEMPOTENCY_KEY_MAX_LENGTH);
}

/** What `ClaimIdempotencyKey` answers (26 §3.3). A replay carries the `Result` stored by the first call. */
export type IdempotencyClaim = { readonly outcome: 'claimed' } | { readonly outcome: 'replay'; readonly response: unknown };

/**
 * A refused claim, carried as an exception rather than an error `Result` — on purpose.
 *
 * 26's `claim_idempotency_key` reports both refusals by `raise exception`: a key reused with a different request
 * is `PLATFORM.IDEMPOTENCY_KEY_REUSED` (22023) and a key still `in_progress` is `CONFLICT` (40001). A raised
 * exception ABORTS the transaction, and catching it in TypeScript does not un-abort it. The claim runs inside
 * `asWriter`, whose `#restoringRole` (`packages/db/src/with-actor.ts`) puts the base role back with
 * `set local role` when the body SUCCEEDS and throws if that fails — so a body that swallowed the refusal and
 * returned a tidy `Result` looked successful, the restore then hit `25P02 in_failed_sql_transaction`, and
 * postgres.js replayed its cached error over ours. The refusal reached the caller as an unhandled
 * `PostgresError` instead of a 422.
 *
 * `#restoringRole`'s error path, by contrast, exists precisely to preserve the body's cause: it swallows the
 * failed restore and rethrows what the body threw. So a refusal that travels as a throw arrives intact, and
 * `executeCommand` turns it back into the named error `Result` the caller should see (26 §2582, PLT-24).
 */
export class IdempotencyRefused extends Error {
  readonly appError: AppError;

  constructor(appError: AppError) {
    super(appError.code);
    this.name = 'IdempotencyRefused';
    this.appError = appError;
  }
}

/**
 * 26's claim/complete pair, wired by the composition root.
 *
 * Both run inside the command's transaction, so a rollback removes the claim (26 §3.3: "Row inside the command's
 * transaction, so a rollback removes it"). `EXECUTE` on `platform.claim_idempotency_key` and
 * `platform.complete_idempotency_key` is granted to the `writer_<schema>` roles only
 * (`20261008100400_platform_kernel_functions.sql`), never to `authenticated` — so `executeCommand` calls both
 * inside `asWriter`, which is also why 26's own helper documents "Call inside `asWriter`".
 *
 * `request` is the parsed command input; the implementation hashes it canonically into `request_sha256`, so the
 * kernel needs no hashing of its own.
 *
 * Both methods report a REFUSAL by throwing `IdempotencyRefused` (see above for why it cannot be an error
 * `Result`): the same key with a different request, or a key still in progress. An error `Result` is for the
 * cases that leave the transaction alive, such as an actor that can hold no scope.
 */
export interface IdempotencyStore {
  claim(tx: DbTransaction, input: { readonly actor: ActorContext; readonly command: string; readonly key: string; readonly request: unknown }): Promise<Result<IdempotencyClaim>>;
  complete(tx: DbTransaction, input: { readonly actor: ActorContext; readonly command: string; readonly key: string; readonly response: unknown }): Promise<Result<void>>;
}

/**
 * How a command's `idempotencyKey` is honoured.
 *
 * `kernel` (the default) is `executeCommand` claiming and completing the key around the whole handler.
 *
 * `handler` says the command carries its own, STRONGER guard and the kernel must keep out of the way. Only a
 * module-local NATURAL key qualifies: a unique index or a derived primary key that makes the duplicate
 * unrepresentable rather than merely detected. It is not an excuse for a key nothing reads — the tripwire test
 * `packages/kernel/test/idempotency-declared.test.ts` holds the closed list, so opting out is a visible, reviewed
 * act and a new command cannot quietly rejoin the eleven.
 */
export type IdempotencyDisposition = 'kernel' | 'handler';

/**
 * Whether a command's declared input schema carries an `idempotencyKey` property.
 *
 * Used by the tripwire test, not on the hot path: `executeCommand` keys off the PARSED input instead, so a key
 * declared in a shape this walk cannot see is still claimed. Zod 4 wraps `.refine()` in a pipe and `.optional()`
 * in a wrapper, so unwrap before reading `.shape` (`work.ImportItems` is the `.refine()` case).
 */
export function declaresIdempotencyKey(schema: z.ZodType): boolean {
  const seen = new Set<unknown>();
  const walk = (node: unknown, depth: number): boolean => {
    if (node === null || typeof node !== 'object' || depth > 8 || seen.has(node)) return false;
    seen.add(node);
    const def = (node as { _zod?: { def?: Record<string, unknown> } })._zod?.def;
    if (def === undefined) return false;
    const shape = def['shape'];
    if (shape !== undefined && typeof shape === 'object' && shape !== null) {
      if (Object.prototype.hasOwnProperty.call(shape, 'idempotencyKey')) return true;
    }
    // Pipes (`.refine`, `.transform`), wrappers (`.optional`, `.default`, `.catch`) and unions.
    for (const key of ['in', 'out', 'innerType', 'left', 'right', 'schema'] as const) {
      if (walk(def[key], depth + 1)) return true;
    }
    const options = def['options'];
    if (Array.isArray(options) && options.some((o) => walk(o, depth + 1))) return true;
    return false;
  };
  return walk(schema, 0);
}

/** The key on a parsed command input, when the caller supplied one. */
export function idempotencyKeyOf(input: unknown): string | null {
  if (input === null || typeof input !== 'object') return null;
  const value = (input as Record<string, unknown>)['idempotencyKey'];
  return typeof value === 'string' && value.length > 0 ? value : null;
}
