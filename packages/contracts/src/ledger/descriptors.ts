/**
 * The Ledger figure contract (20 §4.7): what `ledger.GetLedgerFigure` returns and every surface renders through
 * `<LedgerFigure>`. This file is the source of the type; `@pantheons/ui` mirrors it structurally (`LedgerFigureData`)
 * so the UI package stays free of server packages, and a contract test keeps the two assignable.
 *
 * Cross-module callers (23 MDX embeds, 22 templates, 19 ladder, 25 A-27) call the descriptors below through the
 * query registry; module 20 registers the implementations.
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

export const LEDGER_VALUE_KINDS = ['count', 'ratio_bps', 'money_minor', 'money_minor_per_hour', 'seconds', 'days', 'coefficient'] as const;
export type LedgerValueKind = (typeof LEDGER_VALUE_KINDS)[number];

export const LEDGER_FIGURE_STATES = ['live', 'published', 'pre_live', 'suppressed', 'not_applicable', 'restated', 'stale', 'retired', 'unavailable'] as const;
export type LedgerFigureState = (typeof LEDGER_FIGURE_STATES)[number];

export const LEDGER_PERIOD_TYPES = ['rolling_30d', 'week', 'month', 'quarter', 'project_to_date'] as const;
export type LedgerPeriodType = (typeof LEDGER_PERIOD_TYPES)[number];

export const LEDGER_SCOPE_TYPES = ['network', 'field', 'region_group', 'level', 'engagement_length_band', 'panel', 'project', 'lab'] as const;
export type LedgerScopeType = (typeof LEDGER_SCOPE_TYPES)[number];

export const LEDGER_TARGET_DIRECTIONS = ['at_least', 'at_most', 'equal', 'none'] as const;
export type LedgerTargetDirection = (typeof LEDGER_TARGET_DIRECTIONS)[number];

/** `LG-*` metric keys (20 §2.3, Q-2). */
export const ledgerMetricKeySchema = z.string().regex(/^LG-[A-Z0-9]+(-[A-Z0-9]+)*$/) as unknown as z.ZodType<`LG-${string}`, string>;

const decimalString = z.string().regex(/^-?\d+(\.\d+)?$/);

/** A figure's reporting period (20 §4.7): the type and the inclusive bounds every figure and report carries. */
export const periodView = z.object({ type: z.enum(LEDGER_PERIOD_TYPES), start: z.string(), end: z.string() });

export const ledgerFigureSchema = z.object({
  key: ledgerMetricKeySchema,
  slug: z.string().min(1),
  name: z.string().min(1),
  component: z.string().min(1),
  state: z.enum(LEDGER_FIGURE_STATES),
  value: z
    .object({
      kind: z.enum(LEDGER_VALUE_KINDS),
      int: z.string().regex(/^-?\d+$/).optional(),
      dec: decimalString.optional(),
      currency: z.string().regex(/^[A-Z]{3}$/).optional(),
    })
    .optional(),
  /**
   * `confidenceBps` is the interval's confidence level in basis points (9000 = 90%). Optional, and absent it
   * is not assumed: a figure that does not say its level is shown as a plain "CI low–high" rather than
   * captioned 95%, because asserting a level the producer did not state would misdescribe the number.
   */
  ci: z.object({ low: decimalString, high: decimalString, confidenceBps: z.number().int().positive().optional() }).optional(),
  n: z.number().int().nonnegative().optional(),
  /** Shown as "fewer than k" when suppressed. */
  kThreshold: z.number().int().positive().optional(),
  isForecast: z.boolean(),
  /** ISO instant. */
  asOf: z.string().optional(),
  period: periodView,
  definition: z.object({ versionId: z.string(), versionNo: z.number().int().nonnegative(), plain: z.string() }),
  target: z.object({ direction: z.enum(LEDGER_TARGET_DIRECTIONS), value: z.string() }).optional(),
  firstPublicationQuarter: z.string().regex(/^\d{4}-Q[1-4]$/).optional(),
  restatement: z.object({ id: z.string(), reason: z.string() }).optional(),
  /** `/ledger/<slug>` (M-21). */
  href: z.string(),
});

/** The figure contract (20 §4.7 `LedgerFigure`). The query never carries a value for a suppressed cell. */
export type LedgerFigure = z.infer<typeof ledgerFigureSchema>;

