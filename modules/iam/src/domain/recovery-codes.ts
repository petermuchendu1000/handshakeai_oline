/**
 * MFA recovery codes (10 §2.2 mfa_recovery_codes, §4.2 item 2; S-04): ten single-use codes per batch, shown once,
 * stored only as keyed hashes. Format `XXXXX-XXXXX` in Crockford base32 (50 bits each; no I, L, O, U), read case-
 * insensitively (00 §3.3). Randomness is injected so tests are deterministic.
 */
import { normaliseHumanCode, randomCrockford, type RandomSource } from '@pantheons/kernel';

export const RECOVERY_CODES_PER_BATCH = 10;
const HALF = 5;

export function generateRecoveryCodes(random: RandomSource): string[] {
  const codes = new Set<string>();
  while (codes.size < RECOVERY_CODES_PER_BATCH) {
    const body = randomCrockford(random.bytes(HALF * 2), HALF * 2);
    codes.add(`${body.slice(0, HALF)}-${body.slice(HALF)}`);
  }
  return [...codes];
}

/** Canonical form before hashing: upper case, Crockford substitutions, no separators. */
export function canonicalRecoveryCode(input: string): string | null {
  const canonical = normaliseHumanCode(input.replace(/[\s-]/g, ''));
  return /^[0-9A-HJKMNP-TV-Z]{10}$/.test(canonical) ? canonical : null;
}
