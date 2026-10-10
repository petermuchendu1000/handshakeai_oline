import type { Metadata } from 'next';
import { GetPublicPaySheet } from '@pantheons/contracts/pay';
import { MoneyAmount, Table, Td, Th } from '@pantheons/ui';
import { definePage } from '../../../content/schema';
import json from '../../../content/pages/m-10-pay.json';
import { MetricList } from '../_components/metrics';
import { StandardPage } from '../_components/sections';
import { MarketingSite } from '../_components/site';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';

/**
 * M-10 Pay sheet and method, `/pay`. Marketing content is static (content/pages/m-10-pay.json); this loader wires the
 * live method data (17 pay.GetPublicPaySheet) into the `posted-rates` and `schedule` slots, so the posted rate cards
 * and the pay schedule are the real published ones (R-100) and never a hand-kept copy. Values come from the published
 * rate method version and the schedule parameters; when no method is published yet the slots stay empty.
 *
 * Every word around those values comes from the catalogue (`00` §13): the loader supplies numbers and dates only,
 * so the page never says anything a practitioner has to decode (an ISO weekday number is not plain English).
 */
export const pageId = 'M-10';
export const dynamic = 'force-dynamic';

const page = definePage(json);
const s = page.strings;
function str(key: string): string {
  return s[key] ?? '';
}
/** Fill `{name}` placeholders in a catalogue string. */
function fill(key: string, values: Readonly<Record<string, string>>): string {
  return Object.entries(values).reduce((text, [k, v]) => text.replaceAll(`{${k}}`, v), str(key));
}
const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default async function Page() {
  const sheet = await runQuery(GetPublicPaySheet, anon(), {});
  const data = sheet.ok ? sheet.value : null;
  const cards = data?.method?.cards ?? [];
  const schedule = data?.schedule;

  const postedRates = cards.length > 0 ? (
    <Table caption={str('rates.caption')} captionHidden density="compact">
      <thead><tr><Th>{str('rates.subject')}</Th><Th>{str('rates.rate')}</Th><Th>{str('rates.unit')}</Th></tr></thead>
      <tbody>
        {cards.map((c) => (
          <tr key={c.rateCardId}><Td>{c.paySubject}</Td><Td><MoneyAmount amountMinor={c.rateMinor} currency={c.currency} font="mono" /></Td><Td>{c.rateUnit}</Td></tr>
        ))}
      </tbody>
    </Table>
  ) : null;

  // Every part of the published schedule is nullable: the sentence is shown only when the whole of it is set,
  // because half a schedule read as a statement would say something we have not decided.
  const cycleLine =
    schedule && schedule.cadence !== null && schedule.cutoffWeekday !== null && schedule.cutoffTimeUtc !== null && schedule.payDayOffsetBusinessDays !== null
      ? fill('schedule.cycle', {
          cadence: schedule.cadence,
          weekday: str(`schedule.weekday.${schedule.cutoffWeekday}`),
          time: schedule.cutoffTimeUtc,
          days: String(schedule.payDayOffsetBusinessDays),
        })
      : null;
  const upcomingLine =
    schedule && schedule.upcoming.length > 0
      ? fill('schedule.upcoming', { dates: schedule.upcoming.slice(0, 3).map((u) => u.scheduledPayOn).join(', ') })
      : null;
  const scheduleSlot = cycleLine !== null || upcomingLine !== null ? (
    <>
      {cycleLine !== null ? <p>{cycleLine}</p> : null}
      {upcomingLine !== null ? <p>{upcomingLine}</p> : null}
    </>
  ) : null;

  return (
    <MarketingSite audience="practitioners" currentHref="/pay">
      <StandardPage
        page={page}
        slots={{
          realised: <MetricList keys={['LG-PAY-MED', 'LG-PAY-RANGE', 'LG-HRS-MED', 'LG-ONTIME', 'LG-QUAL-PAID', 'LG-EST-ACT', 'LG-LATE-COMP']} />,
          ...(postedRates ? { 'posted-rates': postedRates } : {}),
          ...(scheduleSlot ? { schedule: scheduleSlot } : {}),
        }}
      />
    </MarketingSite>
  );
}
