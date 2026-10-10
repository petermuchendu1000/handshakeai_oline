import type { Metadata } from 'next';
import Link from 'next/link';
import { ListTickets } from '@pantheons/contracts/support';
import { Banner, Button, Card, EmptyState, PageHeader, TabNav, Table, Td, Th } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import '../../_comms/comms.css';
import { dateTime } from '../../_support/format';
import { errorText, t, tDynamic } from '../../_support/messages';
import { runSupportQuery } from '../../_support/server';
import { TicketStatus, slaLine } from '../../_support/thread';

/**
 * E-54 Support tickets list, `/help/tickets` (24 §5.2 `ListTickets`).
 *
 * One row per issue with the columns the blueprint names: reference, topic, subject, status, last update and the
 * reply-by instant. Status says "Waiting on you" when that is true, and an overdue ticket says so and names the
 * role it escalated to — the SLA is shown per ticket, honestly, whether or not it was met (24 §4.7 item 2).
 */
export const pageId = 'E-54';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-54.header.title') };

const TABS = ['all', 'open', 'waiting_on_requester', 'resolved'] as const;
type Tab = (typeof TABS)[number];

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor('/help/tickets');
  const sp = await searchParams;
  const statusParam = typeof sp['status'] === 'string' ? sp['status'] : 'all';
  const status: Tab = (TABS as readonly string[]).includes(statusParam) ? (statusParam as Tab) : 'all';

  const result = await runSupportQuery(ListTickets, actor, { status });
  const tickets = result.ok ? result.value.tickets : [];
  const loadRef = result.ok ? null : await errorReference(result.error, actor.correlationId, 'E-54');
  const title = t('E-54.header.title');

  return (
    <AppSurfaceShell title={title} currentHref="/help">
      <PageHeader title={title} lede={t('E-54.header.lede')} />

      {!result.ok ? <Banner tone="notice">{errorText(result.error.code, loadRef)}</Banner> : null}

      <TabNav
        label={title}
        items={TABS.map((tab) => ({ href: `/help/tickets?status=${tab}`, label: tDynamic(`E-54.tabs.${tab}`, 'E-54.col.status'), current: tab === status }))}
      />

      <Card title={tDynamic(`E-54.tabs.${status}`, 'E-54.col.status')} headingLevel={2}>
        {tickets.length === 0 ? (
          <EmptyState title={t('E-54.empty')} action={<Button href="/help/contact">{t('E-53.header.title')}</Button>} />
        ) : (
          <Table caption={title} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('E-54.col.ref')}</Th>
                <Th>{t('E-54.col.topic')}</Th>
                <Th>{t('E-54.col.subject')}</Th>
                <Th>{t('E-54.col.status')}</Th>
                <Th>{t('E-54.col.updated')}</Th>
                <Th>{t('E-54.col.replyBy')}</Th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((ticket) => (
                <tr key={ticket.id}>
                  <Td>
                    <Link href={`/help/tickets/${ticket.ref}`}>{ticket.ref}</Link>
                  </Td>
                  <Td>{tDynamic(ticket.labelKey, 'E-54.col.topic')}</Td>
                  <Td>{ticket.subject}</Td>
                  <Td>
                    <TicketStatus ticket={ticket} />
                  </Td>
                  <Td>{dateTime(ticket.updatedAt, actor.timeZone)}</Td>
                  <Td>
                    {slaLine(ticket, actor.timeZone) ?? '—'}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </AppSurfaceShell>
  );
}
