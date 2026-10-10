/**
 * The automated bot check on public forms: the Cloudflare Turnstile widget (`02` row 14; 30 §3.5 TB1; 14 §8,
 * 23 §8, 13 §8, 10 §8).
 *
 * How it works. The widget's script is loaded from `challenges.cloudflare.com` with the request's CSP nonce, and
 * the `cf-turnstile` div it finds is replaced by the challenge. On success the widget writes a hidden
 * `cf-turnstile-response` field into the surrounding form, which the server then verifies against Cloudflare's
 * siteverify endpoint before the command runs. The field is never trusted for its presence alone: a token that is
 * absent, forged or expired fails the verification, and the command refuses.
 *
 * Why the script has no `nonce` problem: the CSP is `script-src 'self' 'nonce-…' 'strict-dynamic'`, so this one
 * nonced tag is allowed and the further scripts it loads inherit trust through `strict-dynamic`. The challenge
 * itself is an iframe on `challenges.cloudflare.com`, which is the only host added to `frame-src`
 * (`src/server/security-headers.ts`). Nothing else in the policy is relaxed.
 *
 * When `TURNSTILE_SITE_KEY` is not configured there is no widget and no token, so every command that requires the
 * check refuses the submission (fail closed, never a silent pass: 14 §8 "fail closed with 'try again', no silent
 * accept"; 23 §8 "fail → form shows retry, never silently drops"). The page then says that plainly, before anyone
 * types, rather than letting a visitor fill in a form that cannot be accepted. No credentials exist yet
 * (`docs/founder_decisions_needed.md`), so this is the state the public site is in today.
 */
import 'server-only';
import { headers } from 'next/headers';
import { Banner } from '@pantheons/ui';
import { t } from '@/i18n/messages';
import { getServerEnv } from '@/server/env';
import { NONCE_HEADER } from '@/server/security-headers';

/** Cloudflare's widget script. The same host is the only addition to `frame-src` and `script-src`. */
export const TURNSTILE_SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
export const TURNSTILE_HOST = 'https://challenges.cloudflare.com';
/** The field name Turnstile writes into the form; the server reads exactly this. */
export const TURNSTILE_FIELD = 'cf-turnstile-response';

/** True when a widget can be rendered at all; pages use it to say what a form will do. */
export function botCheckConfigured(): boolean {
  return typeof getServerEnv().TURNSTILE_SITE_KEY === 'string';
}

/**
 * The widget, or the plain statement that the check is not configured and the form is therefore refusing
 * submissions. `action` is the Turnstile analytics label (letters, digits, `-` and `_`, up to 32 characters).
 */
export async function BotCheck({ action }: { action: string }) {
  const siteKey = getServerEnv().TURNSTILE_SITE_KEY;
  if (siteKey === undefined) {
    return (
      <Banner
        tone="restricted"
        title={t('component.botCheck.unconfiguredTitle')}
        live="polite"
        className="mk-botcheck mk-botcheck--unconfigured"
      >
        <p>{t('component.botCheck.unconfiguredBody')}</p>
      </Banner>
    );
  }
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  return (
    <div className="mk-botcheck">
      {/* React hoists this async script and loads it once per page, however many widgets a page renders. */}
      <script src={TURNSTILE_SCRIPT_URL} async defer nonce={nonce} />
      <div
        className="cf-turnstile"
        data-sitekey={siteKey}
        data-action={action.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 32)}
        data-size="normal"
        data-retry="auto"
      />
      <p className="mk-form__note">{t('component.botCheck.note')}</p>
      <noscript>
        <p className="mk-form__note">{t('component.botCheck.noscript')}</p>
      </noscript>
    </div>
  );
}
