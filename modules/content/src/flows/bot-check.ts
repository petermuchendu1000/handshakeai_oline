/**
 * Verifying a public form's bot token (23 §8 `BotCheck`, Cloudflare Turnstile).
 *
 * This is an application service, not domain logic: it calls a provider through the port. It exists so the rule is
 * in one place and testable, because the interesting part is what happens when the check CANNOT be run.
 *
 * Three outcomes, never two:
 *   - `passed`      the provider verified this token.
 *   - `failed`      the token was absent, forged, or the provider rejected it. The form shows its retry state.
 *   - `unavailable` no `BotCheck` port is configured, or the call itself threw. The submission is refused and the
 *                   caller is told the check could not be run — a different thing from being told they look like a
 *                   bot, and a different HTTP class (dependency, not validation).
 *
 * `unavailable` is deliberately NOT a pass. A port is null when `TURNSTILE_SECRET_KEY` is unset, and treating an
 * unconfigured check as success would mean every public form on a host without the key accepts unverified writes
 * that carry personal data (a journalist's name and address on `press_requests`, an email on
 * `update_subscriptions`). It is also deliberately not silent: 23 §8 says a failed check shows retry and never
 * drops the submission quietly, so the caller gets a distinct, honest message either way.
 */
import type { BotCheck } from '../domain/ports';

export type BotCheckOutcome = 'passed' | 'failed' | 'unavailable';

export async function verifyBotToken(port: BotCheck | null, token: string | null, ip: string | null): Promise<BotCheckOutcome> {
  if (port === null) return 'unavailable';
  // A missing token is a failed check, not an unavailable service: there is nothing to verify.
  if (token === null || token.trim().length === 0) return 'failed';
  try {
    return (await port.verify(token, ip)) ? 'passed' : 'failed';
  } catch {
    // The port is written to swallow its own errors; if one escapes anyway it is still never a pass.
    return 'unavailable';
  }
}

/** Only an actual verification lets a public write through. */
export function botCheckPassed(outcome: BotCheckOutcome): boolean {
  return outcome === 'passed';
}
