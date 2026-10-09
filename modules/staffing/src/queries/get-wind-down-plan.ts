/**
 * staffing.GetWindDownPlan (14 §4.10, §5.2; A-10): live placements with the earliest full-notice date, and every
 * batch with its calculator rows (dates, shortfall, expected-hours basis, wind-down) and status. Staff in scope.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetWindDownPlan } from '@pantheons/contracts/staffing';
import { staff } from '../domain/authz';
import { defaultEndOn } from '../domain/endings';
import { batchesOfProject, noticesWhere } from '../infra/endings-repo';
import { placementsWhere } from '../infra/placements-repo';
import { todayIn } from '../commands/_shared';
import { pseudonymsFor } from './_shared';

export const getWindDownPlan = defineQuery(GetWindDownPlan, {
  authorize: staff('delivery_lead', 'finance_approver', 'qa_lead'),
  handler: async (ctx, input) => {
    const placements = await placementsWhere(ctx.tx, { projectId: input.projectId });
    const batches = await batchesOfProject(ctx.tx, input.projectId);
    const labOrgId = placements[0]?.labOrgId ?? batches[0]?.labOrgId ?? null;
    const names = labOrgId ? await pseudonymsFor(ctx, labOrgId, placements.map((p) => p.practitionerId)) : new Map<string, string>();
    const byId = new Map(placements.map((p) => [p.id, p]));
    const out = [];
    for (const b of batches) {
      const notices = await noticesWhere(ctx.tx, { batchId: b.id });
      out.push({
        batchId: b.id, scope: b.scope, reasonCode: b.reasonCode, status: b.status, requiresSecondApprover: b.requiresSecondApprover, totalWindDown: { amountMinor: b.totalWindDownMinor, currency: b.currency },
        proposedEndOn: b.proposedEndOn, createdAt: b.createdAt,
        notices: notices.map((n) => {
          const p = byId.get(n.placementId);
          return {
            endingNoticeId: n.id, ref: n.ref, placementId: n.placementId, pseudonym: p ? (names.get(p.practitionerId) ?? null) : null, kind: n.kind, status: n.status, blockedErrorCode: n.blockedErrorCode,
            startOn: p?.startOn ?? n.endOn, noticeDaysRequired: n.noticeDaysRequired, issuedOn: n.issuedOn, endOn: n.endOn, shortfallDays: n.shortfallDays, expectedHoursBasis: n.expectedHoursBasis,
            windDown: { amountMinor: n.windDownMinor, currency: n.currency }, acknowledgedAt: n.acknowledgedAt,
          };
        }),
      });
    }
    return ok({
      projectId: input.projectId,
      livePlacements: placements.filter((p) => p.status === 'onboarding' || p.status === 'active').map((p) => ({
        placementId: p.id, pseudonym: names.get(p.practitionerId) ?? null, status: p.status, startOn: p.startOn, plannedEndOn: p.plannedEndOn, noticeDays: p.noticeDays,
        earliestFullNoticeOn: defaultEndOn(todayIn(ctx, p.timeZone), p.noticeDays), lockedRate: { amountMinor: p.lockedRateMinor, currency: p.currency }, rateUnit: p.rateUnit as 'hour', timeZone: p.timeZone,
      })),
      batches: out,
    });
  },
});