/** One figure request: metric, breakdown cell, period and component. Audience comes from the actor and host. */
export const ledgerFigureRequestSchema = z.object({
  key: ledgerMetricKeySchema,
  scopeType: z.enum(LEDGER_SCOPE_TYPES).default('network'),
  scopeKey: z.string().min(1).default('all'),
  periodType: z.enum(LEDGER_PERIOD_TYPES).optional(),
  component: z.string().min(1).optional(),
  /** Lab audience only: the project whose figures to read (tenant from the actor). */
  projectId: z.uuid().optional(),
});
export type LedgerFigureRequest = z.input<typeof ledgerFigureRequestSchema>;

export const GetLedgerFigure = queryDescriptor({
  name: 'ledger.GetLedgerFigure',
  input: ledgerFigureRequestSchema,
  output: ledgerFigureSchema,
});

export const GetLedgerFigures = queryDescriptor({
  name: 'ledger.GetLedgerFigures',
  input: z.object({ figures: z.array(ledgerFigureRequestSchema).min(1).max(60) }),
  output: z.array(ledgerFigureSchema),
});

/** A-01 / A-27 commitment health tile (20 §5.2): rolling 30 days with target, n, as-of and an 8-week sparkline. */
export const commitmentHealthTileSchema = z.object({
  figure: ledgerFigureSchema,
  commitmentIds: z.array(z.string()),
  /** Weekly checkpoint values, oldest first; null where suppressed or not computed. */
  sparkline: z.array(z.object({ weekStart: z.string(), value: z.string().nullable() })),
  meetsTarget: z.boolean().nullable(),
});
export type CommitmentHealthTile = z.infer<typeof commitmentHealthTileSchema>;

export const GetCommitmentHealthTiles = queryDescriptor({
  name: 'ledger.GetCommitmentHealthTiles',
  input: z.object({}),
  output: z.array(commitmentHealthTileSchema),
});

// ---- Page queries (20 §5.2). Implementations live in module 20; these are the typed descriptors. ----------------

/** M-20 public report. */
export const GetPublicLedger = queryDescriptor({
  name: 'ledger.GetPublicLedger',
  input: z.object({ quarter: z.string().regex(/^\d{4}-Q[1-4]$/).optional() }),
  output: z.object({
    state: z.enum(['published', 'interim']),
    quarter: z.string().nullable(),
    revisionNo: z.number().int().nullable(),
    publishedAt: z.string().nullable(),
    auditStatus: z.enum(['unaudited', 'audited']).nullable(),
    auditorName: z.string().nullable(),
    methodVersionNo: z.number().int().nullable(),
    citation: z.string().nullable(),
    artifacts: z.array(z.object({ kind: z.string(), url: z.string().nullable(), sha256: z.string() })),
    headline: z.array(z.object({ figure: ledgerFigureSchema, changeVsPrevious: z.string().nullable() })),
    groups: z.array(z.object({ groupKey: z.string(), figures: z.array(ledgerFigureSchema) })),
    shortfalls: z.array(z.object({ metricKey: z.string(), bodyMd: z.string(), whatChanges: z.string() })),
    restatements: z.array(z.object({ metricKey: z.string(), quarter: z.string(), revisionNo: z.number().int(), reason: z.string() })),
    previousQuarters: z.array(z.object({ quarter: z.string(), publishedAt: z.string(), revisionNo: z.number().int() })),
  }),
});

export const GetMetricDetail = queryDescriptor({
  name: 'ledger.GetMetricDetail',
  input: z.object({ slugOrKey: z.string().min(1) }),
  output: z
    .object({
      key: z.string(),
      slug: z.string(),
      name: z.string(),
      status: z.string(),
      groupKey: z.string(),
      commitmentIds: z.array(z.string()),
      current: z.object({ versionNo: z.number().int(), plainDefinition: z.string(), numerator: z.string(), denominator: z.string().nullable(), inclusionRules: z.string(), exclusionRules: z.string(), unitLabel: z.string(), methodVersionNo: z.number().int().nullable() }).nullable(),
      history: z.array(z.object({ versionNo: z.number().int(), changeNote: z.string().nullable(), effectiveFromQuarter: z.string(), status: z.string() })),
      quarterly: z.array(z.object({ quarter: z.string(), component: z.string(), state: z.string(), value: z.string().nullable(), n: z.number().int().nullable() })),
      consumers: z.array(z.object({ pageId: z.string(), component: z.string(), surface: z.string() })),
      restatements: z.array(z.object({ quarter: z.string(), revisionNo: z.number().int(), reason: z.string(), cause: z.string() })),
      retiredReason: z.string().nullable(),
      successorSlug: z.string().nullable(),
    })
    .nullable(),
});

