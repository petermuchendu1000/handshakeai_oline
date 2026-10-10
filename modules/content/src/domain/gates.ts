/**
 * Copy gates (23 §4.2, 00 §13, 35 R-116, CNT-2). Pure: given a gate row's cached claimability, decide which
 * variant renders. Fails closed — the live variant renders only when 25 reports `claimed`; `claimable`,
 * `not_claimable`, `revoked`, `unknown` and a retired gate all render pre-live (AP11).
 */
import type { Claimability, GateVariant } from '@pantheons/contracts/content';

export const COMMITMENT_ID_PATTERN = /^C([1-9]|1[0-9]|2[0-2])$/;

export function isCommitmentId(value: string): boolean {
  return COMMITMENT_ID_PATTERN.test(value);
}

export function resolveVariant(state: { claimability: Claimability; status: 'active' | 'retired' }): GateVariant {
  return state.status === 'active' && state.claimability === 'claimed' ? 'live' : 'prelive';
}

/** The ISR cache tag a gate's surfaces are revalidated by (23 §4.1 step 5). */
export function gateCacheTag(key: string): string {
  return `gate:${key}`;
}

/** The answer for a key with no gate row: pre-live, `exists: false`, so the caller can block a publish. */
export function unknownGate(key: string): {
  key: string;
  exists: false;
  variant: 'prelive';
  commitmentId: null;
  messageKey: null;
  claimability: 'unknown';
  claimabilityAsOf: null;
  cacheTag: string;
} {
  return { key, exists: false, variant: 'prelive', commitmentId: null, messageKey: null, claimability: 'unknown', claimabilityAsOf: null, cacheTag: gateCacheTag(key) };
}
