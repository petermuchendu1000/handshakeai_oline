/**
 * Sign-in and MFA emails (22 §4.7, 35 R-165, COM-14). The hook renders with the code and link; the recorded body
 * replaces them with placeholders before hashing, so the code or link is never stored and the event carries only the
 * redacted hash.
 */
import { bodyHash, renderMessage, wrapEmail, type RenderableVersion } from './render';

export const AUTH_ACTION_TYPES = ['magic_link', 'otp', 'email_change', 'reauthentication'] as const;
export type AuthActionType = (typeof AUTH_ACTION_TYPES)[number];

export function authTypeKey(action: AuthActionType): string {
  return `security.auth_${action}`;
}

export const REDACTED_CODE = '[sign-in code]';
export const REDACTED_LINK = 'https://app.pantheonsai.com/auth';

function withLink(version: RenderableVersion): RenderableVersion {
  // The CTA is the confirm link itself (with its token), not an in-app route.
  return { ...version, ctaRoute: null };
}

export interface AuthRender {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  readonly redactedSha256: string;
  readonly redacted: ReturnType<typeof renderMessage>;
}

export async function renderAuthEmail(input: { version: RenderableVersion; code: string; link: string; validMinutes: number; locale: string; senderLine: string }): Promise<AuthRender> {
  const base = { version: withLink(input.version), facts: { valid_minutes: input.validMinutes }, locale: input.locale, timeZone: 'UTC', origin: 'https://app.pantheonsai.com', factsAsOf: '1970-01-01T00:00:00.000Z' } as const;
  const live = renderMessage({ ...base, secrets: { code: input.code } });
  const redacted = renderMessage({ ...base, secrets: { code: REDACTED_CODE } });
  const button = (link: string) => `<p class="pa-cta"><a class="pa-btn" href="${link.replace(/"/g, '&quot;')}">${input.version.ctaLabel ?? 'Sign in'}</a></p>`;
  const shell = (m: ReturnType<typeof renderMessage>, link: string) =>
    wrapEmail({
      body: { subject: m.subject, preheader: m.preheader, textBody: `${m.textBody}\n\n${input.version.ctaLabel ?? 'Sign in'}: ${link}`, htmlBody: `${m.htmlBody ?? ''}\n${button(link)}` },
      category: 'security',
      messageRef: 'sign-in',
      mood: 'paper',
      why: input.senderLine,
      preferencesUrl: 'https://app.pantheonsai.com/settings/notifications',
      unsubscribeUrl: null,
      isRights: false,
      replyable: false,
      contactUrl: 'https://app.pantheonsai.com/help/contact',
      appHost: 'app.pantheonsai.com',
      entityLine: 'Pantheons AI',
    });
  const out = shell(live, input.link);
  return { subject: live.subject ?? 'Pantheons AI sign-in', text: out.text, html: out.html, redactedSha256: await bodyHash(redacted), redacted: { ...redacted, textBody: `${redacted.textBody}\n\n${input.version.ctaLabel ?? 'Sign in'}: ${REDACTED_LINK}` } };
}
