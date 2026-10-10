import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { GetTicket } from '@pantheons/contracts/support';
import { Banner, Breadcrumbs, Button, Card, Field, PageHeader, Select, Textarea, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import '../../../_comms/comms.css';
import { errorText, t, tDynamic } from '../../../_support/messages';
import { runSupportQuery } from '../../../_support/server';
import { TicketContext, TicketStatus, TicketThread, slaLine } from '../../../_support/thread';
import { declineEscalationAction, rateAction, reopenAction, replyAction, resolveAction } from './_actions';

/**
 * E-54 ticket detail, `/help/tickets/:ref` (24 §4.4, §5.2 `GetTicket`).
 *
 * The thread, the SLA state, the context links, and the requester's own controls: reply, mark resolved, reopen
 * while the window is open, and rate once it is resolved. Staff appear by first name and role, never by full
 * name. When an email to the reader bounced, the banner says the reply is being shown here instead (24 §4.11
 * item 2) rather than leaving them wondering.
 */
export const pageId = 'E-54';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-54.header.title') };

const NOTICES: Readonly<Record<string, string>> = {
  replied: 'E-54.notice.replied',
  resolved: 'E-54.notice.resolved',
  reopened: 'E-54.notice.reopened',
  rated: 'E-54.notice.rated',
  declined: 'E-54.notice.declined',
};
const SCORES = ['1', '2', '3', '4', '5'] as const;

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ref } = await params;
  const { actor } = await requireActor(`/help/tickets/${ref}`);
  const sp = await searchParams;
  const notice = typeof sp['notice'] === 'string' ? sp['notice'] : null;
  const errorCode = typeof sp['error'] === 'string' ? sp['error'] : null;
  const errorRef = typeof sp['eref'] === 'string' ? sp['eref'] : null;

  const result = await runSupportQuery(GetTicket, actor, { ref });
  const data = result.ok ? result.value : null;
  const loadRef = result.ok ? null : await errorReference(result.error, actor.correlationId, 'E-54');
  if (result.ok && data === null) notFound();

  const noticeKey = notice !== null ? NOTICES[notice] : undefined;
  const title = data !== null ? data.ticket.subject : t('E-54.header.title');

  return (
    <AppSurfaceShell title={title} currentHref="/help">
      <Breadcrumbs items={[{ href: '/help/tickets', label: t('E-54.header.title') }, { label: data?.ticket.ref ?? ref }]} />
      <PageHeader title={title} lede={data !== null ? `${data.ticket.ref} · ${tDynamic(data.ticket.labelKey, 'E-54.col.topic')}` : ''} />

      {noticeKey !== undefined ? <Banner tone="standing">{tDynamic(noticeKey, 'E-54.notice.replied')}</Banner> : null}
      {errorCode !== null ? <Banner tone="restricted">{errorText(errorCode, errorRef)}</Banner> : null}
      {!result.ok ? <Banner tone="notice">{errorText(result.error.code, loadRef)}</Banner> : null}

      {data === null ? null : (
        <>
          {data.ticket.requesterUnreachable ? <Banner tone="notice">{t('E-54.unreachable')}</Banner> : null}
          {data.ticket.isOverdue ? <Banner tone="review">{slaLine(data.ticket, actor.timeZone)}</Banner> : null}

          <Card title={t('E-54.col.status')} headingLevel={2}>
            <p>
              <TicketStatus ticket={data.ticket} />
            </p>
            {!data.ticket.isOverdue ? <p>{slaLine(data.ticket, actor.timeZone) ?? t('E-54.noTarget')}</p> : null}
            {data.ticket.status === 'resolved' && data.ticket.reopenUntil !== null ? (
              <p>{t('E-54.reopenWindow', { when: formatDate(data.ticket.reopenUntil, { timeZone: actor.timeZone, long: true }) })}</p>
            ) : null}
          </Card>

          <TicketThread data={data} timeZone={actor.timeZone} />
          <TicketContext data={data} />

          {/* An escalation the requester may decline (24 §5.1 RecordEscalationDeclined). */}
          {data.escalations.filter((e) => e.handoffState === 'handed_off').map((escalation) => (
            <Card key={escalation.id} title={t('E-54.escalation.title')} headingLevel={2}>
              <p>{tDynamic(escalation.requesterLabelKey, 'E-54.context.routed')}</p>
              <form action={declineEscalationAction}>
                <input type="hidden" name="ref" value={data.ticket.ref} />
                <input type="hidden" name="escalationId" value={escalation.id} />
                <Button type="submit" variant="tertiary" size="sm">
                  {t('E-54.escalation.decline')}
                </Button>
              </form>
            </Card>
          ))}

          {/* Reply, resolve, reopen. */}
          {data.ticket.status === 'resolved' ? (
            <Card title={t('E-54.reopen')} headingLevel={2}>
              <p>{t('E-54.reopen.body')}</p>
              <form action={reopenAction}>
                <input type="hidden" name="ref" value={data.ticket.ref} />
                <input type="hidden" name="ticketId" value={data.ticket.id} />
                <Button type="submit" variant="secondary">
                  {t('E-54.reopen')}
                </Button>
              </form>
            </Card>
          ) : (
            <Card title={t('E-54.reply')} headingLevel={2}>
              <form action={replyAction}>
                <input type="hidden" name="ref" value={data.ticket.ref} />
                <input type="hidden" name="ticketId" value={data.ticket.id} />
                <Field label={t('E-54.reply.label')} required>
                  <Textarea name="body" required rows={6} maxLength={10000} />
                </Field>
                <Button type="submit">{t('E-54.reply')}</Button>
              </form>
              <form action={resolveAction}>
                <input type="hidden" name="ref" value={data.ticket.ref} />
                <input type="hidden" name="ticketId" value={data.ticket.id} />
                <Button type="submit" variant="tertiary">
                  {t('E-54.resolve')}
                </Button>
              </form>
            </Card>
          )}

          {/* Rating, once and only once per resolution. */}
          {data.ticket.status === 'resolved' && data.rating === null ? (
            <Card title={t('E-54.rate')} headingLevel={2}>
              <form action={rateAction}>
                <input type="hidden" name="ref" value={data.ticket.ref} />
                <input type="hidden" name="ticketId" value={data.ticket.id} />
                <Field label={t('E-54.rate.score')} required>
                  <Select name="score" required options={SCORES.map((s) => ({ value: s, label: s }))} placeholder={t('E-54.rate.choose')} />
                </Field>
                <Field label={t('E-54.rate.comment')} showOptional>
                  <Textarea name="comment" rows={3} maxLength={1000} />
                </Field>
                <Button type="submit" variant="secondary">
                  {t('E-54.rate')}
                </Button>
              </form>
            </Card>
          ) : null}
        </>
      )}
    </AppSurfaceShell>
  );
}
