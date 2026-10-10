'use server';
/**
 * L-25 Server Actions (24 §4.6). Post/redirect/get, so the request form and the thread work without JavaScript.
 *
 * A lab request names a category and a priority; the priority chooses the tier clock, so it is required and the
 * form states what each level means (24 §4.6 item 2). Nothing here can name a practitioner: the lab's own
 * wording goes into the ticket, and a request about one person is converted by staff with `EscalateTicket`
 * (C20, AP12, 24 §4.6 item 4).
 */
import { redirect } from 'next/navigation';
import { OpenTicket, ReplyToTicket, ResolveTicket, SetSharedChannel } from '@pantheons/support';
import type { ActorContext, AppError, Result } from '@pantheons/kernel';
import { requireActor } from '@/server/actor';
import { errorReference, runCommand } from '@/server/composition';

const PATH = '/support';
const PRIORITIES = ['p1', 'p2', 'p3', 'p4'] as const;
type Priority = (typeof PRIORITIES)[number];

const str = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
};

function at(path: string, params: Readonly<Record<string, string>>): string {
  const query = new URLSearchParams(params).toString();
  return query ? `${path}?${query}` : path;
}

async function finish(result: Result<unknown>, actor: ActorContext, path: string, params: Readonly<Record<string, string>>): Promise<never> {
  if (result.ok) redirect(at(path, params));
  const error = (result as { error: AppError }).error;
  redirect(at(path, { error: error.code, eref: await errorReference(error, actor.correlationId, 'L-25') }));
}

export async function openLabTicketAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const priority = str(form, 'priority');
  const projectId = str(form, 'projectId');
  const result = await runCommand(OpenTicket, actor, {
    routeKey: str(form, 'routeKey'),
    subject: str(form, 'subject'),
    body: str(form, 'body'),
    originPageId: 'L-25',
    ...((PRIORITIES as readonly string[]).includes(priority) ? { priority: priority as Priority } : {}),
    ...(projectId === '' ? {} : { projectId }),
  });
  if (!result.ok) return finish(result, actor, PATH, {});
  redirect(at(`${PATH}/${encodeURIComponent(result.value.ref)}`, { notice: 'opened' }));
}

export async function replyLabTicketAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(`${PATH}/${ref}`);
  const result = await runCommand(ReplyToTicket, actor, { ticketId: str(form, 'ticketId'), body: str(form, 'body'), source: 'app' });
  await finish(result, actor, `${PATH}/${encodeURIComponent(ref)}`, { notice: 'replied' });
}

export async function resolveLabTicketAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(`${PATH}/${ref}`);
  const result = await runCommand(ResolveTicket, actor, { ticketId: str(form, 'ticketId') });
  await finish(result, actor, `${PATH}/${encodeURIComponent(ref)}`, { notice: 'resolved' });
}

/** A shared Slack or Teams channel is opt-in and needs the warning acknowledged (24 §4.6 item 5). */
export async function setSharedChannelAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const kind = str(form, 'kind');
  const label = str(form, 'label');
  const result = await runCommand(SetSharedChannel, actor, {
    kind: kind === 'slack' || kind === 'teams' ? kind : 'none',
    acknowledged: form.get('acknowledged') === 'yes',
    ...(label === '' ? {} : { label }),
  });
  await finish(result, actor, PATH, { notice: 'channel_saved' });
}
