'use server';
/**
 * E-53 Server Actions (24 §4.2). Post/redirect/get so the form works without JavaScript (37 §10).
 *
 * The **safety and welfare** route never creates a ticket and never reaches a queue: it calls 25's
 * `OpenWelfareRequest`, which hides the content and alerts the welfare lead under `SLA-WELFARE` (C14, 24 §4.2
 * item 4). `OpenTicket` refuses that route a second time, so neither path can be confused for the other.
 *
 * An AI answer is never in this path: it cannot send a message, cannot route one and cannot stop a clock
 * (24 §4.3 item 6).
 */
import { redirect } from 'next/navigation';
import { OpenWelfareRequest } from '@pantheons/ops';
import { OpenTicket } from '@pantheons/support';
import type { ActorContext, AppError } from '@pantheons/kernel';
import { requireActor } from '@/server/actor';
import { errorReference, runCommand } from '@/server/composition';

const PATH = '/help/contact';
const PRIORITIES = ['p1', 'p2', 'p3', 'p4'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Priority = (typeof PRIORITIES)[number];

const str = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
};

function at(path: string, params: Readonly<Record<string, string>>): string {
  const query = new URLSearchParams(params).toString();
  return query ? `${path}?${query}` : path;
}

async function failTo(error: AppError, actor: ActorContext, params: Readonly<Record<string, string>>): Promise<never> {
  redirect(at(PATH, { ...params, error: error.code, eref: await errorReference(error, actor.correlationId, 'E-53') }));
}

/** The welfare route (C14): straight to a person, no ticket, no AI, no queue. */
export async function openWelfareRequestAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const message = str(form, 'body');
  const result = await runCommand(OpenWelfareRequest, actor, {
    practitionerId: actor.practitionerId as string,
    kind: 'talk_to_someone',
    sourcePageId: 'E-53',
    ...(message === '' ? {} : { message }),
  });
  if (!result.ok) return failTo(result.error, actor, { topic: 'safety_welfare' });
  redirect(at(PATH, { sent: 'welfare', ref: result.value.ref, ...(result.value.dueAt !== null ? { due: result.value.dueAt } : {}) }));
}

export async function openTicketAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const routeKey = str(form, 'routeKey');
  const priority = str(form, 'priority');
  const errorRefCode = str(form, 'errorRefCode');
  const result = await runCommand(OpenTicket, actor, {
    routeKey,
    subject: str(form, 'subject'),
    body: str(form, 'body'),
    originPageId: 'E-53',
    ...((PRIORITIES as readonly string[]).includes(priority) ? { priority: priority as Priority } : {}),
    ...(/^ERR-[0-9A-HJKMNP-TV-Z]{4,6}$/.test(errorRefCode) ? { errorRefCode } : {}),
    links: form
      .getAll('link')
      .filter((v): v is string => typeof v === 'string')
      .slice(0, 5)
      .flatMap((v) => {
        const [kind, target] = v.split('=');
        if (kind === undefined || target === undefined || target === '') return [];
        return [UUID.test(target) ? { kind, id: target } : { kind, ref: target.slice(0, 40) }];
      }),
  });
  if (!result.ok) return failTo(result.error, actor, { topic: routeKey });
  redirect(at(PATH, { sent: 'ticket', ref: result.value.ref, ...(result.value.replyDueAt !== null ? { due: result.value.replyDueAt } : {}) }));
}
