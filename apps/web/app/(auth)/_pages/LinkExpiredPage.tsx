import { anonymousActor, GetSignInStatus } from '@pantheons/iam';
import { Button, Link } from '@pantheons/ui';
import { readAuthCookies } from '@/server/auth-cookies';
import { parameterNumber, runQuery } from '@/server/composition';
import { iamRuntime } from '@/server/iam-runtime';
import { requestFacts } from '@/server/request';
import { resendAction } from '../_actions';
import { AuthShell } from '../_components/AuthShell';
import { t } from '../_lib/messages';
import { param, type SearchParams } from './shared';

/**
 * S-03 Link expired or already used (`?reason=expired|used|invalid|missing`). One-click resend to the address
 * kept in this browser (no retyping); otherwise back to S-01.
 */
export async function LinkExpiredPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const reason = param(params, 'reason');
  const req = await requestFacts();
  const cookies = await readAuthCookies();
  const status =
    req && cookies.attemptId && cookies.nonce
      ? await runQuery(GetSignInStatus, anonymousActor(req), { attemptId: cookies.attemptId, browserNonceSha256: await iamRuntime().hasher.hash('nonce', cookies.nonce) })
      : null;
  const masked = status?.ok && status.value ? status.value.emailMasked : null;
  const canResend = masked !== null && cookies.signInEmail !== null;
  const ttl = req ? await parameterNumber('iam.otp_ttl_seconds', req.correlationId) : null;
  const title = reason === 'used' ? t('S-03.used.title') : reason === 'invalid' || reason === 'missing' ? t('S-03.invalid.title') : t('S-03.expired.title');
  const lead =
    (reason === 'expired' || reason === 'used' || reason === null) && canResend && ttl !== null
      ? t('S-03.expired.body', { minutes: Math.round(ttl / 60), email: masked })
      : t('S-03.invalid.body');
  return (
    <AuthShell title={title} lead={lead}>
      {canResend ? (
        <form action={resendAction}>
          <Button type="submit" variant="primary" fullWidth>
            {t('S-03.resend')}
          </Button>
        </form>
      ) : (
        <Button href="/auth" variant="primary" fullWidth>
          {t('S-03.signIn')}
        </Button>
      )}
      <Link href="/auth">{t('S-03.differentEmail')}</Link>
    </AuthShell>
  );
}
