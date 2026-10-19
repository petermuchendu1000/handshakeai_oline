/**
 * The six figures the M-01 Open Ledger band shows, from the Ledger itself.
 *
 * The band reads `ledger.GetPublicLedger`, the same query M-20 reads, so when the first edition is
 * published the home page carries it with no change here. Until then there is nothing to read, and
 * the band shows what will be counted instead.
 *
 * Two fallbacks, in order, and the order matters:
 *
 *   1. No database, or the query answers `interim`, or the metric is suppressed: no figure.
 *   2. A preview build only (`COMMITMENT_GATES=claimed`, refused in production): the seeded edition
 *      in `content/ledger-edition.json`, which M-20 falls back to as well, so the band and the
 *      page cannot say different things about a figure. It is invented and says so.
 *
 * `runQuery` throws rather than answering when `DATABASE_URL` is unset, so the call is wrapped: a
 * marketing page that cannot reach the database shows the band without figures, it does not 500.
 */
import { GetPublicLedger } from '@pantheons/contracts/ledger';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';
import { previewBuild } from './commitments';
import { edition } from './ledger-preview';

export type BandFigure = {
  /** "$96", "78%", "3 of 11": already formatted, because the Ledger decides its own units. */
  readonly value: string;
  /** What the figure counts, which is what makes the number mean anything. */
  readonly sample: string;
};

export type LedgerBand = {
  readonly figures: Readonly<Record<string, BandFigure>> | undefined;
  /** "Quarter to 30 September 2026", or undefined before the first edition. */
  readonly period: string | undefined;
  /** True when the figures are the seeded ones rather than a published edition. */
  readonly seeded: boolean;
};

/**
 * A figure's value as the band shows it. The Ledger stores money in minor units and shares in basis points,
 * because that is what arithmetic on money and ratios needs; a band row is read by a person.
 */
function shown(value: BandValue, asCountOf: number | undefined): string {
  const n = Number(value.int ?? value.dec ?? '0');
  switch (value.kind) {
    case 'money_minor_per_hour':
    case 'money_minor':
      return `${CURRENCY[value.currency ?? 'USD'] ?? ''}${Math.round(n / 100)}`;
    case 'ratio_bps':
      // "3 of 11" where a count reads better than a share, which is how an appeal outcome is spoken about.
      return asCountOf === undefined
        ? `${Math.round(n / 100)}%`
        : `${Math.round((n / 10000) * asCountOf)} of ${asCountOf}`;
    case 'seconds':
      return `${Math.round(n / 3600)}`;
    default:
      return value.dec ?? value.int ?? '';
  }
}

type BandValue = { kind: string; int?: string | undefined; dec?: string | undefined; currency?: string | undefined };
const CURRENCY: Record<string, string> = { USD: '$', GBP: '£', EUR: '€' };

/** The band's six slots, in the order they appear, against the metric each one reports. */
const SLOTS: readonly { slot: string; key: `LG-${string}` }[] = [
  { slot: '1', key: 'LG-PAY-MED' },
  { slot: '2', key: 'LG-ACTIVE' },
  { slot: '3', key: 'LG-OFFERED' },
  { slot: '4', key: 'LG-QUAL-PAID' },
  { slot: '5', key: 'LG-ONTIME' },
  { slot: '6', key: 'LG-APPEALS' },
];

const anon = (): ActorContext => ({
  kind: 'anonymous',
  userId: null,
  correlationId: crypto.randomUUID(),
  locale: 'en',
  timeZone: 'UTC',
});

export async function ledgerBand(): Promise<LedgerBand> {
  const published = await publishedFigures();
  if (published) return published;
  if (previewBuild()) {
    // The same edition M-20 falls back to, so the band and the page cannot say different things about a figure.
    const figures: Record<string, BandFigure> = {};
    for (const slot of edition.band) {
      const figure = edition.figures.find((f) => f.key === slot.key && f.component === slot.component);
      if (!figure) continue;
      figures[slot.slot] = { value: shown(figure.value, slot.asCountOf), sample: slot.sample };
    }
    return { figures, period: quarterToEnd(edition.period.end), seeded: true };
  }
  return { figures: undefined, period: undefined, seeded: false };
}

/** "2026-09-30" as the band says it: "Quarter to 30 September 2026". */
function quarterToEnd(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const month = d.toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' });
  return `Quarter to ${d.getUTCDate()} ${month} ${d.getUTCFullYear()}`;
}

async function publishedFigures(): Promise<LedgerBand | null> {
  let answer;
  try {
    answer = await runQuery(GetPublicLedger, anon(), {});
  } catch {
    // No database on this build (the static preview has none). The band still renders.
    return null;
  }
  if (!answer.ok || answer.value.state !== 'published') return null;
  const value = answer.value;
  const byKey = new Map(
    [...value.headline.map((h) => h.figure), ...value.groups.flatMap((g) => g.figures)].map((f) => [
      f.key,
      f,
    ]),
  );
  const figures: Record<string, BandFigure> = {};
  for (const { slot, key } of SLOTS) {
    const figure = byKey.get(key);
    // A suppressed figure carries no value and must not be guessed at (LED-6).
    if (!figure || figure.state !== 'live') continue;
    const shown = figure.value?.dec ?? figure.value?.int;
    if (shown === undefined) continue;
    figures[slot] = {
      value: figure.value?.currency ? `${figure.value.currency} ${shown}` : shown,
      sample: figure.n === undefined ? figure.name : `${figure.n} counted`,
    };
  }
  if (Object.keys(figures).length === 0) return null;
  return { figures, period: value.quarter ?? undefined, seeded: false };
}
