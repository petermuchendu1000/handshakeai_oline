'use server';
/**
 * E-48 Server Actions (22 §4.9). Post/redirect/get, so the matrix and quiet hours save without JavaScript
 * (37 §10): the form posts every cell it rendered, the action turns that into one `SetNotificationPreferences`
 * call, and the page re-renders from the query.
 *
 * Locked rights cells are not in the form at all, so nothing here can switch one off; the command refuses it a
 * second time with `COMMS.CHANNEL_LOCKED` (22 §5.1, COM-2).
 */
import { redirect } from 'next/navigation';
import { SetNotificationPreferences, SetQuietHours, CATEGORIES } from '@pantheons/comms';
import type { ActorContext, AppError, Result } from '@pantheons/kernel';
import { requireActor } from '@/server/actor';
import { errorReference, runCommand } from '@/server/composition';

const PATH = '/settings/notifications';
const CHANNELS = ['in_app', 'email', 'sms', 'push'] as const;
type Channel = (typeof CHANNELS)[number];
type Category = (typeof CATEGORIES)[number];
type Digest = 'off' | 'daily' | 'weekly';

const str = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
};

function back(params: Readonly<Record<string, string>>): string {
  const query = new URLSearchParams(params).toString();
  return query ? `${PATH}?${query}` : PATH;
}

async function finish(result: Result<unknown>, actor: ActorContext, notice: string): Promise<never> {
  if (result.ok) redirect(back({ notice }));
  const error = (result as { error: AppError }).error;
  redirect(back({ error: error.code, ref: await errorReference(error, actor.correlationId, 'E-48') }));
}

const isCategory = (value: string): value is Category => (CATEGORIES as readonly string[]).includes(value);
const isChannel = (value: string): value is Channel => (CHANNELS as readonly string[]).includes(value);
const digestOf = (value: string): Digest => (value === 'daily' || value === 'weekly' ? value : 'off');

/**
 * One save for the whole matrix. `offered` lists every editable cell the page rendered as
 * `<category>:<channel>`; `cell` carries the ones the reader left ticked. A cell that was offered and is not
 * ticked is saved as off, which is how a checkbox reports "cleared" without JavaScript.
 */
export async function savePreferencesAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const ticked = new Set(form.getAll('cell').filter((v): v is string => typeof v === 'string'));
  const digests = new Map<string, Digest>();
  for (const category of CATEGORIES) {
    const value = str(form, `digest:${category}`);
    if (value !== '') digests.set(category, digestOf(value));
  }

  const changes: { category: Category; channel: Channel; isEnabled: boolean; digest: Digest }[] = [];
  for (const offered of form.getAll('offered')) {
    if (typeof offered !== 'string') continue;
    const [category, channel] = offered.split(':');
    if (category === undefined || channel === undefined || !isCategory(category) || !isChannel(channel)) continue;
    changes.push({ category, channel, isEnabled: ticked.has(offered), digest: digests.get(category) ?? 'off' });
  }
  if (changes.length === 0) redirect(back({ notice: 'saved' }));

  await finish(await runCommand(SetNotificationPreferences, actor, { changes }), actor, 'saved');
}

export async function saveQuietHoursAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const result = await runCommand(SetQuietHours, actor, {
    isEnabled: form.get('isEnabled') === 'yes',
    startLocal: str(form, 'startLocal') || '22:00',
    endLocal: str(form, 'endLocal') || '07:00',
    timeZone: str(form, 'timeZone') || null,
  });
  await finish(result, actor, 'quiet_hours_saved');
}
