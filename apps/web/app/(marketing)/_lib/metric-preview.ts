/**
 * The seeded figure detail, in the shape `ledger.GetMetricDetail` returns.
 *
 * Every figure on the site carries a "How this is measured" link, and all of them led to a page that 500ed
 * with no database and, once that was fixed, to "no such figure". In a preview build the page answers from the
 * same seeded edition the Ledger report prints, plus `content/metric-method.json` for the part the edition
 * does not carry: what the figure divides by, and what it leaves out.
 *
 * Only reachable under `COMMITMENT_GATES=claimed`, refused when `ENVIRONMENT=production`.
 *
 * The quarterly rows come from the edition itself rather than being written twice, so the detail page and the
 * report can never disagree about a value.
 */
import type { GetMetricDetail } from '@pantheons/contracts/ledger';
import type { z } from 'zod';
import methodJson from '../../../content/metric-method.json';
import metricsJson from '../../../content/metrics.json';
import { MetricMethodSchema, type MetricMethod } from '../../../content/schema';
import { previewBuild } from './commitments';
import { edition } from './ledger-preview';

export type MetricDetail = NonNullable<z.output<typeof GetMetricDetail.output>>;

export const metricMethod: MetricMethod = MetricMethodSchema.parse(methodJson);

const metricNames = (metricsJson as { metrics: Record<string, { name: string; definition: string }> }).metrics;

/** The figure a slug or a key names, or null when neither matches. */
export function previewMetricDetail(slugOrKey: string): MetricDetail | null {
  if (!previewBuild()) return null;
  const needle = slugOrKey.toLowerCase();
  const figures = edition.figures.filter((f) => f.slug === needle || f.key.toLowerCase() === needle);
  const first = figures[0];
  if (first === undefined) return null;

  const method = metricMethod.methods[first.key];
  const catalogue = metricNames[first.key];
  const group = edition.groups.find((g) => g.metrics.includes(first.key));

  return {
    key: first.key,
    slug: first.slug,
    name: first.name,
    status: 'current',
    groupKey: group?.groupKey ?? 'network',
    commitmentIds: first.commitments.split(',').map((c) => c.trim()).filter((c) => c !== ''),
    current:
      method === undefined
        ? null
        : {
            versionNo: edition.methodVersionNo,
            // The edition's own plain line is what every figure on the site already shows, so the detail page
            // opens with the same sentence rather than a second version of it.
            plainDefinition: catalogue?.definition ?? first.plain,
            numerator: method.numerator,
            denominator: method.denominator,
            inclusionRules: method.inclusionRules,
            exclusionRules: method.exclusionRules,
            unitLabel: method.unitLabel,
            methodVersionNo: edition.methodVersionNo,
          },
    history: [
      {
        versionNo: edition.methodVersionNo,
        changeNote: null,
        effectiveFromQuarter: metricMethod.effectiveFromQuarter,
        status: 'current',
      },
    ],
    quarterly: figures.map((f) => ({
      quarter: edition.quarter,
      component: f.component,
      state: f.state,
      value: f.value.int ?? f.value.dec ?? null,
      n: f.n,
    })),
    consumers: (metricMethod.consumers[first.key] ?? []).map((pageId) => ({
      pageId,
      component: first.component,
      surface: pageId.startsWith('S-') ? 'system' : 'marketing',
    })),
    restatements: edition.restatements
      .filter((r) => r.metricKey === first.key)
      .map((r) => ({ quarter: r.quarter, revisionNo: r.revisionNo, reason: r.reason, cause: 'method_change' })),
    retiredReason: null,
    successorSlug: null,
  };
}

/** Every seeded figure's slug, so the detail pages can be built ahead of time. */
export function previewMetricSlugs(): string[] {
  return [...new Set(edition.figures.map((f) => f.slug))];
}
