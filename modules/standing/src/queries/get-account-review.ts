import { GetAccountReview } from '@pantheons/contracts/standing';
import { defineQuery, ok } from '@pantheons/kernel';
import { accountReview, accountReviewByRef } from '../infra/case-repo';
import { uuidOf } from '../commands/shared';
import { accountReviewView } from './views';

/** `GetAccountReview` (18 §5.2; E-41, A-22). RLS: the owner, or staff with `account_reviews:read` not excluded. */
export const getAccountReview = defineQuery(GetAccountReview, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx, input) => {
    const id = /^AR-/.test(input.accountReviewId) ? null : uuidOf(input.accountReviewId);
    const review = id ? await accountReview(ctx.tx, id) : await accountReviewByRef(ctx.tx, input.accountReviewId);
    if (!review) return ok(null);
    return ok(await accountReviewView(ctx.tx, review, ctx.actor.kind === 'practitioner' ? 'practitioner' : ctx.actor.kind === 'system' ? 'system' : 'staff', Date.parse(ctx.now)));
  },
});
