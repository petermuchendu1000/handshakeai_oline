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
 *   2. A demo build only (`COMMITMENT_GATES=claimed`, refused in production): the seeded figures
 *      in `content/ledger-seed.json`, which exist so the band can be designed and reviewed with
 *      numbers in it. They are invented and say so.
 *
 * `runQuery` throws rather than answering when `DATABASE_URL` is unset, so the call is wrapped: a
 * marketing page that cannot reach the database shows the band without figures, it does not 500.
 */
import { GetPublicLedger } from '@pantheons/contracts/ledger';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';
import seedJson from '../../../content/ledger-seed.json';
import { demoBuild } from './commitments';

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

const seed = seedJson as {
  period: string;
  figures: Record<string, { value: string; unit: string; sample: string }>;
};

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
  if (demoBuild()) {
    const figures = Object.fromEntries(
      Object.entries(seed.figures).map(([slot, f]) => [slot, { value: f.value, sample: f.sample }]),
    );
    return { figures, period: seed.period, seeded: true };
  }
  return { figures: undefined, period: undefined, seeded: false };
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
