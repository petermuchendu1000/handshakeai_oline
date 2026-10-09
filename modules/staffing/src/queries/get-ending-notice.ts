/** staffing.GetEndingNotice (14 §5.2; E-40): the notice with its facts, amendments and wind-down inputs; own, or staff in scope. */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { GetEndingNotice } from '@pantheons/contracts/staffing';
import { either, isPractitioner, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { sql } from '../infra/db';
import { amendmentsOf, findNotice } from '../infra/endings-repo';
import { findPlacement } from '../infra/placements-repo';

export const getEndingNotice = defineQuery(GetEndingNotice, {
  authorize: either(isPractitioner, staff('delivery_lead', 'finance_approver', 'qa_lead', 'support_agent', 'practitioner_advocate')),
  handler: async (ctx, input) => {
    const n = await findNotice(ctx.tx, input.endingNoticeId);
    if (!n || n.status === 'pending' || n.status === 'blocked') return fail(STAFFING_ERRORS.notFound);
    const p = await findPlacement(ctx.tx, n.placementId);
    if (!p) return fail(STAFFING_ERRORS.notFound);
    const title = (await sql(ctx.tx)<{ t: string | null }[]>`select terms #>> '{engagement,title}' as t from staffing.offer_revisions where id = ${p.acceptedRevisionId}`)[0]?.t ?? '';
    const agreed = (await sql(ctx.tx)<{ a: boolean }[]>`select practitioner_agreement_dr_id is not null as a from staffing.ending_notices where id = ${n.id}`)[0]?.a ?? false;
    return ok({
      endingNoticeId: n.id, ref: n.ref, placementId: n.placementId, engagementTitle: title, kind: n.kind, reasonCode: n.reasonCode, status: n.status, issuedOn: n.issuedOn, endOn: n.endOn,
      timeZone: p.timeZone, noticeDaysRequired: n.noticeDaysRequired, noticeDaysGiven: n.noticeDaysGiven, shortfallDays: n.shortfallDays, expectedHoursBasis: n.expectedHoursBasis,
      expectedWeeklySecondsOffer: n.expectedWeeklySecondsOffer, expectedWeeklySecondsTrailing: n.expectedWeeklySecondsTrailing, windDown: { amountMinor: n.windDownMinor, currency: n.currency },
      lockedRate: { amountMinor: p.lockedRateMinor, currency: p.currency }, rateUnit: p.rateUnit as 'hour', acknowledgedAt: n.acknowledgedAt, agreedToWithdraw: agreed, accountReviewId: n.accountReviewId,
      amendments: await amendmentsOf(ctx.tx, n.id),
    });
  },
});
