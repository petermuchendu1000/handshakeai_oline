/**
 * `GetPilot` (L-10): a project's pilot rounds, the selected round with its exit-criterion results, agreement
 * figures (with ceiling and CI), the disagreement map and reference disagreements. Tenant `quality:read`.
 */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { GetPilot } from '@pantheons/contracts/quality';
import { QUALITY_ERRORS } from '../domain/errors';
import { criteriaOf, disagreementActions, pilotById, pilotsOf } from '../infra/pilots';
import { snapshotsWhere } from '../infra/measurement';
import { q } from '../infra/sql';
import { figureContext, isLab, isoOrNull, isStaff, labCan, staffCan, toFigure } from './common';

export const getPilot = defineQuery(GetPilot, {
  authorize: (a) => isLab(a) || isStaff(a),
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx)<{ lab_org_id: string }[]>`select distinct lab_org_id from quality.review_policies where project_id = ${input.projectId} limit 1`;
    const labOrgId = rows[0]?.lab_org_id ?? null;
    const permitted = isLab(ctx.actor) ? labOrgId !== null && (await labCan(ctx, labOrgId, 'quality:read', input.projectId)) : await staffCan(ctx, 'quality:read', labOrgId);
    if (!permitted) return fail(QUALITY_ERRORS.notFound);
    const pilots = await pilotsOf(ctx.tx, input.projectId);
    const selectedPilot = input.roundNo ? pilots.find((p) => p.roundNo === input.roundNo) : pilots[0];
    let round = null;
    if (selectedPilot) {
      const p = await pilotById(ctx.tx, selectedPilot.id);
      if (p) {
        const criteria = await criteriaOf(ctx.tx, p.id);
        const snaps = await snapshotsWhere(ctx.tx, { pilotRoundId: p.id, limit: 500 });
        const fc = await figureContext(ctx, snaps, isLab(ctx.actor) ? await (async () => { const r = await ctx.getParameter<unknown>('quality.lab_min_cell_n', ctx.now); return r.ok && typeof r.value.value === 'number' ? r.value.value : 5; })() : null);
        const disagreementSnaps = snaps.filter((s) => s.metricKind === 'panel_agreement' && (s.scopeKind === 'clause' || s.unitKey !== null));
        const actions = await disagreementActions(ctx.tx, p.id);
        const actionsByItem = new Map<string, string[]>();
        for (const a of actions) actionsByItem.set(a.goldItemId, [...(actionsByItem.get(a.goldItemId) ?? []), a.action]);
        round = {
          pilotRoundId: p.id, roundNo: p.roundNo, status: p.status, plannedItemCount: p.plannedItemCount, practitionerCount: p.practitionerCount, refereeCount: p.refereeCount,
          standardVersionId: p.standardVersionId, decision: p.decision as 'go' | 'revise' | 'stop' | null, decisionNote: p.decisionNote, decidedAt: isoOrNull(p.decidedAt), resultsReadyAt: isoOrNull(p.resultsReadyAt),
          criteria: criteria.map((c) => ({ criterionKey: c.criterionKey, criterionText: c.criterionText, metric: c.metric, target: c.target, observed: c.observed === null ? null : { value: c.observed.value, ciLow: c.observed.ci_low, ciHigh: c.observed.ci_high, n: c.observed.n }, status: c.status })),
          figures: snaps.filter((s) => s.metricKind !== 'panel_agreement' || s.scopeKind === 'pilot_round').map((s) => toFigure(s, fc)),
          disagreementMap: disagreementSnaps.map((s) => ({ clauseId: s.clauseId, unitKey: s.unitKey, disagreement: s.value === null ? null : 1 - s.value, n: s.nUnits, reportingState: s.reportingState })),
          referenceDisagreements: [...actionsByItem.entries()].map(([goldItemId, acts]) => ({ goldItemId, itemId: goldItemId, n: 0, matchShare: null, actions: acts })),
        };
      }
    }
    return ok({ rounds: pilots.map((p) => ({ pilotRoundId: p.id, roundNo: p.roundNo, status: p.status })), round });
  },
});
