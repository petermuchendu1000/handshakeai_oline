'use server';
/**
 * E-55 Server Actions (22 §5.1). Post/redirect/get so the page works without JavaScript (37 §10): each action
 * re-resolves the actor, runs one command and redirects back to the list with `?notice=` or `?error=CODE&ref=`.
 *
 * "Mark all as read" never touches the `action_needed` group: those items stay pinned until the event that
 * resolves them arrives (22 §3.7, E-55). The page therefore offers no "resolve" control.
 */
import { redirect } from 'next/navigation';
import { MarkAllNotificationsRead, MarkNotificationRead } from '@pantheons/comms';
import type { ActorContext, AppError, Result } from '@pantheons/kernel';
import { requireActor } from '@/server/actor';
import { errorReference, runCommand } from '@/server/composition';

const PATH = '/notifications';

const str = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
};

function back(params: Readonly<Record<string, string>>): string {
  const query = new URLSearchParams(params).toString();
  return query ? `${PATH}?${query}` : PATH;
}

async function finish(result: Result<unknown>, actor: ActorContext, group: string, notice: string): Promise<never> {
  const base = group ? { group } : {};
  if (result.ok) redirect(back({ ...base, notice }));
  const error = (result as { error: AppError }).error;
  redirect(back({ ...base, error: error.code, ref: await errorReference(error, actor.correlationId, 'E-55') }));
}

export async function markNotificationReadAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const result = await runCommand(MarkNotificationRead, actor, { notificationId: str(form, 'notificationId') });
  await finish(result, actor, str(form, 'group'), 'read');
}

/** Groups "Mark all as read" may narrow to; `action_needed` is deliberately not one of them (22 §3.3). */
const MARKABLE = ['pay', 'standing', 'engagements', 'other'] as const;
type MarkableGroup = (typeof MARKABLE)[number];
const markable = (value: string): MarkableGroup | null =>
  (MARKABLE as readonly string[]).includes(value) ? (value as MarkableGroup) : null;

export async function markAllNotificationsReadAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const group = str(form, 'group');
  const result = await runCommand(MarkAllNotificationsRead, actor, { group: markable(group) });
  await finish(result, actor, group, 'all_read');
}
