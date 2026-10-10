/**
 * iam.FindUserByContactHash (10 §5.2; 35 R-070, R-149): match an inbound sender to a person by the keyed hash
 * of their address, for 24's `OpenTicketFromEmail`. Answers a user **only** when exactly one verified contact
 * point matches: a shared mailbox, a forwarded address or an unverified one answers null, and 24 then opens
 * the ticket without an owner rather than attaching someone else's mail to an account.
 */
import { defineQuery, isSystem, ok } from '@pantheons/kernel';
import { FindUserByContactHash } from '@pantheons/contracts/iam';
import { findUserByContactHash } from '../infra/directory-repo';

export const findUserByContactHashQuery = defineQuery(FindUserByContactHash, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const recipient = await findUserByContactHash(ctx.tx, input.kind, input.addressSha256);
    if (recipient === null) return ok(null);
    return ok({
      userId: recipient.userId,
      actorKind: recipient.recipientKind,
      practitionerId: recipient.practitionerId,
      labOrgId: recipient.labOrgId,
    });
  },
});
