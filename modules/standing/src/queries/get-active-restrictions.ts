import { GetActiveRestrictions, ListActiveRestrictions } from '@pantheons/contracts/standing';
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { activeRestrictionsAll, activeRestrictionsFor } from '../infra/case-repo';
import { staffCan } from '../infra/staff-repo';
import { uuidOf } from '../commands/shared';

/**
 * `GetActiveRestrictions(practitioner_id)` (18 §5.2; 35 R-096): the indexed definer read 15 calls inside its
 * reservation transaction (granted to app_system and the writers of 14, 15, 16), and the practitioner's own.
 */
export const getActiveRestrictions = defineQuery(GetActiveRestrictions, {
  authorize: (actor) => actor.kind === 'system' || actor.kind === 'practitioner' || actor.kind === 'staff',
  handler: async (ctx, input) => {
    const id = uuidOf(input.practitionerId);
    if (!id) return fail({ code: 'STANDING.INPUT_INVALID', category: 'validation' });
    if (ctx.actor.kind === 'practitioner' && id !== ctx.actor.practitionerId) return fail({ code: 'STANDING.FORBIDDEN', category: 'forbidden' });
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'account_reviews:read'))) return fail({ code: 'STANDING.FORBIDDEN', category: 'forbidden' });
    const rows = ctx.actor.kind === 'system'
      ? await activeRestrictionsFor(ctx.tx, id)
      : (await sqlOf(ctx.tx)<{ id: string; scope: string; engagement_id: string | null; field_id: string | null; kind: string; in_flight_policy: string; effective_from: string; review_on: string }[]>`
          select id, scope, engagement_id, field_id, kind, in_flight_policy, to_char(effective_from at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as effective_from,
                 to_char(review_on, 'YYYY-MM-DD') as review_on from standing.restrictions where practitioner_id = ${id} and status = 'active' and effective_from <= now()`).map((r) => ({ restriction_id: r.id, ...r }));
    return ok(rows.map((r) => ({ restrictionId: r.restriction_id, scope: r.scope as 'engagement', engagementId: r.engagement_id, fieldId: r.field_id, kind: r.kind as 'interim', inFlightPolicy: r.in_flight_policy as 'finish_and_pay', effectiveFrom: r.effective_from, reviewOn: r.review_on })));
  },
});

/** A-21 "Restrictions active" (staff, `account_reviews:read`; existence of restrictions is never conflict-masked). */
export const listActiveRestrictions = defineQuery(ListActiveRestrictions, {
  authorize: (actor) => actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx, input) => {
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'account_reviews:read'))) return fail({ code: 'STANDING.FORBIDDEN', category: 'forbidden' });
    const rows = await activeRestrictionsAll(ctx.tx, input.limit);
    const refs = new Map((await sqlOf(ctx.tx)<{ id: string; ref: string }[]>`select id, ref from standing.account_reviews where id = any(${rows.map((r) => r.account_review_id)})`).map((r) => [r.id, r.ref]));
    return ok(rows.map((r) => ({ restrictionId: r.id, practitionerId: r.practitioner_id, accountReviewId: r.account_review_id, accountReviewRef: refs.get(r.account_review_id) ?? null, reasonCode: r.reason_code, scope: r.scope as 'engagement', engagementId: r.engagement_id, fieldId: r.field_id, kind: r.kind as 'interim', inFlightPolicy: r.in_flight_policy as 'finish_and_pay', effectiveFrom: r.effective_from, reviewOn: r.review_on })));
  },
});
