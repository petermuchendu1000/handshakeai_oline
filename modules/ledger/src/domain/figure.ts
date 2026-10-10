/**
 * Figure resolution (20 §4.7): from a metric's definition, the audience and the stored row to the `LedgerFigure`
 * contract (@pantheons/contracts/ledger). Pure: the query gathers rows, this decides the state. A suppressed cell never
 * carries a value, n or CI, so the UI cannot leak one (LED-6).
 */
import type { LedgerFigure, LedgerPeriodType } from '@pantheons/contracts/ledger';
import type { ValueKind } from './disclosure';
import { addDays, dayOf } from './periods';

export type FigureAudience = 'public' | 'lab_project' | 'staff';

export interface DefinitionInfo {
  readonly key: string;
  readonly slug: string;
  readonly name: string;
  readonly status: 'draft' | 'live_internal' | 'published' | 'retired';
  readonly firstPublishedQuarter: string | null;
  readonly versionId: string | null;
  readonly versionNo: number | null;
  readonly plain: string;
  readonly isForecast: boolean;
  readonly targetDirection: 'at_least' | 'at_most' | 'equal' | 'none';
  readonly targetComponent: string | null;
  readonly targetValueInt: string | null;
  readonly targetValueDec: string | null;
  readonly components: readonly { key: string; value_kind: ValueKind; is_primary: boolean }[];
}

export interface FigureRow {
  readonly state: 'live' | 'published' | 'suppressed' | 'not_applicable' | 'restated';
  readonly valueKind: ValueKind;
  readonly valueInt: string | null;
  readonly valueDec: string | null;
  readonly currency: string | null;
  readonly ciLow: string | null;
  readonly ciHigh: string | null;
  readonly n: number | null;
  readonly asOf: string;
  readonly periodType: LedgerPeriodType;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly restatement: { id: string; reason: string } | null;
}

export interface FigureInput {
  readonly def: DefinitionInfo | null;
  readonly key: string;
  readonly component: string | undefined;
  readonly audience: FigureAudience;
  readonly row: FigureRow | null;
  /** The k for the audience (shown as "fewer than k"); null when unknown. */
  readonly kThreshold: number | null;
  readonly now: string;
  readonly staleAfterDays: number | null;
  /** The source could not be read (database or computation failure). */
  readonly unavailable?: boolean;
}

export function primaryKey(def: DefinitionInfo): string {
  return (def.components.find((c) => c.is_primary) ?? def.components[0])?.key ?? 'value';
}

const EMPTY_PERIOD = { type: 'quarter' as const, start: '', end: '' };

function target(def: DefinitionInfo, component: string): LedgerFigure['target'] {
  if (def.targetDirection === 'none' || def.targetComponent !== component) return undefined;
  const value = def.targetValueInt ?? def.targetValueDec;
  return value === null ? undefined : { direction: def.targetDirection, value };
}

export function buildFigure(input: FigureInput): LedgerFigure {
  const def = input.def;
  if (!def) {
    return { key: input.key as `LG-${string}`, slug: input.key.toLowerCase(), name: input.key, component: input.component ?? 'value', state: 'unavailable', isForecast: false, period: EMPTY_PERIOD, definition: { versionId: '', versionNo: 0, plain: '' }, href: '/ledger' };
  }
  const component = input.component ?? primaryKey(def);
  const base = {
    key: def.key as `LG-${string}`,
    slug: def.slug,
    name: def.name,
    component,
    isForecast: def.isForecast,
    definition: { versionId: def.versionId ?? '', versionNo: def.versionNo ?? 0, plain: def.plain },
    href: `/ledger/${def.slug}`,
    ...(target(def, component) ? { target: target(def, component)! } : {}),
    ...(def.firstPublishedQuarter ? { firstPublicationQuarter: def.firstPublishedQuarter } : {}),
  };
  const row = input.row;
  const period = row ? { type: row.periodType, start: row.periodStart, end: row.periodEnd } : EMPTY_PERIOD;
  if (def.status === 'retired') return { ...base, state: 'retired', period, ...(row && row.state !== 'suppressed' ? valueOf(row) : {}) };
  if ((def.status === 'draft' || def.status === 'live_internal') && input.audience !== 'staff') return { ...base, state: 'pre_live', period };
  if (input.unavailable) return { ...base, state: 'unavailable', period };
  if (!row) return { ...base, state: input.audience === 'staff' ? 'unavailable' : 'pre_live', period };
  if (row.state === 'suppressed') {
    return { ...base, state: 'suppressed', period, asOf: row.asOf, ...(input.kThreshold !== null && input.kThreshold > 0 ? { kThreshold: input.kThreshold } : {}) };
  }
  if (row.state === 'not_applicable') return { ...base, state: 'not_applicable', period, asOf: row.asOf };
  const stale = input.staleAfterDays !== null && dayOf(row.asOf) < addDays(dayOf(input.now), -input.staleAfterDays);
  const state: LedgerFigure['state'] = stale ? 'stale' : row.state === 'restated' ? 'restated' : row.state;
  return {
    ...base,
    state,
    period,
    asOf: row.asOf,
    ...valueOf(row),
    ...(row.restatement ? { restatement: row.restatement } : {}),
  };
}

function valueOf(row: FigureRow): Pick<LedgerFigure, 'value' | 'ci' | 'n'> {
  return {
    value: {
      kind: row.valueKind,
      ...(row.valueInt !== null ? { int: row.valueInt } : {}),
      ...(row.valueDec !== null ? { dec: row.valueDec } : {}),
      ...(row.currency ? { currency: row.currency } : {}),
    },
    ...(row.ciLow !== null && row.ciHigh !== null ? { ci: { low: row.ciLow, high: row.ciHigh } } : {}),
    ...(row.n !== null ? { n: row.n } : {}),
  };
}

/** Whether a value meets its target (null when no target or no value). */
export function meetsTarget(direction: DefinitionInfo['targetDirection'], targetValue: string | null, value: string | null): boolean | null {
  if (direction === 'none' || targetValue === null || value === null) return null;
  const v = Number(value);
  const t = Number(targetValue);
  if (!Number.isFinite(v) || !Number.isFinite(t)) return null;
  if (direction === 'at_least') return v >= t;
  if (direction === 'at_most') return v <= t;
  return v === t;
}
