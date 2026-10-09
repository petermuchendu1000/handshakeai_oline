/**
 * Pseudonyms (11 §2.2, §4.9; PRF-8): random Crockford codes, `P-XXXX` per lab tenant and `RF-XXXX` in the Referee
 * network, retried on collision; a retired code is never reused (the unique index keeps its row).
 */
export const PSEUDONYM_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export type AudienceType = 'lab_org' | 'referee_network';

export const PSEUDONYM_MAX_TRIES = 8;

/** One code from `length` random bytes (rejection-free: 32 symbols = 5 bits, so `byte & 31` is uniform). */
export function pseudonymCode(audience: AudienceType, randomBytes: Uint8Array, length: number): string {
  if (randomBytes.length < length) throw new RangeError('not enough random bytes for the code length');
  let code = '';
  for (let i = 0; i < length; i += 1) code += PSEUDONYM_ALPHABET[(randomBytes[i] as number) & 31];
  return `${audience === 'lab_org' ? 'P' : 'RF'}-${code}`;
}

const CODE_PATTERN: Record<AudienceType, RegExp> = {
  lab_org: /^P-[0-9A-HJKMNP-TV-Z]{4,8}$/,
  referee_network: /^RF-[0-9A-HJKMNP-TV-Z]{4,8}$/,
};

export function isPseudonymCode(audience: AudienceType, code: string): boolean {
  return CODE_PATTERN[audience].test(code);
}

/** Code-space occupancy alert at 50% (11 §10.2). */
export function codeSpaceOccupancy(issued: number, length: number): number {
  return issued / 32 ** length;
}
