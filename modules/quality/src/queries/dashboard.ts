/**
 * Lab dashboard queries (16 §5.2): the Quality dashboard (L-11), performance tables (L-12) and the sample inspector
 * (L-13). Every figure carries its ceiling, CI, n and method; cells below `quality.lab_min_cell_n` are suppressed;
 * L-12 is hidden when the panel is below 5 and rate cells need n ≥ 20; verdicts in L-13 appear only after an item
 * clears review, labelled "not accepted" where overturned.
 */
import { defineQuery, fail, ok, type QueryContext } from '@pantheons/kernel';
import { GetPerformanceTables, GetQualityDashboard, GetSample, type QualityFigure } from '@pantheons/contracts/quality';
import { QUALITY_ERRORS } from '../domain/errors';
import { wilson } from '../domain/stats/proportion';
import { activeMethod, snapshotsWhere } from '../infra/measurement';
import { currentVerdict, verdictVersions } from '../infra/verdicts';
import { q } from '../infra/sql';
import { figureContext, isLab, isoOrNull, isoReq, isStaff, labCan, labelOf, numberParam, staffCan, toFigure } from './common';

async function labAccess(ctx: QueryContext, projectId: string): Promise<{ ok: boolean; labOrgId: string | null }> {
  const rows = await q(ctx.tx)<{ lab_org_id: string }[]>`select distinct lab_org_id from quality.review_policies where project_id = ${projectId} limit 1`;
  const labOrgId = rows[0]?.lab_org_id ?? null;
  if (isStaff(ctx.actor)) return { ok: await staffCan(ctx, 'quality:read', labOrgId), labOrgId };
  if (isLab(ctx.actor)) return { ok: labOrgId !== null && (await labCan(ctx, labOrgId, 'quality:read', projectId)), labOrgId };
  return { ok: false, labOrgId };
}

export const getQualityDashboard = defineQuery(GetQualityDashboard, {
  authorize: (a) => isLab(a) || isStaff(a),
  handler: async (ctx, input) => {
    const access = await labAccess(ctx, input.projectId);
    if (!access.ok) return fail(QUALITY_ERRORS.notFound);
    const minCellN = isLab(ctx.actor) ? await numberParam(ctx, 'quality.lab_min_cell_n', 5) : null;
    const snaps = await snapshotsWhere(ctx.tx, { projectId: input.projectId, batchId: input.batchId ?? null, latestRunOnly: true, limit: 500 });
    const fc = await figureContext(ctx, snaps, minCellN);
    const headlineOf = (kind: string): QualityFigure | null => {
      const s = snaps.find((x) => x.metricKind === kind && (x.scopeKind === 'project' || x.scopeKind === 'batch'));
      return s ? toFigure(s, fc) : null;
    };
    const review = await q(ctx.tx)<{ reviewed: number; submitted: number; reworked: number; challenges: number; reversed: number }[]>`
      select
        count(*) filter (where a.status in ('accepted', 'escalated') and a.is_sampled)::int as reviewed,
        count(*)::int as submitted,
        count(*) filter (where exists (select 1 from quality.reviews r where r.assessment_id = a.id and r.decision = 'rework'))::int as reworked,
        (select count(*) from quality.challenges c join quality.review_policies p on p.project_id = ${input.projectId} join quality.submission_assessments a2 on a2.engagement_id = p.engagement_id join quality.reviews r on r.assessment_id = a2.id where c.review_id = r.id)::int as challenges,
        (select count(*) from quality.challenge_decisions d join quality.challenges c on c.id = d.challenge_id join quality.review_policies p on p.project_id = ${input.projectId} join quality.submission_assessments a2 on a2.engagement_id = p.engagement_id join quality.reviews r on r.assessment_id = a2.id where c.review_id = r.id and d.outcome <> 'upheld')::int as reversed
        from quality.submission_assessments a join quality.review_policies p on p.engagement_id = a.engagement_id
       where p.project_id = ${input.projectId}`;
    const rv = review[0] ?? { reviewed: 0, submitted: 0, reworked: 0, challenges: 0, reversed: 0 };
    const rate = (x: number, n: number) => { const w = wilson(x, n); return w && (minCellN === null || n >= minCellN) ? { value: x / n, low: w.low, high: w.high, n } : null; };
    const auth = await q(ctx.tx)<{ signals: number; investigations: number; proposed: number; cleared: number }[]>`
      select
        (select count(*) from quality.authenticity_signals s join quality.submission_assessments a on a.item_id = s.item_id join quality.review_policies p on p.engagement_id = a.engagement_id where p.project_id = ${input.projectId})::int as signals,
        (select count(*) from quality.authenticity_investigations i where i.project_id = ${input.projectId})::int as investigations,
        (select count(*) from quality.authenticity_investigations i where i.project_id = ${input.projectId} and i.outcome = 'restriction_proposed')::int as proposed,
        (select count(*) from quality.authenticity_investigations i where i.project_id = ${input.projectId} and i.outcome = 'cleared')::int as cleared`;
    const a0 = auth[0] ?? { signals: 0, investigations: 0, proposed: 0, cleared: 0 };
    const method = await activeMethod(ctx.tx, 'AGR');
    const trend = snaps.filter((s) => s.metricKind === 'panel_agreement' && s.scopeKind === 'project').map((s) => toFigure(s, fc));
    const breakdowns = snaps.filter((s) => s.scopeKind === 'field' || s.scopeKind === 'clause' || s.scopeKind === 'criterion').map((s) => toFigure(s, fc));
    return ok({
      asOf: snaps[0]?.periodEnd ?? null,
      headline: { agreement: headlineOf('panel_agreement'), accuracy: headlineOf('gold_accuracy'), expertCeiling: headlineOf('expert_ceiling') },
      trend,
      breakdowns,
      reviewActivity: {
        reviewed: rv.reviewed, submitted: rv.submitted,
        reworkRate: (() => { const w = wilson(rv.reworked, rv.reviewed); return w && (minCellN === null || rv.reviewed >= minCellN) ? { value: rv.reviewed > 0 ? rv.reworked / rv.reviewed : 0, low: w.low, high: w.high, nEff: rv.reviewed } : null; })(),
        challengeRate: rate(rv.challenges, Math.max(rv.reviewed, 1)),
        reversalRate: rate(rv.reversed, Math.max(rv.challenges, 1)),
      },
      authenticity: { signals: a0.signals, investigations: a0.investigations, findingsRestrictionProposed: a0.proposed, cleared: a0.cleared },
      alerts: snaps.filter((s) => s.targetStatus === 'below' && s.reportingState === 'reportable').map((s) => ({ metricKind: s.metricKind, consecutiveDays: 0, raisedAt: s.periodEnd })),
      method: method ? { methodKey: method.methodKey, versionNo: method.versionNo, plainSummary: method.plainSummary } : null,
      labMinCellN: minCellN ?? 0,
    });
  },
});

