import type { Metadata } from 'next';
import Link from 'next/link';
import { GetLabSupport } from '@pantheons/contracts/support';
import { Banner, Button, Card, Checkbox, ChoiceGroup, EmptyState, Field, Input, PageHeader, Radio, Select, StatusChip, Table, Td, Textarea, Th } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import '../../../(app)/app-shell/_comms/comms.css';
import { dateTime } from '../../../(app)/app-shell/_support/format';
import { errorText, t, tDynamic } from '../../../(app)/app-shell/_support/messages';
import { runSupportQuery } from '../../../(app)/app-shell/_support/server';
import { TicketStatus, slaLine } from '../../../(app)/app-shell/_support/thread';
import { openLabTicketAction, setSharedChannelAction } from './_actions';

/**
 * L-25 Support and account team, `/support` on the labs host (24 §4.6).
 *
 * A named team with each member's hours, zone and whether they are available now, the deputy when someone is
 * away, the response target for each priority read from its parameter, the tenant's threads, and the request form
 * with the priority definitions beside it.
 *
 * Two things this page will not do. It never shows a practitioner's identity: a research liaison appears by role
 * and pseudonym unless they consented to be named, and a request about one person is routed to the Referee team
 * rather than discussed here (C20, AP12). And it never shows a 24×7 or one-hour out-of-hours promise: the
 * out-of-hours line renders the parameter `support.lab_p1_out_of_hours_target` and nothing else (R-163).
 */
export const pageId = 'L-25';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-25.header.title') };

