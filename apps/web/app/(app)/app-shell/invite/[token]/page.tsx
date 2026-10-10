import type { Metadata } from 'next';
import { acceptLabInvitation } from '@pantheons/iam';
import { Banner, Button, Card, PageHeader } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { getServerEnv } from '@/server/env';
import { iamRuntime } from '@/server/iam-runtime';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t, tError } from '../../_iam/messages';

/**
 * S-05 invitation accept, `/invite/<token>` on the **app** host (10 §3.4, §4.4; L-21, L-03 guest signers).
 *
 * It lives on the app host on purpose. An invitee may have no account at all, and `CompleteSignIn` refuses a
 * labs sign-in for someone with no membership on that tenant (10 §4.1 step 8) — their membership is still
 * `invited`, so a link to the labs host would bounce them off a sign-in page that cannot let them in. The app
 * host lets anyone sign in; `requireActor` carries the token through in `next`, and C1
 * (`iam.reauth_preserves_next`) brings them back here afterwards.
 *
 * Acceptance is a GET with no confirmation step, which is deliberate: the token is single-use and expiring,
 * the person reached it from their own mailbox, and it grants nothing beyond the membership already created
 * in their name. `AcceptLabInvitation` still checks that the signed-in account holds the invited address as a
 * verified contact point, so a forwarded link cannot be used by somebody else (`IAM.INVITE_EMAIL_MISMATCH`).
 */
export const pageId = 'S-05';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('S-05.invite.title') };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { actor } = await requireActor(`/invite/${token}`);
  const result = await acceptLabInvitation(iamRuntime(), actor, decodeURIComponent(token));
  const title = t('S-05.invite.title');
  const labsOrigin = getServerEnv().LABS_ORIGIN ?? null;

  if (!result.ok) {
    const code = result.error.code;
    const mismatch = code === 'IAM.INVITE_EMAIL_MISMATCH';
    return (
      <AppSurfaceShell title={title}>
        <PageHeader title={title} lede={t('S-05.invite.lede')} />
        <Banner tone="review" title={mismatch ? t('S-05.invite.wrongAddress.title') : t('S-05.invite.expired.title')}>
          {mismatch ? t('S-05.invite.wrongAddress') : code === 'IAM.INVITE_EXPIRED' || code === 'IAM.NOT_FOUND' ? t('S-05.invite.expired') : tError(code)}
        </Banner>
      </AppSurfaceShell>
    );
  }

  return (
    <AppSurfaceShell title={title}>
      <PageHeader title={title} lede={t('S-05.invite.lede')} />
      <Card title={t('S-05.invite.accepted.title')} headingLevel={2}>
        <p>{t('S-05.invite.accepted', { role: result.value.roleCode })}</p>
        {/* The role may need two-step sign-in, and without it the portal refuses every read (35 R-086). The
            person is told here rather than discovering it as nine failed page loads. */}
        {result.value.requiresMfa ? (
          <Banner tone="notice" title={t('S-05.invite.mfa.title')} action={<Button href="/auth/mfa/setup">{t('S-05.invite.mfa.action')}</Button>}>
            {t('S-05.invite.mfa')}
          </Banner>
        ) : null}
        {labsOrigin === null ? null : (
          <Button href={`${labsOrigin}/`} variant="primary">
            {t('S-05.invite.goToPortal')}
          </Button>
        )}
      </Card>
    </AppSurfaceShell>
  );
}
