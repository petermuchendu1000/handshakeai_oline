/**
 * iam.GetContactPointConsents (10 §5.2): which channels a person has verified and what they consented to
 * (E-09's two consents). 22 reads it at send time rather than caching it, so withdrawing consent takes effect
 * at once. Web push is 22's own subscription record, never a contact point (10 §1.2), so `pushSubscribed` is
 * always false here.
 */
import { defineQuery, isSystem, ok } from '@pantheons/kernel';
import { GetContactPointConsents } from '@pantheons/contracts/iam';
import { readContactConsents } from '../infra/directory-repo';

export const getContactPointConsents = defineQuery(GetContactPointConsents, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const consents = await readContactConsents(ctx.tx, input.userId);
    return ok({ ...consents, pushSubscribed: false });
  },
});
