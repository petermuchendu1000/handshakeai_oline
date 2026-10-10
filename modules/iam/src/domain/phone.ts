/**
 * Phone contact points (10 §2.2, §3.2, §4.9; E-09), pure. Clock and randomness are injected.
 *
 * **A phone number is never an authentication factor** (I-10-11, D-12, D-52). This file therefore contains no
 * sign-in path at all: it normalises a number, issues a verification code for a *contact point*, and checks
 * that code. `iam.phone_not_auth_factor` asserts that nothing here (and nothing in the sign-in flow) can turn
 * a verified phone into a way to sign in.
 */
import { z } from 'zod';

/** E.164: `+` then 8–15 digits, first digit non-zero (ITU-T E.164 §4; no national formats are accepted). */
export const E164_PATTERN = /^\+[1-9][0-9]{7,14}$/;

export const phoneInputSchema = z
  .string()
  .trim()
  .min(8)
  .max(20)
  .transform((v) => v.replace(/[\s()\-.]/g, ''))
  .refine((v) => E164_PATTERN.test(v), { message: 'phone_not_e164' });

/** The E.164 form stored in `contact_points.value_normalised` (pii:direct). */
export function normalisePhone(value: string): string {
  return value.replace(/[\s()\-.]/g, '');
}

/** `+44 •••• ••1234`: what E-09 and E-50 show once a number is linked (never the full number in a list). */
export function maskPhone(value: string): string {
  const digits = value.replace(/[^0-9]/g, '');
  if (digits.length < 4) return '••••';
  const country = value.startsWith('+') ? `+${digits.slice(0, Math.min(3, digits.length - 4))}` : '';
  return `${country} •••• ••${digits.slice(-4)}`.trim();
}

export const PHONE_CHANNELS = ['sms', 'whatsapp'] as const;
export type PhoneChannel = (typeof PHONE_CHANNELS)[number];

/**
 * A 6-digit verification code. Uniform over 000000–999999 from the injected randomness, so a modulo bias
 * cannot narrow the space; leading zeros are kept (the code is a string, never a number).
 */
export function generatePhoneCode(random: () => number): string {
  const n = Math.floor(random() * 1_000_000);
  return String(Math.min(999_999, Math.max(0, n))).padStart(6, '0');
}

export const phoneCodeSchema = z.string().trim().regex(/^[0-9]{6}$/);

/** The canonical form a typed code is hashed in (spaces and separators removed). */
export function canonicalPhoneCode(code: string): string {
  return code.replace(/[^0-9]/g, '');
}

export type ChallengeOutcome = 'verified' | 'invalid' | 'expired' | 'locked' | 'consumed';

export interface ChallengeState {
  readonly codeSha256: string;
  readonly attemptCount: number;
  readonly expiresAt: string;
  readonly consumedAt: string | null;
}

/**
 * Checks a typed code against a live challenge. Order matters: `consumed` and `expired` before `locked`
 * before the comparison, so a wrong code can never be told apart from an expired one by timing the branches
 * the user sees (the UI copy for `invalid` and `expired` differs by design, S-03).
 */
export function checkPhoneChallenge(state: ChallengeState, typedCodeSha256: string, now: string, maxAttempts: number): ChallengeOutcome {
  if (state.consumedAt !== null) return 'consumed';
  if (Date.parse(state.expiresAt) <= Date.parse(now)) return 'expired';
  if (state.attemptCount >= maxAttempts) return 'locked';
  return state.codeSha256 === typedCodeSha256 ? 'verified' : 'invalid';
}
