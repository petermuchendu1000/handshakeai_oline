/**
 * Channel choice, quiet hours, digests and retry schedules (22 §3.2, §4.1 step 4, §4.4, §4.9). Pure.
 */
import { isRightsType, type CatalogueType, type Channel, type PriorityClass } from './catalogue';

export interface PreferenceCell {
  readonly category: string;
  readonly channel: Channel;
  readonly isEnabled: boolean;
  readonly digest: 'off' | 'daily' | 'weekly';
  readonly projectId: string | null;
}

/**
 * Channel set = allowed ∩ (enabled preferences ∪ locked) (22 §4.1 step 4). A missing preference row means the type's
 * default. Rights types always include in-app and email (COM-2). Channels whose flag is off are dropped (S-29 v1).
 */
export function chooseChannels(
  type: Pick<CatalogueType, 'allowedChannels' | 'defaultChannels' | 'lockedChannels' | 'category' | 'commitments'>,
  preferences: readonly PreferenceCell[],
  available: Readonly<Record<Channel, boolean>>,
  projectId: string | null = null,
): Channel[] {
  const out: Channel[] = [];
  for (const channel of type.allowedChannels) {
    if (!available[channel]) continue;
    const locked = type.lockedChannels.includes(channel) || (isRightsType(type) && (channel === 'in_app' || channel === 'email'));
    if (locked) {
      out.push(channel);
      continue;
    }
    const cell =
      preferences.find((p) => p.category === type.category && p.channel === channel && p.projectId === projectId) ??
      preferences.find((p) => p.category === type.category && p.channel === channel && p.projectId === null);
    const enabled = cell ? cell.isEnabled : type.defaultChannels.includes(channel);
    if (enabled) out.push(channel);
  }
  return out;
}

/** Whether a cell can be switched off on E-48 (false for rights cells, COMMS.CHANNEL_LOCKED). */
export function isLockedCell(types: readonly Pick<CatalogueType, 'category' | 'lockedChannels' | 'status'>[], category: string, channel: Channel): boolean {
  return types.some((t) => t.status === 'active' && t.category === category && t.lockedChannels.includes(channel));
}

export interface QuietHours {
  readonly isEnabled: boolean;
  /** `HH:MM` local. */
  readonly startLocal: string;
  readonly endLocal: string;
  readonly timeZone: string;
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** Local wall-clock minutes of an instant in an IANA zone (DST handled by Intl at send time, 22 §4.9 item 4). */
export function localMinutes(at: string, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at));
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return h * 60 + m;
}

export function isInQuietHours(at: string, q: QuietHours): boolean {
  if (!q.isEnabled) return false;
  const now = localMinutes(at, q.timeZone);
  const start = minutesOf(q.startLocal);
  const end = minutesOf(q.endLocal);
  if (start === end) return false;
  return start < end ? now >= start && now < end : now >= start || now < end;
}

/** The instant quiet hours end (the deferral's `scheduled_for`). */
export function quietHoursEnd(at: string, q: QuietHours): string {
  const now = localMinutes(at, q.timeZone);
  const end = minutesOf(q.endLocal);
  let delta = end - now;
  if (delta <= 0) delta += 24 * 60;
  const t = Date.parse(at) + delta * 60_000;
  // Align to the whole minute.
  return new Date(Math.floor(t / 60_000) * 60_000).toISOString();
}

/** Next UTC day start (budget deferral, 22 §4.4). */
export function nextUtcDayStart(at: string): string {
  const d = new Date(at);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString();
}

/** Next UTC month start. */
export function nextUtcMonthStart(at: string): string {
  const d = new Date(at);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString();
}

/** Retry backoff after a retryable provider error: 1, 5, 15, 60 minutes (22 §3.2). */
export const SEND_BACKOFF_MINUTES: readonly number[] = [1, 5, 15, 60];

export function sendRetryAt(at: string, attemptCount: number): string {
  const minutes = SEND_BACKOFF_MINUTES[Math.min(Math.max(attemptCount - 1, 0), SEND_BACKOFF_MINUTES.length - 1)] ?? 60;
  return new Date(Date.parse(at) + minutes * 60_000).toISOString();
}

/** Classes the budget admits ahead of nudges (22 §4.4). */
export function budgetCapFor(priority: PriorityClass, limit: number, reserve: number, nudgeHeadroom: number): number {
  if (priority === 'p0_auth_security' || priority === 'p1_rights') return limit;
  if (priority === 'p2_transactional') return limit - reserve;
  return limit - reserve - nudgeHeadroom;
}

/** Pure model of the budget function (property-tested against the SQL; COM-7). */
export function admit(used: number, count: number, priority: PriorityClass, limit: number, reserve: number, nudgeHeadroom: number): boolean {
  return used + count <= budgetCapFor(priority, limit, reserve, nudgeHeadroom);
}

/** `<event_id>:<type_key>` by default; nudges and scheduled sends use their own (22 §2.2 `dedupe_key`). */
export function dedupeKey(eventId: string, typeKey: string, override?: string): string {
  return override ?? `${eventId}:${typeKey}`;
}

/** Digest time: the user's local 07:30 (22 §7 `comms.send_digests`). True when that time fell in the hour before `at`. */
export function digestDueInLastHour(at: string, timeZone: string, localTime = '07:30'): boolean {
  const now = localMinutes(at, timeZone);
  const target = minutesOf(localTime);
  const diff = (now - target + 24 * 60) % (24 * 60);
  return diff < 60;
}

/** The in-app shell a recipient kind sees (E-55, `audience_host`). */
export function audienceHostFor(recipientKind: 'practitioner' | 'lab_member' | 'staff' | 'visitor'): 'app' | 'labs' | 'ops' {
  return recipientKind === 'lab_member' ? 'labs' : recipientKind === 'staff' ? 'ops' : 'app';
}

/** E-55 tone (never red unless a restriction is in force). */
export function toneFor(type: Pick<CatalogueType, 'category' | 'isActionNeeded' | 'key'>): 'standing' | 'notice' | 'review' | 'restricted' | 'neutral' {
  if (type.key === 'standing.restriction_imposed') return 'restricted';
  if (type.category === 'standing') return 'review';
  if (type.isActionNeeded) return 'notice';
  if (type.category === 'pay') return 'standing';
  return 'neutral';
}
