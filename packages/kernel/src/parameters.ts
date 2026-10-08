/**
 * Versioned parameters (00 §12.3): every "N value" is read with `getParameter(key, at)`, never a
 * literal. Commitment parameters (`C<n>.<name>`) live in 25's `ops.commitment_parameters`;
 * operational ones (`<owner>.<name>`) in 26's `platform.config_parameters`.
 */
import type { Result } from './result';
import { SCHEMAS } from './schemas';
import type { Instant } from './time';

export type ParameterKey = string;

const COMMITMENT_KEY = /^C(?:[1-9]|1[0-9]|2[0-2])\.[a-z0-9_.]+$/;
const OPERATIONAL_KEY = new RegExp(`^(?:${SCHEMAS.join('|')})\\.[a-z0-9_.]+$`);

export function isCommitmentParameterKey(key: string): boolean {
  return COMMITMENT_KEY.test(key);
}

export function isOperationalParameterKey(key: string): boolean {
  return OPERATIONAL_KEY.test(key) && !COMMITMENT_KEY.test(key);
}

export function isParameterKey(key: string): boolean {
  return isCommitmentParameterKey(key) || isOperationalParameterKey(key);
}

/** `platform.config_parameters.value_type` (26 §2.2). */
export const PARAMETER_VALUE_TYPES = ['int', 'bigint', 'bool', 'text', 'seconds', 'bps', 'money', 'json'] as const;
export type ParameterValueType = (typeof PARAMETER_VALUE_TYPES)[number];

export interface ResolvedParameter<T = unknown> {
  readonly key: ParameterKey;
  readonly value: T;
  readonly versionNo: number;
  readonly effectiveFrom: Instant;
  readonly source: 'commitment' | 'config';
}

/**
 * Resolves the version with the greatest `effective_from ≤ at` (26 §4.8 item 3). A missing
 * parameter fails closed with `PLATFORM.PARAMETER_MISSING`.
 */
export interface ParameterReader {
  getParameter<T = unknown>(key: ParameterKey, at: Instant): Promise<Result<ResolvedParameter<T>>>;
}