export const getPerformanceTables = defineQuery(GetPerformanceTables, {
  authorize: (a) => isLab(a) || isStaff(a),
  handler: async (ctx, input) => {
    const access = await labAccess(ctx, input.projectId);
    const permitted = isStaff(ctx.actor) ? access.ok : access.labOrgId !== null && (await labCan(ctx, access.labOrgId, 'practitioner_quality:read', input.projectId));
    if (!permitted) return fail(QUALITY_ERRORS.notFound);
    const minPanel = await numberParam(ctx, 'quality.review_record_min_reviews', 5);
    const minItems = await numberParam(ctx, 'quality.per_practitioner_min_items', 20);
    const panel = await q(ctx.tx)<{ practitioner_id: string }[]>`
      select distinct a.author_practitioner_id as practitioner_id from quality.submission_assessments a join quality.review_policies p on p.engagement_id = a.engagement_id where p.project_id = ${input.projectId}`;
    if (panel.length < 5) return ok({ hidden: true, panelSize: panel.length, minPanel, minItems, rows: [] });
    const rows = await q(ctx.tx)<{ practitioner_id: string; accepted: number; reviewed: number; matched: number; scored: number }[]>`
      select a.author_practitioner_id as practitioner_id,
             count(*) filter (where a.status = 'accepted' and a.rework_round = 0)::int as accepted,
             count(*) filter (where a.is_sampled)::int as reviewed,
             (select count(*) from quality.calibration_results r join quality.calibration_rounds c on c.id = r.calibration_round_id where c.practitioner_id = a.author_practitioner_id and r.is_match)::int as matched,
             (select count(*) from quality.calibration_results r join quality.calibration_rounds c on c.id = r.calibration_round_id where c.practitioner_id = a.author_practitioner_id and r.status = 'scored')::int as scored
        from quality.submission_assessments a join quality.review_policies p on p.engagement_id = a.engagement_id where p.project_id = ${input.projectId}
       group by a.author_practitioner_id`;
    const cell = (x: number, n: number) => { const w = wilson(x, n); return w && n >= minItems ? { value: x / n, low: w.low, high: w.high, n } : null; };
    return ok({
      hidden: false, panelSize: panel.length, minPanel, minItems,
      rows: rows.map((r) => ({ pseudonym: labelOf(r.practitioner_id) ?? 'PR-000000', acceptedOnFirstReview: cell(r.accepted, r.reviewed), goldAccuracy: cell(r.matched, r.scored) })),
    });
  },
});

