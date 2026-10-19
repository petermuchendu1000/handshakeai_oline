import type { Metadata } from 'next';
import { plainText, resolveStrings } from '../_components/text';
import { GetPublicPaySheet } from '@pantheons/contracts/pay';
import { MoneyAmount, Table, Td, Th } from '@pantheons/ui';
import { definePage } from '../../../content/schema';
import json from '../../../content/pages/m-10-pay.json';
import { MetricList } from '../_components/metrics';
import { previewPaySheet } from '../_lib/pay-sheet-preview';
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
const s = resolveStrings(page.strings);
function str(key: string): string {
  return plainText(s[key] ?? '');
}
/** Fill `{name}` placeholders in a catalogue string. */
function fill(key: string, values: Readonly<Record<string, string>>): string {
  return Object.entries(values).reduce((text, [k, v]) => text.replaceAll(`{${k}}`, v), str(key));
}
const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

/** An estimate as a person says it: "45 minutes", "2.5 hours". The card stores seconds. */
function minutes(seconds: number): string {
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} minutes`;
  const hours = mins / 60;
  const shown = Number.isInteger(hours) ? String(hours) : hours.toFixed(1).replace(/\.0$/, '');
  return `${shown} ${hours === 1 ? 'hour' : 'hours'}`;
}

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default async function Page() {
  // `runQuery` throws rather than answering when there is no database to reach, so the page could never
  // reach its own empty state: it 500ed. In a preview build the seeded sheet stands in; otherwise the slots
  // stay empty, which is what this page was always written to do.
  let sheet: Awaited<ReturnType<typeof runQuery<typeof GetPublicPaySheet>>> | null = null;
  try {
    sheet = await runQuery(GetPublicPaySheet, anon(), {});
  } catch {
    sheet = null;
  }
  const data = sheet?.ok ? sheet.value : previewPaySheet();
  const cards = data?.method?.cards ?? [];
  const schedule = data?.schedule;

  // A pay subject and a rate unit are enum values. `rubric_author` and `item` are what the database calls
  // them, not what a practitioner calls them, and the catalogue holds the words (`00` §13).
  const postedRates = cards.length > 0 ? (
    <Table caption={str('rates.caption')} captionHidden density="compact">
      <thead>
        <tr>
          <Th>{str('rates.subject')}</Th>
          <Th>{str('rates.rate')}</Th>
          <Th>{str('rates.unit')}</Th>
          <Th>{str('rates.estimateCol')}</Th>
        </tr>
      </thead>
      <tbody>
        {cards.map((c) => (
          <tr key={c.rateCardId}>
            <Td>{str(`rates.subject.${c.paySubject}`) || c.paySubject}</Td>
            <Td>
              <MoneyAmount amountMinor={c.rateMinor} currency={c.currency} font="mono" />
            </Td>
            <Td>{str(`rates.unit.${c.rateUnit}`) || c.rateUnit}</Td>
            <Td>
              {c.estimateMinSeconds !== null && c.estimateMaxSeconds !== null
                ? fill('rates.estimate', {
                    min: minutes(c.estimateMinSeconds),
                    max: minutes(c.estimateMaxSeconds),
                  })
                : ''}
            </Td>
          </tr>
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
