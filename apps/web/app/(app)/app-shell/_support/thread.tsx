/**
 * The ticket thread, shared by E-54, L-25 and the A-31 desk (24 §4.4, §5.2 `GetTicket`).
 *
 * Three honesty rules are enforced here, once, rather than in each page:
 *   - a staff reply that was drafted with AI help says so, with the name of the person who reviewed it
 *     (24 §4.3 item 4; A-30's rule that AI-written practitioner replies are labelled);
 *   - an internal note is drawn apart and labelled, so it can never be read as something the requester was sent;
 *   - the SLA line states the absolute reply-by instant or, when it has passed, that it is overdue and which role
 *     it went to (24 §4.7 item 2) — never a countdown (P5).
 */
import type { GetTicket } from '@pantheons/contracts/support';
import { Card, EmptyState, StatusChip } from '@pantheons/ui';
import type { z } from 'zod';
import { dateTime } from './format';
import { t, tDynamic } from './messages';

type Ticket = NonNullable<z.output<typeof GetTicket.output>>;

/** The fields the status chip and the SLA line need; both a list row and the detail satisfy it. */
export interface TicketSlaFacts {
  readonly status: string;
  readonly isOverdue: boolean;
  readonly overdueEscalatedRole: string | null;
  readonly replyDueAt: string | null;
}

export function statusTone(status: string, isOverdue: boolean): 'standing' | 'notice' | 'review' | 'neutral' {
  if (isOverdue) return 'review';
  if (status === 'resolved') return 'standing';
  if (status === 'waiting_on_requester') return 'notice';
  return 'neutral';
}

/** "Reply by <absolute instant>" or the honest overdue line with the role it escalated to. */
export function slaLine(ticket: TicketSlaFacts, timeZone: string): string | null {
  if (ticket.isOverdue) return t('E-54.overdue', { role: tDynamic(`component.support.role.${ticket.overdueEscalatedRole ?? 'support_agent'}`, 'component.support.role.support_agent') });
  if (ticket.replyDueAt === null) return null;
  return t('E-53.replyBy', { when: dateTime(ticket.replyDueAt, timeZone) });
}

export function TicketStatus({ ticket }: { ticket: TicketSlaFacts }) {
  return (
    <StatusChip tone={statusTone(ticket.status, ticket.isOverdue)}>
      {tDynamic(`E-54.status.${ticket.status}`, 'E-54.col.status')}
    </StatusChip>
  );
}

export function TicketThread({ data, timeZone }: { data: Ticket; timeZone: string }) {
  const { messages } = data;
  return (
    <Card title={t('E-54.thread.title')} headingLevel={2}>
      {messages.length === 0 ? (
        <EmptyState title={t('E-54.thread.empty')} headingLevel={3} />
      ) : (
        <ul className="pa-feed">
          {messages.map((message) => {
            const internal = message.visibility !== 'public';
            return (
              <li key={message.id} className={internal ? 'pa-feed__item pa-feed__item--internal' : 'pa-feed__item'}>
                <p className="pa-feed__meta">
                  <span>{message.authorLabel ?? tDynamic(`component.support.author.${message.authorKind}`, 'component.support.author.staff')}</span>
                  <span>{dateTime(message.recordedAt, timeZone)}</span>
                  {internal ? <StatusChip tone="notice">{t('A-31.internalNote')}</StatusChip> : null}
                  {message.aiAssisted ? (
                    <StatusChip tone="review">
                      {t('E-54.aiLabel', { staff: message.authorLabel ?? tDynamic(`component.support.author.${message.authorKind}`, 'component.support.author.staff') })}
                    </StatusChip>
                  ) : null}
                </p>
                <p className="pa-feed__body">{message.body ?? t('E-54.thread.redacted')}</p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** Context links and escalations: pointers, with no content of the linked item. */
export function TicketContext({ data }: { data: Ticket }) {
  if (data.links.length === 0 && data.escalations.length === 0) return null;
  return (
    <Card title={t('E-54.context.title')} headingLevel={2}>
      {data.links.length > 0 ? (
        <p>
          {data.links.map((link) => (
            <StatusChip key={`${link.kind}-${link.id ?? link.ref ?? ''}`} tone="neutral">
              {tDynamic(`E-53.link.${link.kind}`, 'E-54.context.title')} {link.ref ?? ''}
            </StatusChip>
          ))}
        </p>
      ) : null}
      {data.escalations.length > 0 ? (
        <ul>
          {data.escalations.map((escalation) => (
            <li key={escalation.id}>
              {tDynamic(escalation.requesterLabelKey, 'E-54.context.routed')}
              {escalation.resultRef !== null ? ` · ${escalation.resultRef}` : ''}
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