const PRIORITIES = ['p1', 'p2', 'p3', 'p4'] as const;
const NOTICES: Readonly<Record<string, string>> = { opened: 'L-25.notice.opened', channel_saved: 'L-25.notice.channelSaved' };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor('/support');
  const sp = await searchParams;
  const projectId = typeof sp['project'] === 'string' ? sp['project'] : null;
  const notice = typeof sp['notice'] === 'string' ? sp['notice'] : null;
  const errorCode = typeof sp['error'] === 'string' ? sp['error'] : null;
  const errorRef = typeof sp['eref'] === 'string' ? sp['eref'] : null;

  const result = await runSupportQuery(GetLabSupport, actor, projectId === null ? {} : { projectId });
  const data = result.ok ? result.value : null;
  const loadRef = result.ok ? null : await errorReference(result.error, actor.correlationId, 'L-25');
  const title = t('L-25.header.title');
  const noticeKey = notice !== null ? NOTICES[notice] : undefined;

  /** The target line for one priority: P1 in hours, P2–P4 in business hours, plus the out-of-hours text as given. */
  const targetLine = (priority: string): string | null => {
    const target = data?.targets.find((x) => x.priority === priority);
    if (target === undefined || target.value === null) return null;
    if (priority === 'p1') {
      const inHours = t('L-25.target.p1', { value: target.value });
      return target.outOfHoursText !== null ? `${inHours} ${t('L-25.target.p1OutOfHours', { text: target.outOfHoursText })}` : inHours;
    }
    return t('L-25.target.business', { priority: priority.slice(1), value: target.value });
  };

  return (
    <LabSurfaceShell title={title} currentHref="/support">
      <PageHeader title={title} lede={t('L-25.header.lede')} />

      {noticeKey !== undefined ? <Banner tone="standing">{tDynamic(noticeKey, 'L-25.notice.opened')}</Banner> : null}
      {errorCode !== null ? <Banner tone="restricted">{errorText(errorCode, errorRef)}</Banner> : null}
      {!result.ok ? <Banner tone="notice">{errorText(result.error.code, loadRef)}</Banner> : null}

      {/* The named team. */}
      <Card title={t('L-25.team')} headingLevel={2}>
        {data === null || data.team.length === 0 ? (
          <EmptyState title={t('L-25.team.empty')}>{t('L-25.team.emptyBody')}</EmptyState>
        ) : (
          <ul className="pa-support-grid">
            {data.team.map((member) => (
              <li key={`${member.slot}-${member.displayName}`}>
                <Card title={member.displayName} headingLevel={3}>
                  <p>{tDynamic(`L-25.slot.${member.slot}`, 'L-25.team')}</p>
                  <p>
                    <StatusChip tone={member.availableNow ? 'standing' : 'neutral'}>
                      {member.availableNow ? t('L-25.availableNow') : t('L-25.outsideHours')}
                    </StatusChip>
                    {member.isDeputyCover ? <StatusChip tone="notice">{t('L-25.away')}</StatusChip> : null}
                  </p>
                  <p>{t('L-25.hours', { hours: member.hours, zone: member.timeZone })}</p>
                  <p>{tDynamic(`L-25.channel.${member.preferredChannel}`, 'L-25.team')}</p>
                  {member.bookingUrl !== null ? (
                    <Button href={member.bookingUrl} variant="secondary">
                      {t('L-25.book')}
                    </Button>
                  ) : null}
                </Card>
              </li>
            ))}
          </ul>
        )}
        <p>{t('L-25.team.pseudonymous')}</p>
      </Card>

      {/* Response targets, each from its parameter. */}
      <Card title={t('L-25.targets.title')} headingLevel={2}>
        {data === null || data.targets.length === 0 ? (
          <EmptyState title={t('L-25.targets.empty')} />
        ) : (
          <ul>
            {PRIORITIES.map((priority) => {
              const line = targetLine(priority);
              return (
                <li key={priority}>
                  {t(`L-25.priority.${priority}`)} · {line ?? t('L-25.targets.unset')}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {/* Threads. */}
      <Card title={t('L-25.threads.title')} headingLevel={2}>
        {data === null || data.tickets.length === 0 ? (
          <EmptyState title={t('L-25.threads.empty')} />
        ) : (
          <Table caption={t('L-25.threads.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('E-54.col.ref')}</Th>
                <Th>{t('E-54.col.topic')}</Th>
                <Th>{t('E-54.col.subject')}</Th>
                <Th>{t('L-25.priority')}</Th>
                <Th>{t('E-54.col.status')}</Th>
                <Th>{t('E-54.col.replyBy')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.tickets.map((ticket) => (
                <tr key={ticket.id}>
                  <Td>
                    <Link href={`/support/${ticket.ref}`}>{ticket.ref}</Link>
                  </Td>
                  <Td>{tDynamic(ticket.labelKey, 'E-54.col.topic')}</Td>
                  <Td>{ticket.subject}</Td>
                  <Td>{ticket.priority !== null ? t(`L-25.priority.${ticket.priority}`) : '—'}</Td>
                  <Td>
                    <TicketStatus ticket={ticket} />
                  </Td>
                  <Td>{slaLine(ticket, actor.timeZone) ?? '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* New request. */}
      <Card title={t('L-25.new.title')} headingLevel={2}>
        {data === null || data.categories.length === 0 ? (
          <EmptyState title={t('L-25.new.unavailable')} />
        ) : (
          <form action={openLabTicketAction}>
            {projectId !== null ? <input type="hidden" name="projectId" value={projectId} /> : null}
            <ChoiceGroup legend={t('L-25.new.category')} required>
              {data.categories.map((category) => (
                <Radio key={category.key} name="routeKey" value={category.key} required label={tDynamic(category.labelKey, 'L-25.new.category')} />
              ))}
            </ChoiceGroup>
            <Field label={t('L-25.priority')} hint={t('L-25.new.priorityHint')} required>
              <Select name="priority" required defaultValue="p3" options={PRIORITIES.map((p) => ({ value: p, label: t(`L-25.priority.${p}`) }))} />
            </Field>
            <Field label={t('E-53.subject')} required>
              <Input name="subject" required minLength={3} maxLength={200} />
            </Field>
            <Field label={t('L-25.new.description')} hint={t('L-25.new.descriptionHint')} required>
              <Textarea name="body" required rows={6} maxLength={10000} />
            </Field>
            <Button type="submit">{t('L-25.new.send')}</Button>
          </form>
        )}
      </Card>

      {/* Shared channel: opt-in, with the warning acknowledged in the same form. */}
      <Card title={t('L-25.sharedChannel')} headingLevel={2}>
        <Banner tone="notice">{t('L-25.sharedChannel.warning')}</Banner>
        <p>
          {t('L-25.sharedChannel.current', {
            kind: tDynamic(`L-25.sharedChannel.${data?.sharedChannel.kind ?? 'none'}`, 'L-25.sharedChannel.none'),
          })}
        </p>
        <form action={setSharedChannelAction}>
          <Field label={t('L-25.sharedChannel.kind')}>
            <Select
              name="kind"
              defaultValue={data?.sharedChannel.kind ?? 'none'}
              options={['none', 'slack', 'teams'].map((kind) => ({ value: kind, label: tDynamic(`L-25.sharedChannel.${kind}`, 'L-25.sharedChannel.none') }))}
            />
          </Field>
          <Field label={t('L-25.sharedChannel.label')} showOptional>
            <Input name="label" maxLength={120} defaultValue={data?.sharedChannel.label ?? ''} />
          </Field>
          <Checkbox name="acknowledged" value="yes" label={t('L-25.sharedChannel.ack')} />
          <Button type="submit" variant="secondary">
            {t('L-25.sharedChannel.save')}
          </Button>
        </form>
      </Card>
    </LabSurfaceShell>
  );
}
