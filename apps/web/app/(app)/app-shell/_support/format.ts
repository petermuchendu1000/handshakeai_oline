/**
 * Absolute dates and times for 24’s pages (00 §7.2; P5: no countdowns). `formatDate` from `@pantheons/ui` gives the
 * date; the time of day is added as "14:32 UTC" in the reader's zone, with the zone always named.
 */
import { formatDate } from '@pantheons/ui';

export function timeOfDay(iso: string, timeZone: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return `${new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone }).format(at)} ${timeZone}`;
}

export function dateTime(iso: string, timeZone: string): string {
  return `${formatDate(iso, { timeZone })} ${timeOfDay(iso, timeZone)}`;
}
