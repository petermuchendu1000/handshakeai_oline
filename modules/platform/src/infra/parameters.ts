/**
 * getParameter(key, at) (00 §12.3, 26 §4.8 item 3) over the kernel read helper `platform.get_parameter`, which
 * every request, writer and system role may call. Commitment parameters (`C<n>.…`) live in 25's
 * `ops.commitment_parameters`; until 25 wires its reader they fail closed with PLATFORM.PARAMETER_MISSING.
 */
import { sqlOf } from '@pantheons/db';
import { fail, instantFromEpochMs, isCommitmentParameterKey, ok, type DbTransaction, type Instant, type ParameterReader, type ResolvedParameter, type Result } from '@pantheons/kernel';

export class PgParameterReader implements ParameterReader {
  readonly #cache = new Map<string, ResolvedParameter>();

  /** `tx` is a getter so the reader follows the transaction's current role (request, writer or system). */
  constructor(private readonly tx: () => DbTransaction) {}

  async getParameter<T = unknown>(key: string, at: Instant): Promise<Result<ResolvedParameter<T>>> {
    if (isCommitmentParameterKey(key)) return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key, source: 'commitment' } });
    const cacheKey = `${key}@${at}`;
    const cached = this.#cache.get(cacheKey);
    if (cached) return ok(cached as ResolvedParameter<T>);
    const rows = await sqlOf(this.tx())<{ value: unknown; version_no: number; effective_from: Date }[]>`
      select value, version_no, effective_from from platform.get_parameter(${key}, ${at})`;
    const row = rows[0];
    if (!row) return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
    const resolved: ResolvedParameter<T> = {
      key,
      value: row.value as T,
      versionNo: row.version_no,
      effectiveFrom: instantFromEpochMs(row.effective_from.getTime()),
      source: 'config',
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
