import type { Metadata } from 'next';
import { GetMfaStatus, ListSessions } from '@pantheons/iam';
import { Banner, Button, Card, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { iamRuntime } from '@/server/iam-runtime';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t } from '../../../../(auth)/_lib/messages';
import { revokeOtherSessionsAction, revokeSessionAction } from '../_actions';

/**
 * E-50 Settings: security (thin, M1): sign-in method, two-step sign-in, active sessions. Recent security events
 * (10 §5.2 GetSecurityEvents over 26's audit trail) are not built yet and are left out rather than shown empty.
 */
export const pageId = 'E-50';

export const metadata: Metadata = { title: t('E-50.header.title') };

type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: Params }) {
  const { actor, accessToken } = await requireActor('/settings/security');
  const params = await searchParams;
  const [mfa, sessions, factors] = await Promise.all([
    runQuery(GetMfaStatus, actor, {}),
    runQuery(ListSessions, actor, {}),
    iamRuntime().auth.listFactors(accessToken),
  ]);
  const totpOn = factors.ok && factors.value.some((f) => f.type === 'totp' && f.status === 'verified');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const notice = params['notice'];
  const title = t('E-50.header.title');
  return (
    <AppSurfaceShell title={title} currentHref="/settings/profile">
      <PageHeader title={title} />
      {notice === 'signed_out_others' ? <Banner tone="standing">{t('E-50.sessions.signedOutOthers', { count: String(params['count'] ?? '0') })}</Banner> : null}
      {notice === 'signed_out_one' ? <Banner tone="standing">{t('E-50.sessions.signedOutOne')}</Banner> : null}

      <Card title={t('E-50.method.title')}>
        <p>{t('E-50.method.body')}</p>
      </Card>

      <Card title={t('E-50.mfa.title')}>
        {totpOn ? (
          <>
            <p>
              <StatusChip tone="standing">{t('E-50.mfa.on')}</StatusChip>
            </p>
            {mfa.ok ? <p>{t('E-50.mfa.codesRemaining', { count: mfa.value.recoveryCodesRemaining })}</p> : null}
          </>
        ) : (
          <>
            <p>{t('E-50.mfa.off')}</p>
            <Button href={`/auth/mfa/setup?next=${encodeURIComponent('/settings/security')}`} variant="primary">
              {t('E-50.mfa.turnOn')}
            </Button>
          </>
        )}
      </Card>

      <Card title={t('E-50.sessions.title')}>
        <Table caption={t('E-50.sessions.title')} captionHidden>
          <thead>
            <tr>
              <Th>{t('E-50.sessions.device')}</Th>
              <Th>{t('E-50.sessions.started')}</Th>
              <Th>{t('E-50.sessions.lastActive')}</Th>
              <Th>
                <span className="pa-visually-hidden">{t('E-50.sessions.signOut')}</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {(sessions.ok ? sessions.value : []).map((s) => (
              <tr key={s.sessionContextId}>
                <Td>
                  {s.deviceLabel ?? t('E-50.sessions.unknownDevice')}
                  {s.isCurrent ? (
                    <>
                      {' '}
                      <StatusChip tone="review">{t('E-50.sessions.current')}</StatusChip>
                    </>
                  ) : null}
                </Td>
                <Td>{when(s.createdAt)}</Td>
                <Td>{when(s.lastSeenAt)}</Td>
                <Td>
                  {s.isCurrent ? null : (
                    <form action={revokeSessionAction}>
                      <input type="hidden" name="sessionContextId" value={s.sessionContextId} />
                      <Button type="submit" variant="tertiary" size="sm">
                        {t('E-50.sessions.signOut')}
                      </Button>
                    </form>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
        <form action={revokeOtherSessionsAction}>
          <Button type="submit" variant="secondary">
            {t('E-50.sessions.signOutOthers')}
          </Button>
        </form>
        <form action="/api/auth/sign-out" method="post">
          <Button type="submit" variant="tertiary">
            {t('E-50.signOut')}
          </Button>
        </form>
      </Card>
    </AppSurfaceShell>
  );
}
