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
  ci: z.object({ low: decimalString, high: decimalString }).optional(),
  n: z.number().int().nonnegative().optional(),
  /** Shown as "fewer than k" when suppressed. */
  kThreshold: z.number().int().positive().optional(),
  isForecast: z.boolean(),
  /** ISO instant. */
  asOf: z.string().optional(),
  period: z.object({ type: z.enum(LEDGER_PERIOD_TYPES), start: z.string(), end: z.string() }),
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
