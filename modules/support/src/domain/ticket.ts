/**
 * Ticket rules (24 §3.1, §3.3, §3.4, §4.5): pure functions the commands use; the database triggers hold the same
 * transitions as a second line (tickets__status_transition).
 */
export type TicketStatus = 'open' | 'waiting_on_requester' | 'resolved' | 'reopened';
export type ResolutionCode = 'answered' | 'routed' | 'duplicate' | 'no_response' | 'withdrawn' | 'spam' | 'requester_resolved';
export type EscalationTarget =
  | 'pay_query' | 'standing_advocate' | 'standing_pages' | 'ts_signal' | 'welfare_request' | 'account_recovery' | 'lab_issue'
  | 'security_incident' | 'privacy_request' | 'content_fix' | 'finance_review' | 'delivery_lead';

const TRANSITIONS: ReadonlySet<string> = new Set([
  'open>waiting_on_requester', 'open>resolved', 'waiting_on_requester>open', 'waiting_on_requester>resolved',
  'resolved>reopened', 'reopened>waiting_on_requester', 'reopened>resolved',
]);

export function canTransition(from: TicketStatus, to: TicketStatus): boolean {
  return from === to || TRANSITIONS.has(`${from}>${to}`);
}

export function isAwaitingStaff(status: TicketStatus): boolean {
  return status === 'open' || status === 'reopened';
}

/** What a public reply does to the status and the clock (24 §3.1, §3.4). */
export interface ReplyPlan {
  readonly statusAfter: TicketStatus;
  readonly stopClock: boolean;
  readonly startClock: boolean;
  readonly reopens: boolean;
  readonly followUp: boolean;
}

export function planReply(input: { status: TicketStatus; author: 'requester' | 'staff'; awaitsRequester: boolean; now: string; reopenUntil: string | null }): ReplyPlan | 'invalid' {
  const { status } = input;
  if (input.author === 'staff') {
    if (status === 'resolved') return 'invalid';
    if (status === 'waiting_on_requester') return { statusAfter: input.awaitsRequester ? 'waiting_on_requester' : 'open', stopClock: false, startClock: !input.awaitsRequester, reopens: false, followUp: false };
    return input.awaitsRequester
      ? { statusAfter: 'waiting_on_requester', stopClock: true, startClock: false, reopens: false, followUp: false }
      : { statusAfter: status, stopClock: true, startClock: true, reopens: false, followUp: false };
  }
  if (status === 'waiting_on_requester') return { statusAfter: 'open', stopClock: false, startClock: true, reopens: false, followUp: false };
  if (status === 'resolved') {
    const inWindow = input.reopenUntil !== null && Date.parse(input.now) < Date.parse(input.reopenUntil);
    return inWindow ? { statusAfter: 'reopened', stopClock: false, startClock: true, reopens: true, followUp: false } : { statusAfter: 'resolved', stopClock: false, startClock: false, reopens: false, followUp: true };
  }
  return { statusAfter: status, stopClock: false, startClock: false, reopens: false, followUp: false };
}

/** Staff resolve guard (24 §3.1): the last public message is from staff, or a code that needs no answer. */
export function canStaffResolve(code: ResolutionCode, lastPublicAuthor: 'requester' | 'staff' | 'ai' | 'system' | null, hasLinkedEscalation: boolean): 'ok' | 'needs_reply' | 'needs_linked_escalation' {
  if (code === 'routed') return hasLinkedEscalation ? 'ok' : 'needs_linked_escalation';
  if (['duplicate', 'spam', 'withdrawn'].includes(code)) return 'ok';
  return lastPublicAuthor === 'staff' ? 'ok' : 'needs_reply';
}

export function reopenUntil(resolvedAt: string, windowDays: number): string {
  return new Date(Date.parse(resolvedAt) + windowDays * 86_400_000).toISOString();
}

/** Allowed escalation targets per route (24 §4.5). */
export function allowedEscalationTargets(routeKey: string, audience: 'practitioner' | 'lab' | 'visitor' | 'system'): readonly EscalationTarget[] {
  const common: EscalationTarget[] = ['privacy_request', 'content_fix'];
  if (audience === 'lab' || routeKey.startsWith('lab_') || routeKey === 'system_webhook_disabled') return [...common, 'lab_issue', 'security_incident', 'delivery_lead', 'finance_review'];
  if (audience === 'visitor') return [...common, 'account_recovery', 'security_incident'];
  const practitioner: EscalationTarget[] = [...common, 'ts_signal', 'welfare_request', 'account_recovery', 'security_incident'];
  switch (routeKey) {
    case 'pay':
      return [...practitioner, 'pay_query', 'finance_review'];
    case 'good_standing':
      return [...practitioner, 'standing_pages', 'standing_advocate'];
    case 'engagement_question':
      return [...practitioner, 'standing_pages', 'standing_advocate', 'delivery_lead'];
    default:
      return [...practitioner, 'pay_query', 'finance_review', 'standing_pages', 'standing_advocate'];
  }
}

export const ESCALATION_MODULE: Readonly<Record<EscalationTarget, string>> = {
  pay_query: 'pay', finance_review: 'support', standing_advocate: 'standing', standing_pages: 'standing', ts_signal: 'ops', welfare_request: 'ops',
  account_recovery: 'iam', lab_issue: 'quality', security_incident: 'platform', privacy_request: 'support', content_fix: 'content', delivery_lead: 'delivery',
};

/** Staff are shown by first name and role (E-54); never a surname. */
export function staffPublicLabel(firstName: string | null, roleLabel: string): string {
  const name = (firstName ?? '').trim().split(/\s+/)[0] ?? '';
  return (name.length > 0 ? `${name} · ${roleLabel}` : roleLabel).slice(0, 80);
}

/** Message excerpt for emails and lists: plain text, collapsed whitespace. */
export function excerpt(body: string, max = 280): string {
  const text = body.replace(/\s+/g, ' ').trim();
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