const projectFigure = z.object({ figure: ledgerFigureSchema, reconciliation: z.string().nullable() });

export const GetProjectLedger = queryDescriptor({
  name: 'ledger.GetProjectLedger',
  input: z.object({ projectId: z.uuid(), periodType: z.enum(['month', 'quarter', 'project_to_date']).default('quarter'), periodStart: z.string().optional() }),
  output: z.object({
    state: z.enum(['ready', 'not_reporting']),
    reportingStartsOn: z.string().nullable(),
    asOf: z.string().nullable(),
    auditStatus: z.string().nullable(),
    sections: z.array(z.object({ title: z.string(), figures: z.array(projectFigure) })),
  }),
});

export const GetMetricsConsole = queryDescriptor({
  name: 'ledger.GetMetricsConsole',
  input: z.object({ slugOrKey: z.string().optional() }),
  output: z.object({
    metrics: z.array(z.object({ metricId: z.uuid(), key: z.string(), name: z.string(), groupKey: z.string(), status: z.string(), ownerUserId: z.uuid(), currentValue: z.string().nullable(), lastQuarterValue: z.string().nullable(), currentVersionNo: z.number().int().nullable() })),
    detail: z
      .object({
        key: z.string(),
        versions: z.array(z.object({ versionId: z.uuid(), versionNo: z.number().int(), status: z.string(), computationRef: z.string(), querySha256: z.string(), effectiveFromQuarter: z.string(), changeNote: z.string().nullable() })),
        sources: z.array(z.string()),
        latestComputation: z.object({ computationId: z.uuid(), kind: z.string(), status: z.string(), asOf: z.string(), sourceRowCount: z.number().int() }).nullable(),
        dataQuality: z.array(z.object({ checkKey: z.string(), severity: z.string(), result: z.string(), observed: z.string().nullable() })),
        breakdowns: z.array(z.object({ scopeType: z.string(), scopeKey: z.string(), component: z.string(), value: z.string().nullable(), n: z.number().int().nullable(), publicDisclosure: z.string() })),
      })
      .nullable(),
  }),
});

export const GetFreezePanel = queryDescriptor({
  name: 'ledger.GetFreezePanel',
  input: z.object({ quarter: z.string().regex(/^\d{4}-Q[1-4]$/).optional() }),
  output: z
    .object({
      quarter: z.string(),
      status: z.string(),
      settleOn: z.string(),
      dueOn: z.string(),
      checklist: z.object({ allMetricsPresent: z.boolean(), dqBlockingPassed: z.boolean(), breachesExplained: z.boolean(), definitionsNoted: z.boolean(), shortfallsWritten: z.boolean() }),
      missing: z.array(z.string()),
      signoffs: z.array(z.object({ role: z.string(), decision: z.string(), userId: z.uuid(), stale: z.boolean() })),
      snapshotSha256: z.string().nullable(),
      publicSnapshotSha256: z.string().nullable(),
    })
    .nullable(),
});

export const ListPublications = queryDescriptor({
  name: 'ledger.ListPublications',
  input: z.object({}),
  output: z.array(z.object({ quarter: z.string(), publishedAt: z.string().nullable(), revisionNo: z.number().int(), status: z.string() })),
});

export const GetPublicationArtifact = queryDescriptor({
  name: 'ledger.GetPublicationArtifact',
  input: z.object({ quarter: z.string().regex(/^\d{4}-Q[1-4]$/), kind: z.enum(['csv', 'method_pdf', 'snapshot_json', 'signature']), revisionNo: z.number().int().optional() }),
  output: z.object({ url: z.string().nullable(), sha256: z.string(), revisionNo: z.number().int() }).nullable(),
});
