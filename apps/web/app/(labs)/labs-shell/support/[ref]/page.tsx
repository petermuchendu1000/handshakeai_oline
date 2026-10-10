import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { GetTicket } from '@pantheons/contracts/support';
import { Banner, Breadcrumbs, Button, Card, Field, PageHeader, StatusChip, Textarea } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import '../../../../(app)/app-shell/_comms/comms.css';
import { errorText, t, tDynamic } from '../../../../(app)/app-shell/_support/messages';
import { runSupportQuery } from '../../../../(app)/app-shell/_support/server';
import { TicketContext, TicketStatus, TicketThread, slaLine } from '../../../../(app)/app-shell/_support/thread';
import { replyLabTicketAction, resolveLabTicketAction } from '../_actions';

/**
 * L-25 thread, `/support/:ref` on the labs host (24 §4.6, §5.2 `GetTicket`).
 *
 * The lab's own thread with its priority, its tier target and its SLA state. A lab ticket carries no
 * practitioner identity at all — there is none on the row, and `RevealTicketRequester` is never available for one
 * (24 §4.4 item 2) — so nothing on this page can disclose who worked on anything. A priority a staff member
 * changed shows as an event with its reason, because the lab is told when its promise changed (24 §4.6 item 2).
 */
export const pageId = 'L-25';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-25.header.title') };

const NOTICES: Readonly<Record<string, string>> = {
  opened: 'L-25.notice.opened',
  replied: 'E-54.notice.replied',
  resolved: 'E-54.notice.resolved',
};

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ref } = await params;
  const { actor } = await requireActor(`/support/${ref}`);
  const sp = await searchParams;
  const notice = typeof sp['notice'] === 'string' ? sp['notice'] : null;
  const errorCode = typeof sp['error'] === 'string' ? sp['error'] : null;
  const errorRef = typeof sp['eref'] === 'string' ? sp['eref'] : null;

  const result = await runSupportQuery(GetTicket, actor, { ref });
  const data = result.ok ? result.value : null;
  const loadRef = result.ok ? null : await errorReference(result.error, actor.correlationId, 'L-25');
  if (result.ok && data === null) notFound();

  const noticeKey = notice !== null ? NOTICES[notice] : undefined;
  const title = data !== null ? data.ticket.subject : t('L-25.header.title');

  return (
    <LabSurfaceShell title={title} currentHref="/support">
      <Breadcrumbs items={[{ href: '/support', label: t('L-25.header.title') }, { label: data?.ticket.ref ?? ref }]} />
      <PageHeader title={title} lede={data !== null ? `${data.ticket.ref} · ${tDynamic(data.ticket.labelKey, 'E-54.col.topic')}` : ''} />

      {noticeKey !== undefined ? <Banner tone="standing">{tDynamic(noticeKey, 'L-25.notice.opened')}</Banner> : null}
      {errorCode !== null ? <Banner tone="restricted">{errorText(errorCode, errorRef)}</Banner> : null}
      {!result.ok ? <Banner tone="notice">{errorText(result.error.code, loadRef)}</Banner> : null}

      {data === null ? null : (
        <>
          {data.ticket.isOverdue ? <Banner tone="review">{slaLine(data.ticket, actor.timeZone)}</Banner> : null}

          <Card title={t('E-54.col.status')} headingLevel={2}>
            <p>
              <TicketStatus ticket={data.ticket} />
              {data.ticket.priority !== null ? <StatusChip tone="neutral">{t(`L-25.priority.${data.ticket.priority}`)}</StatusChip> : null}
            </p>
            {!data.ticket.isOverdue ? <p>{slaLine(data.ticket, actor.timeZone) ?? t('E-54.noTarget')}</p> : null}
          </Card>

          <TicketThread data={data} timeZone={actor.timeZone} />
          <TicketContext data={data} />

          {data.ticket.status === 'resolved' ? (
            <Card title={t('E-54.status.resolved')} headingLevel={2}>
              <p>{t('L-25.resolved.body')}</p>
              <Button href="/support" variant="secondary">
                {t('L-25.threads.title')}
              </Button>
            </Card>
          ) : (
            <Card title={t('E-54.reply')} headingLevel={2}>
              <form action={replyLabTicketAction}>
                <input type="hidden" name="ref" value={data.ticket.ref} />
                <input type="hidden" name="ticketId" value={data.ticket.id} />
                <Field label={t('E-54.reply.label')} required>
                  <Textarea name="body" required rows={6} maxLength={10000} />
                </Field>
                <Button type="submit">{t('E-54.reply')}</Button>
              </form>
              <form action={resolveLabTicketAction}>
                <input type="hidden" name="ref" value={data.ticket.ref} />
                <input type="hidden" name="ticketId" value={data.ticket.id} />
                <Button type="submit" variant="tertiary">
                  {t('E-54.resolve')}
                </Button>
              </form>
            </Card>
          )}
        </>
      )}
    </LabSurfaceShell>
  );
}
