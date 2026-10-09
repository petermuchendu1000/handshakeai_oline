import { anonymousActor, GetSignInStatus } from '@pantheons/iam';
import { Banner, Button, Field, Input, Link } from '@pantheons/ui';
import { readAuthCookies } from '@/server/auth-cookies';
import { iamRuntime } from '@/server/iam-runtime';
import { parameterNumber, runQuery } from '@/server/composition';
import { requestFacts } from '@/server/request';
import { completeCodeAction, resendAction } from '../_actions';
import { AuthShell } from '../_components/AuthShell';
import { t } from '../_lib/messages';
import { ErrorNotice, param, type SearchParams } from './shared';

/**
 * S-02 Magic link / code sent. The masked address comes from `iam.GetSignInStatus`, readable only by the browser
 * holding the attempt's nonce cookie. The 6-digit code is the primary action; the link is the passive path.
 * The stated lifetime renders the parameter `iam.otp_ttl_seconds` (00 §12.3).
 */
export async function CheckEmailPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const req = await requestFacts();
  const cookies = await readAuthCookies();
  const runtime = iamRuntime();
  const status =
    req && cookies.attemptId && cookies.nonce
      ? await runQuery(GetSignInStatus, anonymousActor(req), { attemptId: cookies.attemptId, browserNonceSha256: await runtime.hasher.hash('nonce', cookies.nonce) })
      : null;
  const attempt = status?.ok ? status.value : null;
  if (attempt === null) {
    return (
      <AuthShell title={t('S-02.missing.title')} lead={t('S-02.missing.body')}>
        <Button href="/auth" variant="primary" fullWidth>
          {t('S-03.signIn')}
        </Button>
      </AuthShell>
    );
  }
  const ttl = req ? await parameterNumber('iam.otp_ttl_seconds', req.correlationId) : null;
  const notice = param(params, 'notice');
  return (
    <AuthShell title={t('S-02.header.title')} lead={t('S-02.sentTo', { email: attempt.emailMasked })}>
      {notice === 'resent' ? <Banner tone="standing" live="polite">{t('S-02.resent')}</Banner> : null}
      {notice === 'other_browser' ? <Banner tone="notice">{t('S-02.otherBrowser')}</Banner> : null}
      <ErrorNotice code={param(params, 'error')} retryAt={param(params, 'retry_at')} refCode={param(params, 'ref')} />
      <form className="pa-auth__form" action={completeCodeAction}>
        {attempt.nextPath ? <input type="hidden" name="next" value={attempt.nextPath} /> : null}
        <Field label={t('S-02.form.codeLabel')} required>
          <Input name="code" className="pa-auth__code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} />
        </Field>
        <Button type="submit" variant="primary" fullWidth>
          {t('S-02.form.submit')}
        </Button>
      </form>
      <ul className="pa-auth__help">
        {ttl !== null ? <li>{t('S-02.help.lifetime', { minutes: Math.round(ttl / 60) })}</li> : null}
        <li>{t('S-02.help.crossDevice')}</li>
        <li>{t('S-02.help.sender', { sender: runtime.emailFrom })}</li>
      </ul>
      <form action={resendAction}>
        <Button type="submit" variant="tertiary">
          {t('S-02.resend')}
        </Button>
      </form>
      <Link href="/auth">{t('S-02.notYou')}</Link>
    </AuthShell>
  );
}
