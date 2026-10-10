/**
 * Shared read helpers for Quality's queries (16 §5.2). Queries run in the caller's transaction as the caller (RLS
 * decides rows; app_system reads all for module-to-module calls). They never lock rows (no `for update`).
 */
import { ok, type QueryContext, type Result } from '@pantheons/kernel';
import type { QualityFigure } from '@pantheons/contracts/quality';
import { sha256Hex } from '../domain/crypto';
import { refereeLabel } from '../domain/review';
import { ceilingReferences, methodLabels, type SnapshotRow } from '../infra/measurement';
import { iso, q } from '../infra/sql';

/** Stable pseudonymous Referee label (D-40) per qualification: never a name, never the practitioner id. */
export const labelOf = (qualificationId: string | null): string | null => (qualificationId ? refereeLabel(sha256Hex(`referee|${qualificationId}`)) : null);

export const isStaff = (a: QueryContext['actor']): boolean => a.kind === 'staff';
export const isLab = (a: QueryContext['actor']): boolean => a.kind === 'lab_member' && typeof a.labOrgId === 'string';
export const isPract = (a: QueryContext['actor']): boolean => a.kind === 'practitioner' && typeof a.practitionerId === 'string';

export async function staffCan(ctx: QueryContext, permission: string, labOrgId: string | null = null, fieldId: string | null = null): Promise<boolean> {
  const rows = await q(ctx.tx)<{ ok: boolean }[]>`select coalesce(app.staff_can(${permission}, ${labOrgId}::uuid, ${fieldId}::uuid), false) as ok`;
  return rows[0]?.ok === true;
}

export async function labCan(ctx: QueryContext, labOrgId: string, permission: string, projectId: string | null = null): Promise<boolean> {
  const rows = await q(ctx.tx)<{ ok: boolean }[]>`select coalesce(app.has_lab_permission(${labOrgId}::uuid, ${permission}, ${projectId}::uuid), false) as ok`;
  return rows[0]?.ok === true;
}

/** Number parameter with a documented fallback only where the document names the default (never invented). */
export async function numberParam(ctx: QueryContext, key: string, documentedDefault: number): Promise<number> {
  const r = await ctx.getParameter<unknown>(key, ctx.now);
  return r.ok && typeof r.value.value === 'number' ? r.value.value : documentedDefault;
}

export interface FigureContext {
  readonly methods: Map<string, string>;
  readonly references: Map<string, { label: string; citation: string; statistic: string; valueBps: number }>;
  readonly ceilings: Map<string, { value: number | null; ciLow: number | null; ciHigh: number | null }>;
  /** Lab viewers: cells below this n are suppressed (C20, `quality.lab_min_cell_n`); null for staff. */
  readonly minCellN: number | null;
}

export async function figureContext(ctx: QueryContext, snapshots: readonly SnapshotRow[], minCellN: number | null): Promise<FigureContext> {
  const methods = await methodLabels(ctx.tx);
  const references = new Map((await ceilingReferences(ctx.tx)).map((r) => [r.id, { label: r.label, citation: r.citation, statistic: r.statistic, valueBps: r.valueBps }]));
  const ids = [...new Set(snapshots.map((s) => s.ceilingSnapshotId).filter((x): x is string => x !== null))];
  const ceilings = new Map<string, { value: number | null; ciLow: number | null; ciHigh: number | null }>();
  if (ids.length > 0) {
    const rows = await q(ctx.tx)<{ id: string; value: string | null; ci_low: string | null; ci_high: string | null }[]>`
      select id, value::text, ci_low::text, ci_high::text from quality.agreement_snapshots where id = any(${ids})`;
    const n = (v: string | null): number | null => (v === null ? null : Number(v));
    for (const r of rows) ceilings.set(r.id, { value: n(r.value), ciLow: n(r.ci_low), ciHigh: n(r.ci_high) });
  }
  return { methods, references, ceilings, minCellN };
}

export function toFigure(s: SnapshotRow, f: FigureContext): QualityFigure {
  const suppressed = f.minCellN !== null && s.nUnits < f.minCellN;
  const ceiling = s.ceilingSnapshotId ? f.ceilings.get(s.ceilingSnapshotId) : undefined;
  const ref = s.ceilingReferenceId ? f.references.get(s.ceilingReferenceId) : undefined;
  return {
    snapshotId: s.id,
    metricKind: s.metricKind,
    coefficient: s.coefficient,
    unitKey: s.unitKey,
    value: suppressed ? null : s.value,
    ciLow: suppressed ? null : s.ciLow,
    ciHigh: suppressed ? null : s.ciHigh,
    ciMethod: s.ciMethod,
    confidenceBps: s.confidenceBps,
    nUnits: s.nUnits,
    nRaters: suppressed ? null : s.nRaters,
    nItems: s.nItems,
    reportingState: (suppressed ? 'insufficient_n' : s.reportingState) as QualityFigure['reportingState'],
    prevalenceFlag: s.prevalenceFlag,
    ceilingKind: s.ceilingKind as QualityFigure['ceilingKind'],
    ceilingValue: ceiling?.value ?? (ref ? ref.valueBps / 10000 : null),
    ceilingCiLow: ceiling?.ciLow ?? null,
    ceilingCiHigh: ceiling?.ciHigh ?? null,
    ceilingStatus: suppressed ? null : s.ceilingStatus,
    ceilingReference: ref ?? null,
    targetValue: s.targetValue,
    targetStatus: (suppressed && s.targetStatus !== 'not_set' ? 'inconclusive' : s.targetStatus) as QualityFigure['targetStatus'],
    methodVersion: f.methods.get(s.methodVersionId) ?? 'unknown',
    periodStart: s.periodStart,
    periodEnd: s.periodEnd,
  };
}

export const isoOrNull = (v: unknown): string | null => iso(v as string | Date | null);
export const isoReq = (v: unknown): string => iso(v as string | Date) as string;

export function interval(x: { value: number | null; ciLow: number | null; ciHigh: number | null } | null): { value: number; low: number; high: number } | null {
  if (!x || x.value === null || x.ciLow === null || x.ciHigh === null) return null;
  return { value: x.value, low: x.ciLow, high: x.ciHigh };
}

export const okv = <T>(v: T): Result<T> => ok(v);
