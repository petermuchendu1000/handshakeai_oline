/**
 * pay.LinkOrProposeHold (17 §4.8 item 2, §5.4 `standing.account_review.opened`; 35 R-095): holds created on a T&S
 * case and named in `linked_hold_ids` are re-linked to the account review (no second proposal). Without linked holds,
 * a review that states its pay effect as specific lines (`pay_effect.line_ids` on the event) gets a system hold
 * proposal for finance (A-19), whose own DR the approver's DR follows. [decided in build] a review that names no lines
 * proposes nothing: a hold never covers "the whole balance".
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPayJobOrConsumer } from '../domain/authz';
import { q } from '../infra/db';
import { guarded } from './_shared';

const uuid = z.uuid();

export const LinkOrProposeHold = defineCommand({
  name: 'pay.LinkOrProposeHold',
  input: z.object({ accountReviewId: uuid, linkedHoldIds: z.array(uuid).default([]), payEffectLineIds: z.array(uuid).default([]), practitionerId: uuid.nullable().default(null) }),
  output: z.object({ relinked: z.number().int().nonnegative(), proposalNeeded: z.boolean() }),
  consequential: false,
  authorize: (actor) => isPayJobOrConsumer(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      if (input.linkedHoldIds.length > 0) {
        return ctx.asWriter('pay', async (w) => {
          const rows = await q(w)<{ id: string }[]>`
            update pay.holds set basis_type = 'account_review', basis_id = ${input.accountReviewId}
             where id = any(${input.linkedHoldIds as never}::uuid[]) and basis_type = 'ts_case' and status in ('proposed','active') returning id`;
          return ok({ relinked: rows.length, proposalNeeded: false });
        });
      }
      return ok({ relinked: 0, proposalNeeded: input.payEffectLineIds.length > 0 });
    }),
});
