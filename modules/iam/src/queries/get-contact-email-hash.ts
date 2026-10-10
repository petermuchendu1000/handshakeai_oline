/**
 * iam.GetContactEmailHash (10, added in build): the keyed hash of a person's verified primary email, so 12 can
 * match an application intent recorded before the account existed to the account that now exists. The address
 * itself never leaves 10 through this query.
 */
import { defineQuery, isSystem, ok } from '@pantheons/kernel';
import { GetContactEmailHash } from '@pantheons/contracts/iam';
import { findPrimaryEmailHash } from '../infra/directory-repo';

export const getContactEmailHash = defineQuery(GetContactEmailHash, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const hash = await findPrimaryEmailHash(ctx.tx, input.userId);
    return ok(hash === null ? null : { emailSha256: hash });
  },
});
