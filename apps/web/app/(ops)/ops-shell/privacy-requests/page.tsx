import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ListPrivacyRequests } from '@pantheons/contracts/support';
import { Banner, Card, EmptyState, PageHeader, StatusChip, TabNav, Table, Td, Th, daysBetween, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference, runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import '../../../(app)/app-shell/_comms/comms.css';
import { errorText, t, tDynamic } from '../../../(app)/app-shell/_support/messages';
import { privacyClockTone, privacyStatusTone } from '../../../(app)/app-shell/_support/tones';

/**
 * A-32 Ops privacy desk, `/privacy-requests` (24 §4.10; C15).
 *
 * Every request with its regime, its identity state and the statutory date a response is due — in calendar days,
 * because statutory periods run in calendar time. The due date is shown as an absolute date and the days left are
 * stated as a fact, not as a countdown that pressures anyone.
 *
 * Nothing on this page can change a clock. Extensions, fulfilment and refusal all happen on the request's own
 * page, each through its command, each with the Decision Record the outcome requires.
 */
export const pageId = 'A-32';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-32.header.title') };

const PATH = '/privacy-requests';
const TABS = ['open', 'closed', 'all'] as const;
type Tab = (typeof TABS)[number];

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor, view } = await requireActor(PATH);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(PATH)}`);
  const sp = await searchParams;
  const statusParam = typeof sp['status'] === 'string' ? sp['status'] : 'open';
  const status: Tab = (TABS as readonly string[]).includes(statusParam) ? (statusParam as Tab) : 'open';

  const result = await runQuery(ListPrivacyRequests, actor, { status });
  const requests = result.ok ? result.value.requests : [];
  const loadRef = result.ok ? null : await errorReference(result.error, actor.correlationId, 'A-32');
  const title = t('A-32.header.title');
  const now = new Date().toISOString();

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/">
      <PageHeader title={title} lede={t('A-32.header.lede')} />

      {!result.ok ? <Banner tone="notice">{errorText(result.error.code, loadRef)}</Banner> : null}

      <TabNav label={title} items={TABS.map((tab) => ({ href: `${PATH}?status=${tab}`, label: tDynamic(`A-32.tabs.${tab}`, 'A-32.header.title'), current: tab === status }))} />

      <Card title={tDynamic(`A-32.tabs.${status}`, 'A-32.header.title')} headingLevel={2}>
        {requests.length === 0 ? (
          <EmptyState title={t('A-32.empty')}>{t('A-32.emptyBody')}</EmptyState>
        ) : (
          <Table caption={title} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('E-49.requests.col.ref')}</Th>
                <Th>{t('E-49.requests.col.type')}</Th>
                <Th>{t('A-32.col.regime')}</Th>
                <Th>{t('A-32.col.identity')}</Th>
                <Th>{t('E-49.requests.status')}</Th>
                <Th>{t('A-32.col.due')}</Th>
                <Th>{t('A-32.col.clock')}</Th>
              </tr>
            </thead>
            <tbody>
              {requests.map((request) => {
                const daysLeft = daysBetween(now, request.dueAt);
                return (
                  <tr key={request.id}>
                    <Td>
                      <Link href={`${PATH}/${request.ref}`}>{request.ref}</Link>
                    </Td>
                    <Td>{tDynamic(`E-49.requests.type.${request.requestType}`, 'E-49.requests.col.type')}</Td>
                    <Td>{tDynamic(`A-32.regime.${request.regime}`, 'A-32.col.regime')}</Td>
                    <Td>{tDynamic(`A-32.identity.${request.identityStatus}`, 'A-32.col.identity')}</Td>
                    <Td>
                      <StatusChip tone={privacyStatusTone(request.status)}>
                        {tDynamic(`E-49.requests.state.${request.status}`, 'E-49.requests.status')}
                      </StatusChip>
                    </Td>
                    <Td>{formatDate(request.dueAt, { timeZone: actor.timeZone, long: true })}</Td>
                    <Td>
                      <StatusChip tone={privacyClockTone(request.closedAt !== null, daysLeft)}>
                        {request.closedAt !== null
                          ? t('A-32.clock.stopped')
                          : daysLeft < 0
                            ? t('A-32.clock.past', { days: Math.abs(daysLeft) })
                            : t('A-32.clock.left', { days: daysLeft })}
                      </StatusChip>
                      {request.extensionReasonCode !== null ? <StatusChip tone="notice">{t('A-32.clock.extended')}</StatusChip> : null}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      <Card title={t('A-32.rules.title')} headingLevel={2}>
        <ul>
          <li>{t('A-32.rules.clock')}</li>
          <li>{t('A-32.rules.twoPerson')}</li>
          <li>{t('A-32.rules.source')}</li>
          <li>{t('A-32.rules.complain')}</li>
        </ul>
      </Card>
    </OpsSurfaceShell>
  );
}
