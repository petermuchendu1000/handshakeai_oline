import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { GetSupportHealth, GetSupportQueue } from '@pantheons/contracts/support';
import { Banner, Card, EmptyState, PageHeader, StatusChip, TabNav, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference, runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import '../../../(app)/app-shell/_comms/comms.css';
import { dateTime } from '../../../(app)/app-shell/_support/format';
import { errorText, routeLabel, t, tDynamic } from '../../../(app)/app-shell/_support/messages';
import { queueTone } from '../../../(app)/app-shell/_support/tones';
import { TicketStatus, slaLine } from '../../../(app)/app-shell/_support/thread';

/**
 * A-31 Ops support desk, `/support` on the ops host (24 §4.4 item 1, §5.2 `GetSupportQueue`).
 *
 * The queue ordered by what is due first, the three counts the desk works to, the privacy requests the privacy
 * staff own, and the health figures as the reporting view computed them.
 *
 * Requester identity is masked here by default; the case page has the separate, audited reveal with a purpose
 * (24 §4.4 item 2). A breached clock is shown as breached — the desk's job is to explain it, not to re-describe
 * it (24 §4.7 item 3), so the health card names how many breaches are still unexplained.
 */
export const pageId = 'A-31';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-31.header.title') };

const PATH = '/support';
const TABS = ['awaiting_staff', 'waiting_on_requester', 'resolved', 'all'] as const;
type Tab = (typeof TABS)[number];

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor, view } = await requireActor(PATH);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(PATH)}`);
  const sp = await searchParams;
  const statusParam = typeof sp['status'] === 'string' ? sp['status'] : 'awaiting_staff';
  const status: Tab = (TABS as readonly string[]).includes(statusParam) ? (statusParam as Tab) : 'awaiting_staff';
  const mine = sp['mine'] === '1';
  const team = typeof sp['team'] === 'string' ? sp['team'] : null;

  const [queueResult, healthResult] = await Promise.all([
    runQuery(GetSupportQueue, actor, { status, mine, ...(team === null ? {} : { team }) }),
    // The health figures read 24's reporting views, and `support.rv_ticket_first_reply` is granted to `app_system`
    // only, so under a staff actor the read raises rather than returning a Result. The desk IS the queue: a panel
    // that cannot be read degrades to its honest empty state and never takes the page down (24 §4.1 item 2).
    runQuery(GetSupportHealth, actor, {}).catch(() => null),
  ]);
  const queue = queueResult.ok ? queueResult.value : null;
  const health = healthResult !== null && healthResult.ok ? healthResult.value : null;
  const loadRef = queueResult.ok ? null : await errorReference(queueResult.error, actor.correlationId, 'A-31');
  const title = t('A-31.header.title');

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/">
      <PageHeader title={title} lede={t('A-31.header.lede')} />

      {!queueResult.ok ? <Banner tone="notice">{errorText(queueResult.error.code, loadRef)}</Banner> : null}

      {queue !== null ? (
        <Banner tone={queueTone(queue.counts)}>
          {t('A-31.counts', { awaiting: queue.counts.awaitingStaff, overdue: queue.counts.overdue, waiting: queue.counts.waitingOnRequester })}
        </Banner>
      ) : null}

      <TabNav
        label={title}
        items={[
          ...TABS.map((tab) => ({ href: `${PATH}?status=${tab}${mine ? '&mine=1' : ''}`, label: tDynamic(`A-31.tabs.${tab}`, 'A-31.queue'), current: tab === status })),
          { href: `${PATH}?status=${status}&mine=1`, label: t('A-31.tabs.mine'), current: mine },
        ]}
      />

      <Card title={t('A-31.queue')} headingLevel={2}>
        {queue === null || queue.tickets.length === 0 ? (
          <EmptyState title={t('A-31.queue.empty')}>{t('A-31.queue.emptyBody')}</EmptyState>
        ) : (
          <Table caption={t('A-31.queue')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('E-54.col.ref')}</Th>
                <Th>{t('A-31.col.route')}</Th>
                <Th>{t('E-54.col.subject')}</Th>
                <Th>{t('A-31.col.requester')}</Th>
                <Th>{t('A-31.col.team')}</Th>
                <Th>{t('E-54.col.status')}</Th>
                <Th>{t('E-54.col.replyBy')}</Th>
              </tr>
            </thead>
            <tbody>
              {queue.tickets.map((ticket) => (
                <tr key={ticket.id}>
                  <Td>
                    <Link href={`${PATH}/${ticket.ref}`}>{ticket.ref}</Link>
                  </Td>
                  <Td>{routeLabel(ticket.routeKey, ticket.labelKey)}</Td>
                  <Td>{ticket.subject}</Td>
                  <Td>{ticket.requesterLabel}</Td>
                  <Td>{tDynamic(`A-31.team.${ticket.assignedTeam}`, 'A-31.col.team')}</Td>
                  <Td>
                    <TicketStatus ticket={ticket} />
                    {ticket.priority !== null ? <StatusChip tone="neutral">{t(`L-25.priority.${ticket.priority}`)}</StatusChip> : null}
                  </Td>
                  <Td>{slaLine(ticket, actor.timeZone) ?? '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Privacy requests, for the staff who own them (A-32 is the desk). */}
      <Card title={t('A-32.header.title')} headingLevel={2}>
        {queue === null || queue.privacy.length === 0 ? (
          <EmptyState title={t('A-31.privacy.empty')} headingLevel={3} />
        ) : (
          <Table caption={t('A-32.header.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('E-49.requests.col.ref')}</Th>
                <Th>{t('E-49.requests.col.type')}</Th>
                <Th>{t('E-49.requests.status')}</Th>
                <Th>{t('A-32.dueSoon')}</Th>
              </tr>
            </thead>
            <tbody>
              {queue.privacy.map((request) => (
                <tr key={request.id}>
                  <Td>
                    <Link href={`/privacy-requests/${request.ref}`}>{request.ref}</Link>
                  </Td>
                  <Td>{tDynamic(`E-49.requests.type.${request.requestType}`, 'E-49.requests.col.type')}</Td>
                  <Td>{tDynamic(`E-49.requests.state.${request.status}`, 'E-49.requests.status')}</Td>
                  <Td>{formatDate(request.dueAt, { timeZone: actor.timeZone, long: true })}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Health: the figures as computed, including the ones that look bad. */}
      <Card title={t('A-31.health.title')} headingLevel={2}>
        {health === null ? (
          <EmptyState title={t('A-31.health.empty')} headingLevel={3} />
        ) : (
          <>
            <p>{t('A-31.health.ai', { generated: health.ai.generated, helpful: health.ai.helpful, sent: health.ai.sentAnyway })}</p>
            <p>{health.ratings.count === 0 ? t('A-31.health.noRatings') : t('A-31.health.ratings', { count: health.ratings.count, average: health.ratings.average ?? 0 })}</p>
            <p>{health.unexplainedBreaches === 0 ? t('A-31.health.allExplained') : t('A-31.health.unexplained', { count: health.unexplainedBreaches })}</p>
            {health.byRoute.length === 0 ? (
              <p>{t('A-31.health.noReplies')}</p>
            ) : (
              <Table caption={t('A-31.health.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('A-31.col.route')}</Th>
                    <Th>{t('A-31.health.firstReplies')}</Th>
                    <Th>{t('A-31.health.met')}</Th>
                    <Th>{t('A-31.health.missed')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {health.byRoute.map((row) => (
                    <tr key={row.routeKey}>
                      <Td>{row.routeKey}</Td>
                      <Td numeric>{row.firstReplies}</Td>
                      <Td numeric>{row.met}</Td>
                      <Td numeric>{row.missed}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
            <p>{t('A-31.health.asOf', { when: dateTime(new Date().toISOString(), actor.timeZone) })}</p>
          </>
        )}
      </Card>
    </OpsSurfaceShell>
  );
}
