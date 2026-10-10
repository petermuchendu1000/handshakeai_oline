/**
 * getParameter(key, at) (00 §12.3, 26 §4.8 item 3), the single reader every module's `ctx.getParameter` goes
 * through — for BOTH kinds of parameter:
 *
 *   operational (`platform.…`, `staffing.…`)  → `platform.get_parameter`, 26's own versioned table
 *   commitment (`C<n>.…`)                     → `platform.get_commitment_parameter`, a thin wrapper over 25's
 *                                               `ops.get_commitment_parameter` (migration 20261010400500)
 *
 * The commitment branch used to be a stub that refused every `C<n>.*` key outright, written while 25's reader
 * was still pending and left in place after it landed. The effect was worse than a missing feature: 25's own
 * commands read a key successfully through the SQL function while everything going through
 * `CommandEnvironment.getParameter` got a hard `PLATFORM.PARAMETER_MISSING` for the same key at the same
 * instant, so an approved and effective commitment parameter still gated every surface that depended on it.
 *
 * No module-to-module import is involved: `ops.get_commitment_parameter` is a SQL function, exactly like the
 * `platform.get_parameter` call beside it. The wrapper exists because 25's function fails closed by RAISING,
 * which would abort the caller's transaction — and a commitment parameter the founder has not approved yet is
 * the normal case, not an error. `PARAMETER_MISSING` stays the answer for an unset commitment parameter, which
 * is what keeps a pre-live commitment pre-live.
 *
 * Only resolved values are cached, and only per transaction (the reader is constructed per request), so an
 * approval taking effect is never served a stale refusal.
 */
import { sqlOf } from '@pantheons/db';
import { fail, instantFromEpochMs, isCommitmentParameterKey, ok, type DbTransaction, type Instant, type ParameterReader, type ResolvedParameter, type Result } from '@pantheons/kernel';

export class PgParameterReader implements ParameterReader {
  readonly #cache = new Map<string, ResolvedParameter>();

  /** `tx` is a getter so the reader follows the transaction's current role (request, writer or system). */
  constructor(private readonly tx: () => DbTransaction) {}

  async getParameter<T = unknown>(key: string, at: Instant): Promise<Result<ResolvedParameter<T>>> {
    const isCommitment = isCommitmentParameterKey(key);
    const cacheKey = `${key}@${at}`;
    const cached = this.#cache.get(cacheKey);
    if (cached) return ok(cached as ResolvedParameter<T>);
    const sql = sqlOf(this.tx());
    const rows = isCommitment
      ? await sql<{ value: unknown; version_no: number; effective_from: Date }[]>`
          select value, version_no, effective_from from platform.get_commitment_parameter(${key}, ${at})`
      : await sql<{ value: unknown; version_no: number; effective_from: Date }[]>`
          select value, version_no, effective_from from platform.get_parameter(${key}, ${at})`;
    const row = rows[0];
    // An unset or not-yet-approved parameter is a refusal, never a default: a commitment stays pre-live until
    // the founder approves its value (26 §4.8 item 1), and an operational key nothing seeds is a build defect.
    if (!row) {
      return fail({
        code: 'PLATFORM.PARAMETER_MISSING',
        category: 'precondition',
        details: { key, source: isCommitment ? 'commitment' : 'config' },
      });
    }
    const resolved: ResolvedParameter<T> = {
      key,
      value: row.value as T,
      versionNo: row.version_no,
      effectiveFrom: instantFromEpochMs(row.effective_from.getTime()),
      source: isCommitment ? 'commitment' : 'config',
    };
    this.#cache.set(cacheKey, resolved);
    return ok(resolved);
  }
}

/** Reads a numeric parameter or returns its failure; the shape every module's domain code expects. */
export async function numberParameter(reader: ParameterReader, key: string, at: Instant): Promise<Result<number>> {
  const resolved = await reader.getParameter<unknown>(key, at);
  if (!resolved.ok) return resolved;
  const value = resolved.value.value;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key, reason: 'not_a_number' } });
  }
  return ok(value);
}
