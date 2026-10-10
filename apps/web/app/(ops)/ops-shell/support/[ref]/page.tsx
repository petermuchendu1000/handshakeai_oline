import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { GetTicket } from '@pantheons/contracts/support';
import { Banner, Breadcrumbs, Button, Card, Checkbox, Field, Input, PageHeader, Select, StatusChip, Textarea } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference, runCommand, runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { RevealTicketRequester } from '@pantheons/support';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import '../../../../(app)/app-shell/_comms/comms.css';
import { errorText, routeLabel, t, tDynamic } from '../../../../(app)/app-shell/_support/messages';
import { TicketContext, TicketStatus, TicketThread, slaLine } from '../../../../(app)/app-shell/_support/thread';
import {
  assignToMeAction,
  escalateAction,
  internalNoteAction,
  rerouteAction,
  resolveAction,
  revealRequesterAction,
  setPriorityAction,
  staffReplyAction,
} from '../_actions';

/**
 * A-31 case, `/support/:ref` on the ops host (24 §4.4).
 *
 * The thread with internal notes, the SLA state, and the desk's controls: assign, reply, note, escalate, reroute,
 * set a lab priority and resolve.
 *
 * Three rules are visible in the markup rather than left to the handler:
 *   - **the reply is written by the person.** There is no "send the draft" control. The AI assistant has no
 *     runtime in the app yet; when it is wired, its output lands in this textarea as an editable draft, labelled
 *     and source-cited, and sending it sets `ai_assisted`, which the requester sees as "Drafted with AI help,
 *     reviewed by …" (24 §4.3 item 4).
 *   - **an internal note is not a reply.** Its own form, its own label, and no clock changes (24 §5.1).
 *   - **revealing the requester is a separate, audited act with a purpose**, and it is never offered on a lab
 *     ticket, which carries no practitioner identity at all (24 §4.4 item 2).
 */
export const pageId = 'A-31';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-31.header.title') };

