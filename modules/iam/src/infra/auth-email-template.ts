/**
 * The compiled-in fallback for the sign-in email (10 §8 "Template missing → fallback plain template compiled into
 * the app, logged"). Used until 22 registers `comms.RenderAuthEmail` with its published template version.
 * Copy follows S-02: link and 6-digit code together, the sender line and the phishing guard. No commitment claims.
 */
export const FALLBACK_AUTH_TEMPLATE_VERSION_ID = '0192f1c4-0000-7000-8000-00000000a001';

export interface RenderedAuthEmail {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  readonly templateVersionId: string;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function renderFallbackAuthEmail(input: { code: string; link: string; validMinutes: number; senderAddress: string }): RenderedAuthEmail {
  const subject = 'Your Pantheons AI sign-in link and code';
  const text = [
    'Sign in to Pantheons AI',
    '',
    `Your code: ${input.code}`,
    '',
    `Or open this link: ${input.link}`,
    '',
    `The link and code work for ${input.validMinutes} minutes and only once.`,
    `Emails come only from ${input.senderAddress}. We never ask for your password, bank details or ID by email.`,
    'If you did not ask to sign in, you can ignore this email.',
  ].join('\n');
  const html = `<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;color:#1f2328">
<h1 style="font-size:20px">Sign in to Pantheons AI</h1>
<p>Your code:</p><p style="font-size:28px;letter-spacing:4px;font-family:monospace"><strong>${escapeHtml(input.code)}</strong></p>
<p><a href="${escapeHtml(input.link)}">Sign in with this link</a></p>
<p>The link and code work for ${input.validMinutes} minutes and only once.</p>
<p>Emails come only from ${escapeHtml(input.senderAddress)}. We never ask for your password, bank details or ID by email.</p>
<p>If you did not ask to sign in, you can ignore this email.</p>
</body></html>`;
  return { subject, text, html, templateVersionId: FALLBACK_AUTH_TEMPLATE_VERSION_ID };
}
