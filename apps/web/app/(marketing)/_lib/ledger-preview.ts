/**
 * The seeded Open Ledger edition, in the shape `ledger.GetPublicLedger` returns.
 *
 * Two surfaces read a published edition: the M-01 band and M-20 itself. Both call the query. When the query
 * cannot answer, which is every build that has no database and every build before the first real edition is
 * published, they fall back to this, and only in a preview build: `previewBuild()` is false unless
 * `COMMITMENT_GATES=claimed`, and it is refused outright when `ENVIRONMENT=production`.
 *
 * The figures are invented and `content/ledger-edition.json` says so in its first line. What is not invented is
 * the shape: `editionAsQueryAnswer()` builds the contract's own type, and a content test parses it with
 * `GetPublicLedger.output`, so a seed that could not have come from the real query fails the build rather than
 * teaching a reviewer something false about what the page will look like.
 *
 * One file drives both surfaces, so the band and M-20 cannot disagree about what a figure says.
 */
import type { GetPublicLedger } from '@pantheons/contracts/ledger';
import type { z } from 'zod';
import editionJson from '../../../content/ledger-edition.json';
import { LedgerEditionSchema, type LedgerEdition } from '../../../content/schema';
import { previewBuild } from './commitments';

export type PublicLedger = z.output<typeof GetPublicLedger.output>;

export const edition: LedgerEdition = LedgerEditionSchema.parse(editionJson);

/** A stable id per figure. The real one is a row id; this one is derived so it never moves between builds. */
function versionId(key: string, component: string): string {
  return `seed-${key.toLowerCase()}-${component}`;
}

function figureOf(f: LedgerEdition['figures'][number]): PublicLedger['headline'][number]['figure'] {
  return {
    key: f.key as `LG-${string}`,
    slug: f.slug,
    name: f.name,
    component: f.component,
    state: f.state,
    value: f.value,
    n: f.n,
    isForecast: false,
    asOf: edition.publishedAt,
    period: edition.period,
    definition: { versionId: versionId(f.key, f.component), versionNo: 1, plain: f.plain },
    ...(f.target ? { target: f.target } : {}),
    firstPublicationQuarter: edition.quarter,
    href: `/ledger/${f.slug}`,
  };
}

/** The seeded edition as the query would have answered it, or null outside a preview build. */
export function previewLedger(): PublicLedger | null {
  if (!previewBuild()) return null;
  return editionAsQueryAnswer();
}

export function editionAsQueryAnswer(): PublicLedger {
  const byKey = (key: string) => edition.figures.filter((f) => f.key === key);
  return {
    state: 'published',
    quarter: edition.quarter,
    revisionNo: edition.revisionNo,
    publishedAt: edition.publishedAt,
    auditStatus: edition.auditStatus,
    auditorName: edition.auditorName,
    methodVersionNo: edition.methodVersionNo,
    citation: edition.citation,
    artifacts: edition.artifacts,
    // The headline carries one figure a metric: its primary component, which is the first one declared.
    headline: edition.headline.map((key) => {
      const first = byKey(key)[0];
      if (!first) throw new Error(`seeded edition names ${key} in the headline and has no figure for it`);
      return { figure: figureOf(first), changeVsPrevious: edition.changeVsPrevious[key] ?? null };
    }),
    groups: edition.groups.map((g) => ({
      groupKey: g.groupKey,
      figures: g.metrics.flatMap((key) => byKey(key).map(figureOf)),
    })),
    shortfalls: edition.shortfalls.map((s) => ({ metricKey: s.metricKey, bodyMd: s.bodyMd, whatChanges: s.whatChanges })),
    restatements: edition.restatements.map((r) => ({ metricKey: r.metricKey, quarter: r.quarter, revisionNo: r.revisionNo, reason: r.reason })),
    previousQuarters: edition.previousQuarters,
  };
}

/**
 * The quarter's on-time pay-run share, for S-12's pay-run panel, or null outside a preview build.
 *
 * The panel is otherwise blank because C5 is not claimable, and a share of runs paid on time is exactly the
 * kind of claim the gate exists to hold back. In a preview build the register reports every commitment claimed,
 * so the panel shows the figure the seeded edition published, from the same figure M-20 prints.
 */
export function payRunsOnTime(): { share: string; n: string } | null {
  if (!previewBuild()) return null;
  const figure = edition.figures.find((f) => f.key === 'LG-ONTIME');
  if (figure === undefined || figure.value.int === undefined) return null;
  const percent = Number(figure.value.int) / 100;
  return { share: `${percent.toFixed(2).replace(/\.?0+$/, '')}%`, n: String(figure.n) };
}