const DESK = '/support';
const RESOLUTIONS = ['answered', 'routed', 'duplicate', 'withdrawn', 'spam'] as const;
const PRIORITIES = ['p1', 'p2', 'p3', 'p4'] as const;
const PURPOSES = ['support_request', 'safety', 'legal_request'] as const;
const TARGETS = [
  'pay_query',
  'standing_advocate',
  'standing_pages',
  'ts_signal',
  'welfare_request',
  'account_recovery',
  'lab_issue',
  'security_incident',
  'privacy_request',
  'content_fix',
  'finance_review',
  'delivery_lead',
] as const;
const NOTICES: Readonly<Record<string, string>> = {
  assigned: 'A-31.notice.assigned',
  replied: 'A-31.notice.replied',
  noted: 'A-31.notice.noted',
  escalated: 'A-31.notice.escalated',
  resolved: 'A-31.notice.resolved',
  rerouted: 'A-31.notice.rerouted',
  priority_set: 'A-31.notice.prioritySet',
};

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ref } = await params;
  const path = `${DESK}/${ref}`;
  const { actor, view } = await requireActor(path);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(path)}`);
  const sp = await searchParams;
  const notice = typeof sp['notice'] === 'string' ? sp['notice'] : null;
  const errorCode = typeof sp['error'] === 'string' ? sp['error'] : null;
  const errorRef = typeof sp['eref'] === 'string' ? sp['eref'] : null;
  const revealParam = typeof sp['reveal'] === 'string' ? sp['reveal'] : null;

  const result = await runQuery(GetTicket, actor, { ref });
  const data = result.ok ? result.value : null;
  const loadRef = result.ok ? null : await errorReference(result.error, actor.correlationId, 'A-31');
  if (result.ok && data === null) notFound();

  // The reveal runs here, not in a redirect, so the contact details never travel in a URL. Each load with
  // `?reveal=` is an intentional, separately audited reveal.
  //
  // This is the one GET on these surfaces that writes, and the house rule it is allowed under is narrow: a GET
  // may write an audit row and nothing else, never domain state, and only behind an authenticated staff session
  // at aal2 (checked above). What would break it is link prefetching: a `<Link>` to this URL that a browser
  // fetches on hover would mint audit rows for reveals nobody performed. There is no such link — the control is a
  // form POST that redirects here — and any future link to `?reveal=` must set `prefetch={false}`.
  const reveal =
    data !== null && revealParam !== null && (PURPOSES as readonly string[]).includes(revealParam)
      ? await runCommand(RevealTicketRequester, actor, { ticketId: data.ticket.id, purposeCode: revealParam as (typeof PURPOSES)[number] })
      : null;

  const noticeKey = notice !== null ? NOTICES[notice] : undefined;
  const title = data !== null ? data.ticket.subject : t('A-31.header.title');
  const isLab = data?.ticket.audience === 'lab';

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/">
      <Breadcrumbs items={[{ href: DESK, label: t('A-31.header.title') }, { label: data?.ticket.ref ?? ref }]} />
      <PageHeader title={title} lede={data !== null ? `${data.ticket.ref} · ${routeLabel(data.ticket.routeKey, data.ticket.labelKey)}` : ''} />

      {noticeKey !== undefined ? <Banner tone="standing">{tDynamic(noticeKey, 'A-31.notice.replied')}</Banner> : null}
      {errorCode !== null ? <Banner tone="restricted">{errorText(errorCode, errorRef)}</Banner> : null}
      {!result.ok ? <Banner tone="notice">{errorText(result.error.code, loadRef)}</Banner> : null}

      {data === null ? null : (
        <div className="pa-support-layout pa-support-layout--rail">
          <div className="pa-support-main">
            <Card title={t('E-54.col.status')} headingLevel={2}>
              <p>
                <TicketStatus ticket={data.ticket} />
                {data.ticket.priority !== null ? <StatusChip tone="neutral">{t(`L-25.priority.${data.ticket.priority}`)}</StatusChip> : null}
                <StatusChip tone="neutral">{tDynamic(`A-31.team.${data.ticket.assignedTeam}`, 'A-31.col.team')}</StatusChip>
              </p>
              <p>{slaLine(data.ticket, actor.timeZone) ?? t('E-54.noTarget')}</p>
              <p>{t('A-31.clockRound', { round: data.ticket.clockRound })}</p>
            </Card>

            <TicketThread data={data} timeZone={actor.timeZone} />
            <TicketContext data={data} />

            {data.ticket.status === 'resolved' ? (
              <Card title={t('E-54.status.resolved')} headingLevel={2}>
                <p>{t('A-31.resolved.body', { code: tDynamic(`A-31.resolution.${data.ticket.resolutionCode ?? 'answered'}`, 'A-31.resolution.answered') })}</p>
              </Card>
            ) : (
              <>
                {/* The reply the person writes. No control here sends anything on its own. */}
                <Card title={t('A-31.reply.title')} headingLevel={2}>
                  <p>{t('A-31.reply.aiNote')}</p>
                  <form action={staffReplyAction}>
                    <input type="hidden" name="ref" value={data.ticket.ref} />
                    <input type="hidden" name="ticketId" value={data.ticket.id} />
                    <Field label={t('A-31.reply.label')} hint={t('A-31.reply.hint')} required>
                      <Textarea name="body" required rows={8} maxLength={10000} />
                    </Field>
                    <Checkbox name="awaitsRequester" value="no" label={t('A-31.reply.noAnswerNeeded')} />
                    <Button type="submit">{t('A-31.reply.send')}</Button>
                  </form>
                </Card>

                {/* An internal note: never sent, never stops a clock. */}
                <Card title={t('A-31.internalNote')} headingLevel={2}>
                  <p>{t('A-31.internalNote.body')}</p>
                  <form action={internalNoteAction}>
                    <input type="hidden" name="ref" value={data.ticket.ref} />
                    <input type="hidden" name="ticketId" value={data.ticket.id} />
                    <Field label={t('A-31.internalNote')} required>
                      <Textarea name="body" required rows={4} maxLength={10000} />
                    </Field>
                    <Button type="submit" variant="secondary">
                      {t('A-31.internalNote.add')}
                    </Button>
                  </form>
                </Card>
              </>
            )}
          </div>

          <aside className="pa-support-main">
            <Card title={t('A-31.assign')} headingLevel={2}>
              <form action={assignToMeAction}>
                <input type="hidden" name="ref" value={data.ticket.ref} />
                <input type="hidden" name="ticketId" value={data.ticket.id} />
                <Button type="submit" variant="secondary">
                  {t('A-31.assign')}
                </Button>
              </form>
              <p>{data.ticket.assigneeStaffId === null ? t('A-31.assign.none') : t('A-31.assign.someone')}</p>
            </Card>

            {/* Requester identity: masked until a purpose is given, and never on a lab ticket. */}
            <Card title={t('A-31.reveal')} headingLevel={2}>
              <p>{data.ticket.requesterLabel}</p>
              {isLab ? (
                <p>{t('A-31.reveal.labNone')}</p>
              ) : reveal !== null && reveal.ok ? (
                <>
                  <Banner tone="notice">{t('A-31.reveal.audited')}</Banner>
                  <p>{reveal.value.email ?? t('A-31.reveal.noEmail')}</p>
                </>
              ) : (
                <>
                  {reveal !== null && !reveal.ok ? <Banner tone="restricted">{errorText(reveal.error.code, null)}</Banner> : null}
                  <form action={revealRequesterAction}>
                    <input type="hidden" name="ref" value={data.ticket.ref} />
                    <Field label={t('A-31.reveal.purpose')} required>
                      <Select name="purposeCode" required options={PURPOSES.map((p) => ({ value: p, label: tDynamic(`A-31.purpose.${p}`, 'A-31.reveal.purpose') }))} />
                    </Field>
                    <Button type="submit" variant="tertiary">
                      {t('A-31.reveal')}
                    </Button>
                  </form>
                </>
              )}
            </Card>

            {data.ticket.status !== 'resolved' ? (
              <>
                <Card title={t('A-31.escalate')} headingLevel={2}>
                  <p>{t('A-31.escalate.body')}</p>
                  <form action={escalateAction}>
                    <input type="hidden" name="ref" value={data.ticket.ref} />
                    <input type="hidden" name="ticketId" value={data.ticket.id} />
                    <Field label={t('A-31.escalate.target')} required>
                      <Select name="targetKind" required options={TARGETS.map((target) => ({ value: target, label: tDynamic(`A-31.target.${target}`, 'A-31.escalate.target') }))} />
                    </Field>
                    <Field label={t('A-31.escalate.note')} showOptional>
                      <Textarea name="note" rows={3} maxLength={4000} />
                    </Field>
                    <Button type="submit" variant="tertiary">
                      {t('A-31.escalate')}
                    </Button>
                  </form>
                </Card>

                <Card title={t('A-31.reroute')} headingLevel={2}>
                  <form action={rerouteAction}>
                    <input type="hidden" name="ref" value={data.ticket.ref} />
                    <input type="hidden" name="ticketId" value={data.ticket.id} />
                    <Field label={t('A-31.reroute.route')} required>
                      <Input name="routeKey" required pattern="[a-z_]+" maxLength={60} />
                    </Field>
                    <Field label={t('A-31.reroute.reason')} required>
                      <Input name="reasonCode" required maxLength={60} defaultValue="route_corrected" />
                    </Field>
                    <Button type="submit" variant="tertiary">
                      {t('A-31.reroute')}
                    </Button>
                  </form>
                </Card>

                {isLab ? (
                  <Card title={t('A-31.priority.title')} headingLevel={2}>
                    <p>{t('A-31.priority.body')}</p>
                    <form action={setPriorityAction}>
                      <input type="hidden" name="ref" value={data.ticket.ref} />
                      <input type="hidden" name="ticketId" value={data.ticket.id} />
                      <Field label={t('L-25.priority')} required>
                        <Select name="priority" required defaultValue={data.ticket.priority ?? 'p3'} options={PRIORITIES.map((p) => ({ value: p, label: t(`L-25.priority.${p}`) }))} />
                      </Field>
                      <Field label={t('A-31.priority.reason')} required>
                        <Select
                          name="reasonCode"
                          required
                          options={['impact_reassessed', 'requester_request', 'incident_linked'].map((reason) => ({
                            value: reason,
                            label: tDynamic(`A-31.priorityReason.${reason}`, 'A-31.priority.reason'),
                          }))}
                        />
                      </Field>
                      <Button type="submit" variant="tertiary">
                        {t('A-31.priority.save')}
                      </Button>
                    </form>
                  </Card>
                ) : null}

                <Card title={t('E-54.resolve')} headingLevel={2}>
                  <form action={resolveAction}>
                    <input type="hidden" name="ref" value={data.ticket.ref} />
                    <input type="hidden" name="ticketId" value={data.ticket.id} />
                    <Field label={t('A-31.resolve.code')} required>
                      <Select name="resolutionCode" required options={RESOLUTIONS.map((code) => ({ value: code, label: tDynamic(`A-31.resolution.${code}`, 'A-31.resolution.answered') }))} />
                    </Field>
                    <Button type="submit" variant="tertiary">
                      {t('E-54.resolve')}
                    </Button>
                  </form>
                </Card>
              </>
            ) : null}
          </aside>
        </div>
      )}
    </OpsSurfaceShell>
  );
}
