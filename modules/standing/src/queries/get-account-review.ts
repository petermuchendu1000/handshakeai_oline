import { GetAccountReview } from '@pantheons/contracts/standing';
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { accountReview, accountReviewByRef } from '../infra/case-repo';
import { staffCan } from '../infra/staff-repo';
import { uuidOf } from '../commands/shared';
import { accountReviewView } from './views';

/**
 * `GetAccountReview` (18 §5.2; E-41, A-22). RLS: the owner, or staff with `account_reviews:read` not excluded.
 *
 * The staff check is a second lock on the same door, as in `get-standing-status.ts` and `get-active-restrictions.ts`:
 * `account_reviews__select__staff` already requires `app.staff_can('account_reviews:read')`, so a staff member
 * without the grant was never shown the row — but that reads back as `null`, "no such review", and a reviewer whose
 * grant lapsed mid-case would see an open review as deleted. The check is grant-only on purpose: conflict exclusion
 * must keep answering `null`, because an excluded reviewer may not learn the case exists at all.
 */
export const getAccountReview = defineQuery(GetAccountReview, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx, input) => {
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'account_reviews:read'))) return fail({ code: 'STANDING.FORBIDDEN', category: 'forbidden' });
    const id = /^AR-/.test(input.accountReviewId) ? null : uuidOf(input.accountReviewId);
    const review = id ? await accountReview(ctx.tx, id) : await accountReviewByRef(ctx.tx, input.accountReviewId);
    if (!review) return ok(null);
    return ok(await accountReviewView(ctx.tx, review, ctx.actor.kind === 'practitioner' ? 'practitioner' : ctx.actor.kind === 'system' ? 'system' : 'staff', Date.parse(ctx.now)));
  },
});
