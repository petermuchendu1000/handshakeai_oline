'use server';
/**
 * E-54 Server Actions (24 §3.1, §5.1). Post/redirect/get so the thread works without JavaScript (37 §10).
 *
 * The requester's own actions only: reply, mark resolved, reopen inside the window, rate, and decline an
 * escalation. Nothing here can change an SLA clock by itself — the commands do that, and only a real staff reply
 * stops one (24 §4.4, I-3).
 */
import { redirect } from 'next/navigation';
import { RateTicket, RecordEscalationDeclined, ReopenTicket, ReplyToTicket, ResolveTicket } from '@pantheons/support';
import type { ActorContext, AppError, Result } from '@pantheons/kernel';
import { requireActor } from '@/server/actor';
import { errorReference, runCommand } from '@/server/composition';

const str = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
};

const path = (ref: string) => `/help/tickets/${encodeURIComponent(ref)}`;

function at(ref: string, params: Readonly<Record<string, string>>): string {
  const query = new URLSearchParams(params).toString();
  return query ? `${path(ref)}?${query}` : path(ref);
}

async function finish(result: Result<unknown>, actor: ActorContext, ref: string, notice: string): Promise<never> {
  if (result.ok) redirect(at(ref, { notice }));
  const error = (result as { error: AppError }).error;
  redirect(at(ref, { error: error.code, eref: await errorReference(error, actor.correlationId, 'E-54') }));
}

export async function replyAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(path(ref));
  const result = await runCommand(ReplyToTicket, actor, { ticketId: str(form, 'ticketId'), body: str(form, 'body'), source: 'app' });
  await finish(result, actor, ref, 'replied');
}

export async function resolveAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(path(ref));
  const result = await runCommand(ResolveTicket, actor, { ticketId: str(form, 'ticketId') });
  await finish(result, actor, ref, 'resolved');
}

export async function reopenAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(path(ref));
  const result = await runCommand(ReopenTicket, actor, { ticketId: str(form, 'ticketId') });
  await finish(result, actor, ref, 'reopened');
}

export async function rateAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(path(ref));
  const score = Number.parseInt(str(form, 'score'), 10);
  if (!Number.isInteger(score) || score < 1 || score > 5) redirect(at(ref, { error: 'SUPPORT.RATING_INVALID' }));
  const comment = str(form, 'comment');
  const result = await runCommand(RateTicket, actor, { ticketId: str(form, 'ticketId'), score, ...(comment === '' ? {} : { comment }) });
  await finish(result, actor, ref, 'rated');
}

export async function declineEscalationAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(path(ref));
  const result = await runCommand(RecordEscalationDeclined, actor, { escalationId: str(form, 'escalationId') });
  await finish(result, actor, ref, 'declined');
}
