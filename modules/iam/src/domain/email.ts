/**
 * Email values on the sign-in path (10 §2.2 contact_points, S-02). Pure.
 * Normalisation lower-cases and trims; the provider (Supabase Auth) does the same, so one person has one key.
 */
import { z } from 'zod';

/** RFC 5321 path limit; the column allows 320 (10 §2.2 `value_normalised`). */
export const EMAIL_MAX_LENGTH = 320;

export const emailInputSchema = z
  .string()
  .trim()
  .min(3)
  .max(EMAIL_MAX_LENGTH)
  .pipe(z.email());

export function normaliseEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * `a••••@example.org` (S-02, S-03): the first character of the local part, four bullets, the full domain.
 * The bullet count is fixed so the mask never reveals the length of the address.
 */
export function maskEmail(normalised: string): string {
  const at = normalised.lastIndexOf('@');
  if (at < 1) return '••••';
  return `${normalised.slice(0, 1)}••••${normalised.slice(at)}`;
}
