/**
 * `GetLedgerFigure` resolution (20 §4.7): the audience from the actor and host, the metric's definition, and the row
 * (published, lab-audience or staff) built into a `LedgerFigure`. The query never returns a value for a suppressed
 * cell (LED-6). Shared by the single and batch figure queries and the surfaces.
 */
import type { ActorContext } from '@pantheons/kernel';
import type { LedgerFigure, LedgerFigureRequest, LedgerPeriodType } from '@pantheons/contracts/ledger';
import { buildFigure, primaryKey, type DefinitionInfo, type FigureAudience, type FigureRow } from '../domain/figure';
import type { ValueKind } from '../domain/disclosure';
import { kFor, type PrivacyUnit, type VersionPolicy } from '../domain/disclosure';
import type { Instant, QueryContext } from '@pantheons/kernel';
import { listAudienceFigures, latestStaffValue } from '../infra/computations';
import { findDefinitionByKey, findVersion, type VersionRow } from '../infra/registry';
import { latestPublishedCell } from '../infra/publications';
import { optionalCommitmentIntParam, optionalIntParam } from '../commands/_support';

export function audienceOf(actor: ActorContext): FigureAudience {
  if (actor.kind === 'staff') return 'staff';
  if (actor.kind === 'lab_member') return 'lab_project';
  return 'public';
}

function defInfo(def: Awaited<ReturnType<typeof findDefinitionByKey>>, version: VersionRow | null): DefinitionInfo | null {
  if (!def) return null;
  return {
    key: def.key,
    slug: def.slug,
    name: def.name,
    status: def.status,
    firstPublishedQuarter: def.first_published_quarter,
    versionId: version?.id ?? def.current_version_id,
    versionNo: version?.version_no ?? null,
    plain: version?.plain_definition ?? '',
    isForecast: version?.is_forecast ?? false,
    targetDirection: version?.target_direction ?? 'none',
    targetComponent: version?.target_component ?? null,
    targetValueInt: version?.target_value_int ?? null,
    targetValueDec: version?.target_value_dec ?? null,
    components: (version?.components ?? []).map((c) => ({ key: c.key, value_kind: c.value_kind as ValueKind, is_primary: c.is_primary })),
  };
}

function policyOf(v: VersionRow): VersionPolicy {
  return { privacyUnit: v.privacy_unit as PrivacyUnit, audiences: v.audiences, minNPublic: v.min_n_public, minNLab: v.min_n_lab, dominanceApplies: v.dominance_applies, componentKinds: Object.fromEntries(v.components.map((c) => [c.key, c.value_kind as ValueKind])) };
}

export async function resolveFigure(ctx: QueryContext, req: LedgerFigureRequest, audience: FigureAudience): Promise<LedgerFigure> {
  const now = ctx.now;
  const staleAfterDays = await optionalIntParam({ getParameter: ctx.getParameter, now }, 'ledger.stale_after_days');
  const def = await findDefinitionByKey(ctx.tx, req.key);
  const version = def?.current_version_id ? await findVersion(ctx.tx, def.current_version_id) : null;
  const info = defInfo(def, version);
  const component = req.component ?? (info ? primaryKey(info) : 'value');
  const base = { def: info, key: req.key, component, audience, now, staleAfterDays };
  if (!def || !version) return buildFigure({ ...base, row: null, kThreshold: null });
  const scopeType = req.scopeType ?? 'network';
  const scopeKey = req.scopeKey ?? 'all';
  const periodType = (req.periodType ?? null) as LedgerPeriodType | null;
  let row: FigureRow | null = null;
  let kThreshold: number | null = null;
  const policy = policyOf(version);
  if (audience === 'public') {
    if (def.status === 'published') {
      const cell = await latestPublishedCell(ctx.tx, { metricId: def.id, scopeType, scopeKey, component });
      row = cell ? publishedToRow(cell) : null;
    } else {
      const figs = await listAudienceFigures(ctx.tx, { audience: 'public_live', metricId: def.id, scopeType, scopeKey, component, periodType });
      row = figs[0] ? audienceToRow(figs[0]) : null;
    }
    kThreshold = await kThresholdFor('public', policy, ctx, now);
  } else if (audience === 'lab_project') {
    const figs = await listAudienceFigures(ctx.tx, { audience: 'lab_project', metricId: def.id, scopeType: 'project', scopeKey, component, periodType, projectId: req.projectId ?? null });
    row = figs[0] ? audienceToRow(figs[0]) : null;
    kThreshold = await kThresholdFor('lab', policy, ctx, now);
  } else {
    const staff = await latestStaffValue(ctx.tx, { metricId: def.id, scopeType, scopeKey, component, periodType, kinds: ['live', 'checkpoint', 'freeze', 'project'] });
    row = staff ? staffToRow(staff) : null;
  }
  return buildFigure({ ...base, row, kThreshold });
}

