/**
 * Module 14's runtime (staffing flows/runtime.ts) assembled from configuration (37 §5, §8). The M-19 waitlist flow and
 * the referral flow run the provider call (Turnstile) and keyed hashing outside the commands, so the pepper never
 * reaches a command. Every port fails closed when its configuration is missing, never insecure: no Turnstile secret
 * → the bot check reports `unavailable`, and `SubscribeToWaitlist` REFUSES (`STAFFING.BOT_CHECK_FAILED`), because
 * 14 §8 is explicit for M-19 and M-18 — "fail closed with 'try again' (no silent accept)" — and 23 §8 says the same
 * for 23's public forms. The accept-with-a-stricter-throttle rule in the docs belongs to 10 §8 (`RequestSignIn`) and
 * 13 §8 (`SubmitLead`), where losing a sign-in or a sales lead costs more than a junk row; it was never 14's rule,
 * and an earlier version of this comment claimed it was. The site key is the browser half of the same check
 * (`TURNSTILE_SITE_KEY`, rendered by `(marketing)/_components/bot-check.tsx`): with no site key there is no widget
 * and so no token, which lands on the same refusal. The hash pepper falls back to a dev-only value so the waitlist
 * renders locally. The confirm/unsubscribe tokens are keyed MACs of the subscription id; only their SHA-256 is
 * stored. Secrets come from the environment (ADR-0031).
 *
 * Variables: STAFFING_HASH_PEPPER (waitlist email hash + tokens, 14 §2.2), TURNSTILE_SECRET_KEY (shared with 10/13;
 * its public counterpart TURNSTILE_SITE_KEY is read by the marketing widget, not here).
 */
import 'server-only';
import { HmacKeyedHasher, HmacWaitlistTokens, turnstileBotCheck, type StaffingRuntime } from '@pantheons/staffing';
import { webCryptoRandom } from '@pantheons/kernel';
import { runCommand, runQuery } from './composition';
import { getServerEnv } from './env';

/** A dev-only pepper so the M-19 waitlist works on a local stack without a secret; a real deploy sets the secret. */
const DEV_PEPPER = 'dev-only-staffing-waitlist-pepper-min-32-characters';

let runtime: StaffingRuntime | undefined;

export function staffingRuntime(): StaffingRuntime {
  if (runtime) return runtime;
  const env = getServerEnv();
  const hasher = new HmacKeyedHasher(env.STAFFING_HASH_PEPPER ?? DEV_PEPPER);
  runtime = {
    hasher,
    tokens: new HmacWaitlistTokens(hasher),
    botCheck: turnstileBotCheck(env.TURNSTILE_SECRET_KEY),
    random: webCryptoRandom,
    command: runCommand,
    query: runQuery,
  };
  return runtime;
}