export const getSample = defineQuery(GetSample, {
  authorize: (a) => isLab(a) || isStaff(a),
  handler: async (ctx, input) => {
    const access = await labAccess(ctx, input.projectId);
    const permitted = isStaff(ctx.actor) ? access.ok : access.labOrgId !== null && (await labCan(ctx, access.labOrgId, 'deliveries:read', input.projectId));
    if (!permitted) return fail(QUALITY_ERRORS.notFound);
    const itemIds = input.batchItemIds ?? null;
    const items = await q(ctx.tx)<{ item_id: string; version_no: number | null; how_reached: string | null; finalised_at: string | null; reviewed: boolean; flagged: boolean }[]>`
      select a.item_id,
             (select v.version_no from quality.item_verdicts v where v.item_id = a.item_id order by v.version_no desc limit 1) as version_no,
             (select v.how_reached from quality.item_verdicts v where v.item_id = a.item_id order by v.version_no desc limit 1) as how_reached,
             (select v.recorded_at from quality.item_verdicts v where v.item_id = a.item_id order by v.version_no desc limit 1) as finalised_at,
             exists (select 1 from quality.reviews r where r.item_id = a.item_id and r.is_decisive and r.status = 'decided') as reviewed,
             exists (select 1 from quality.authenticity_signals s where s.item_id = a.item_id and s.status in ('recorded', 'linked')) as flagged
        from quality.submission_assessments a join quality.review_policies p on p.engagement_id = a.engagement_id
       where p.project_id = ${input.projectId} ${itemIds ? q(ctx.tx)`and a.item_id = any(${itemIds})` : q(ctx.tx)``}
       group by a.item_id order by a.item_id limit 2000`;
    let detail = null;
    if (input.itemId && items.some((i) => i.item_id === input.itemId)) {
      const current = await currentVerdict(ctx.tx, input.itemId);
      const reviewedItem = items.find((i) => i.item_id === input.itemId)?.reviewed ?? false;
      const versions = await verdictVersions(ctx.tx, input.itemId);
      const reviews = await q(ctx.tx)<{ referee_qualification_id: string; outcome_type: string | null; band: string | null; decided_at: string | null; review_id: string }[]>`
        select referee_qualification_id, outcome_type, band, decided_at, id as review_id from quality.reviews where item_id = ${input.itemId} and is_decisive order by decided_at`;
      const reviewDetail = [];
      for (const rr of reviews) {
        const issues = await q(ctx.tx)<{ clause_id: string; category_key: string; severity: string; comment: string; status: string }[]>`
          select clause_id, category_key, severity, comment, status from quality.review_issues where review_id = ${rr.review_id} and deleted_at is null order by issue_no`;
        reviewDetail.push({ refereeLabel: labelOf(rr.referee_qualification_id) ?? 'RF-000000', outcomeType: rr.outcome_type, band: rr.band, decidedAt: isoOrNull(rr.decided_at), issues: issues.map((i) => ({ clauseId: i.clause_id, categoryKey: i.category_key, severity: i.severity, comment: i.comment, status: i.status })) });
      }
      detail = {
        itemId: input.itemId,
        verdict: reviewedItem && current ? current.verdict : null,
        versions: versions.map((v) => ({ versionNo: v.versionNo, howReached: v.howReached, finalisedReason: v.finalisedReason, recordedAt: isoReq(v.recordedAt) })),
        reviews: reviewDetail,
        standardVersionId: current?.standardVersionId ?? null,
      };
    }
    return ok({
      items: items.map((i) => ({ itemId: i.item_id, verdictVersion: i.version_no, howReached: i.how_reached, reviewed: i.reviewed, flagged: i.flagged, finalisedAt: isoOrNull(i.finalised_at) })),
      detail,
    });
  },
});