async function kThresholdFor(aud: 'public' | 'lab', policy: VersionPolicy, ctx: QueryContext, now: Instant): Promise<number | null> {
  const t = {
    // C6 values are commitment parameters and live in ops.commitment_parameters (20 §2.4), never in
    // platform.config_parameters; reading them from 26 always answered null and suppressed every public figure.
    publicMinN: await optionalCommitmentIntParam(ctx, 'C6.public_min_n'),
    publicMinProjects: await optionalCommitmentIntParam(ctx, 'C6.public_min_projects'),
    nonpersonMinN: await optionalIntParam({ getParameter: ctx.getParameter, now }, 'ledger.nonperson_min_n'),
    projectMinN: await optionalIntParam({ getParameter: ctx.getParameter, now }, 'ledger.project_min_n'),
    dominanceMaxShareBps: null,
  };
  return kFor(aud, policy, t);
}

function publishedToRow(c: Awaited<ReturnType<typeof latestPublishedCell>> & object): FigureRow {
  const r = c as NonNullable<Awaited<ReturnType<typeof latestPublishedCell>>>;
  return {
    state: r.state === 'restated' ? 'restated' : r.state === 'published' ? 'published' : r.state === 'not_applicable' ? 'not_applicable' : 'suppressed',
    valueKind: 'count', valueInt: r.value_int, valueDec: r.value_dec, currency: r.currency, ciLow: r.ci_low_dec, ciHigh: r.ci_high_dec, n: r.n,
    asOf: r.as_of, periodType: r.period_type as LedgerPeriodType, periodStart: r.period_start, periodEnd: r.period_end,
    restatement: r.restatement_id ? { id: r.restatement_id, reason: 'restated' } : null,
  };
}

function audienceToRow(f: { state: string; value_int: string | null; value_dec: string | null; currency: string | null; ci_low_dec: string | null; ci_high_dec: string | null; n: number | null; as_of: string; period_type: string; period_start: string; period_end: string }): FigureRow {
  return {
    state: f.state === 'live' ? 'live' : f.state === 'not_applicable' ? 'not_applicable' : 'suppressed',
    valueKind: 'count', valueInt: f.value_int, valueDec: f.value_dec, currency: f.currency, ciLow: f.ci_low_dec, ciHigh: f.ci_high_dec, n: f.n,
    asOf: f.as_of, periodType: f.period_type as LedgerPeriodType, periodStart: f.period_start, periodEnd: f.period_end, restatement: null,
  };
}

function staffToRow(v: { value_kind: string; value_int: string | null; value_dec: string | null; currency: string | null; ci_low_dec: string | null; ci_high_dec: string | null; n: number; as_of: string; period_type: string; period_start: string; period_end: string }): FigureRow {
  return {
    state: 'live', valueKind: v.value_kind as ValueKind, valueInt: v.value_int, valueDec: v.value_dec, currency: v.currency, ciLow: v.ci_low_dec,
    ciHigh: v.ci_high_dec, n: v.n, asOf: v.as_of, periodType: v.period_type as LedgerPeriodType, periodStart: v.period_start, periodEnd: v.period_end, restatement: null,
  };
}

export { primaryKey };
