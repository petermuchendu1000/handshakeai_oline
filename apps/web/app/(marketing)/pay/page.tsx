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
 */
export const pageId = 'M-10';
export const dynamic = 'force-dynamic';

const page = definePage(json);
const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default async function Page() {
  const sheet = await runQuery(GetPublicPaySheet, anon(), {});
  const data = sheet.ok ? sheet.value : null;
  const cards = data?.method?.cards ?? [];
  const schedule = data?.schedule;

  const postedRates = cards.length > 0 ? (
    <Table caption="Posted rates" captionHidden density="compact">
      <thead><tr><Th>Subject</Th><Th>Rate</Th><Th>Unit</Th></tr></thead>
      <tbody>
        {cards.map((c) => (
          <tr key={c.rateCardId}><Td>{c.paySubject}</Td><Td><MoneyAmount amountMinor={c.rateMinor} currency={c.currency} font="mono" /></Td><Td>{c.rateUnit}</Td></tr>
        ))}
      </tbody>
    </Table>
  ) : null;

  const scheduleSlot = schedule?.cadence ? (
    <p>
      {schedule.cadence} cycles; cutoff on ISO weekday {schedule.cutoffWeekday} at {schedule.cutoffTimeUtc} UTC, paid {schedule.payDayOffsetBusinessDays} business days later.
      {schedule.upcoming.length > 0 ? ` Next pay dates: ${schedule.upcoming.slice(0, 3).map((u) => u.scheduledPayOn).join(', ')}.` : ''}
    </p>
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
