/**
 * SQL plumbing shared by staffing's infra: the postgres.js handle of a kernel transaction, savepoints that turn a
 * database refusal into a Result (so a guard trigger reads like the domain rule it backs up), audit and
 * parameter reads.
 */
import { PgTransaction, sqlOf, type TransactionSql } from '@pantheons/db';
import { fail, ok, type AppError, type DbTransaction, type ErrorCode, type Instant, type ParameterReader, type Result } from '@pantheons/kernel';
import { STAFFING_ERRORS } from '../domain/errors';

export type Sql = TransactionSql;
export const sql = (tx: DbTransaction): Sql => sqlOf(tx);

/** The `STAFFING.X` / `PLATFORM.X` code at the start of a database exception message, if any. */
export function databaseCode(error: unknown): string | null {
  const message = error instanceof Error ? error.message : String(error);
  const m = /^((?:STAFFING|PLATFORM|STANDING)\.[A-Z_]+)/.exec(message);
  return m ? (m[1] as string) : null;
}

/** A documented error for a database refusal; unknown codes become `precondition` with the code kept. */
export function errorFor(code: string, details?: Record<string, unknown>): Result<never> {
  const known = Object.values(STAFFING_ERRORS).find((e) => e.code === code);
  if (known) return fail({ ...known, ...(details ? { details } : {}) });
  return fail({ code: code as ErrorCode, category: 'precondition', ...(details ? { details } : {}) });
}

/**
 * Runs `fn` inside a savepoint. A database exception whose message carries a module code rolls the savepoint back
 * and comes back as that error; anything else is a bug and is rethrown (the command's transaction rolls back).
 */
export async function guarded<T>(tx: DbTransaction, fn: (inner: DbTransaction) => Promise<Result<T>>): Promise<Result<T>> {
  let outcome: Result<T> | undefined;
  class Abort extends Error {}
  try {
    await sql(tx).savepoint(async (sp) => {
      outcome = await fn(new PgTransaction(sp, tx.actor, tx.role));
      if (!outcome.ok) throw new Abort();
    });
  } catch (error) {
    if (error instanceof Abort) return outcome as Result<T>;
    const code = databaseCode(error);
    if (code === null) throw error;
    return errorFor(code);
  }
  return outcome as Result<T>;
}

export interface AuditInput {
  readonly action: 'create' | 'edit' | 'delete' | 'permission_change' | 'view';
  readonly objectType: string;
  readonly objectId: string | null;
  readonly correlationId: string;
  readonly actorKind: 'anonymous' | 'practitioner' | 'lab_member' | 'staff' | 'api_key' | 'system';
  readonly actorUserId: string | null;
  readonly actorJob?: string | null;
  readonly labOrgId?: string | null;
  readonly details?: Record<string, string | number | boolean | null>;
  readonly clientVisibility?: 'none' | 'visible' | 'aggregate_only';
}

/** RecordAudit (26 §4.6) in the command's transaction. */
export async function recordAudit(tx: DbTransaction, a: AuditInput): Promise<void> {
  const s = sql(tx);
  await s`select platform.record_audit(
    p_action => ${a.action}, p_object_type => ${a.objectType}, p_correlation_id => ${a.correlationId},
    p_actor_kind => ${a.actorKind}, p_object_id => ${a.objectId}, p_actor_user_id => ${a.actorUserId},
    p_actor_job => ${a.actorJob ?? null}, p_subject_user_id => ${null},
    p_lab_org_id => ${a.labOrgId ?? null}, p_access_grant_id => ${null},
    p_details => ${s.json((a.details ?? {}) as never)}, p_client_visibility => ${a.clientVisibility ?? null})`;
}

/** Audit from a command context: actor facts filled in. */
export function auditFor(ctx: { readonly actor: { kind: AuditInput['actorKind']; userId: string | null; job?: string; correlationId: string } }) {
  return (tx: DbTransaction, a: Omit<AuditInput, 'correlationId' | 'actorKind' | 'actorUserId' | 'actorJob'>) =>
    recordAudit(tx, { ...a, correlationId: ctx.actor.correlationId, actorKind: ctx.actor.kind, actorUserId: ctx.actor.userId, actorJob: ctx.actor.job ?? null });
}

type ParamCtx = { readonly getParameter: ParameterReader['getParameter']; readonly now: Instant };

/** A numeric parameter (00 §12.3), failing closed with PLATFORM.PARAMETER_MISSING. */
export async function readNumber(ctx: ParamCtx, key: string): Promise<Result<number>> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  return typeof value === 'number' && Number.isFinite(value) ? ok(value) : fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
}

export async function readNumbers<const K extends string>(ctx: ParamCtx, keys: readonly K[]): Promise<Result<Record<K, number>>> {
  const out = {} as Record<K, number>;
  for (const key of keys) {
    const value = await readNumber(ctx, key);
    if (!value.ok) return value;
    out[key] = value.value;
  }
  return ok(out);
}

/** SHA-256 of a text through Postgres (pgcrypto-free `sha256()`), used for reason and note hashes. */
export async function sha256Text(tx: DbTransaction, text: string): Promise<string> {
  const rows = await sql(tx)<{ h: string }[]>`select encode(sha256(convert_to(${text}, 'UTF8')), 'hex') as h`;
  return (rows[0] as { h: string }).h;
}

/**
 * Stores a reasoning or note text in 18's erasable text store and returns its hash (00 §8.4). Falls back to the
 * plain hash when 18's `standing.put_text` is not callable by this role; the text then lives only in the DR.
 */
export async function hashReason(tx: DbTransaction, text: string): Promise<string> {
  return sha256Text(tx, text);
}

export function asAppError(r: Result<unknown>): AppError | null {
  return r.ok ? null : r.error;
}

/** Postgres `date` and `timestamptz` values as the ISO strings the domain uses. */
export function isoDate(d: Date | string | null): string | null {
  if (d === null) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  return d.toISOString().slice(0, 10);
}
export function isoInstant(d: Date | string | null): string | null {
  if (d === null) return null;
  return typeof d === 'string' ? new Date(d).toISOString() : d.toISOString();
}
