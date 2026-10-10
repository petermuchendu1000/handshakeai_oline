'use server';
/**
 * A-31 Server Actions (24 §4.4, §4.5, §4.7, §5.1). Post/redirect/get, so the desk works without JavaScript.
 *
 * What these actions must not do, and do not:
 *   - **an AI draft never sends itself**. There is no "send the AI draft" action here. A staff reply is written
 *     by the person, and `ReplyToTicket` is what sends it (24 §4.3 item 6).
 *   - **nothing here stops a clock on its own**. Only a public staff reply stops one, inside `ReplyToTicket`; an
 *     internal note deliberately does not (24 §5.1 `AddInternalNote`), and an escalation does not either.
 *   - **revealing who the requester is** is a separate, audited action with a purpose, run on the case page so the
 *     details never travel in a URL.
 */
import { redirect } from 'next/navigation';
import { AddInternalNote, AssignTicket, EscalateTicket, ReplyToTicket, RerouteTicket, ResolveTicket, SetTicketPriority } from '@pantheons/support';
import type { ActorContext, AppError, Result } from '@pantheons/kernel';
import { requireActor } from '@/server/actor';
import { errorReference, runCommand } from '@/server/composition';

const DESK = '/support';
const RESOLUTIONS = ['answered', 'routed', 'duplicate', 'withdrawn', 'spam', 'requester_resolved'] as const;
const PRIORITIES = ['p1', 'p2', 'p3', 'p4'] as const;
const PRIORITY_REASONS = ['impact_reassessed', 'requester_request', 'incident_linked'] as const;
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
type Target = (typeof TARGETS)[number];

const str = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
};

function at(path: string, params: Readonly<Record<string, string>>): string {
  const query = new URLSearchParams(params).toString();
  return query ? `${path}?${query}` : path;
}

const casePath = (ref: string) => `${DESK}/${encodeURIComponent(ref)}`;

async function finish(result: Result<unknown>, actor: ActorContext, path: string, notice: string): Promise<never> {
  if (result.ok) redirect(at(path, { notice }));
  const error = (result as { error: AppError }).error;
  redirect(at(path, { error: error.code, eref: await errorReference(error, actor.correlationId, 'A-31') }));
}

export async function assignToMeAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(casePath(ref));
  const staffMemberId = str(form, 'staffMemberId');
  await finish(
    await runCommand(AssignTicket, actor, { ticketId: str(form, 'ticketId'), ...(staffMemberId === '' ? {} : { staffMemberId }) }),
    actor,
    casePath(ref),
    'assigned',
  );
}

export async function staffReplyAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(casePath(ref));
  await finish(
    await runCommand(ReplyToTicket, actor, {
      ticketId: str(form, 'ticketId'),
      body: str(form, 'body'),
      awaitsRequester: form.get('awaitsRequester') !== 'no',
      source: 'app',
    }),
    actor,
    casePath(ref),
    'replied',
  );
}

export async function internalNoteAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(casePath(ref));
  await finish(await runCommand(AddInternalNote, actor, { ticketId: str(form, 'ticketId'), body: str(form, 'body') }), actor, casePath(ref), 'noted');
}

export async function escalateAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(casePath(ref));
  const target = str(form, 'targetKind');
  if (!(TARGETS as readonly string[]).includes(target)) redirect(at(casePath(ref), { error: 'SUPPORT.ESCALATION_TARGET_NOT_ALLOWED' }));
  await finish(
    await runCommand(EscalateTicket, actor, {
      ticketId: str(form, 'ticketId'),
      targetKind: target as Target,
      note: str(form, 'note'),
      requesterLabelKey: `E-54.escalated.${target}`,
    }),
    actor,
    casePath(ref),
    'escalated',
  );
}

export async function resolveAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(casePath(ref));
  const code = str(form, 'resolutionCode');
  await finish(
    await runCommand(ResolveTicket, actor, {
      ticketId: str(form, 'ticketId'),
      ...((RESOLUTIONS as readonly string[]).includes(code) ? { resolutionCode: code as (typeof RESOLUTIONS)[number] } : {}),
    }),
    actor,
    casePath(ref),
    'resolved',
  );
}

export async function rerouteAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(casePath(ref));
  await finish(
    await runCommand(RerouteTicket, actor, { ticketId: str(form, 'ticketId'), routeKey: str(form, 'routeKey'), reasonCode: str(form, 'reasonCode') || 'route_corrected' }),
    actor,
    casePath(ref),
    'rerouted',
  );
}

export async function setPriorityAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(casePath(ref));
  const priority = str(form, 'priority');
  const reason = str(form, 'reasonCode');
  if (!(PRIORITIES as readonly string[]).includes(priority)) redirect(at(casePath(ref), { error: 'SUPPORT.PRIORITY_REQUIRED' }));
  await finish(
    await runCommand(SetTicketPriority, actor, {
      ticketId: str(form, 'ticketId'),
      priority: priority as (typeof PRIORITIES)[number],
      reasonCode: ((PRIORITY_REASONS as readonly string[]).includes(reason) ? reason : 'impact_reassessed') as (typeof PRIORITY_REASONS)[number],
    }),
    actor,
    casePath(ref),
    'priority_set',
  );
}

/**
 * The reveal itself runs on the case page load with `?reveal=<purpose>`, so the contact details are never put in
 * a redirect URL and nothing personal is held here. A refresh records a fresh, intentional reveal, which is the
 * honest audit trail (precedent: the A-04 desk).
 */
export async function revealRequesterAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  await requireActor(casePath(ref));
  const purpose = str(form, 'purposeCode');
  redirect(at(casePath(ref), { reveal: purpose === '' ? 'support_request' : purpose }));
}
