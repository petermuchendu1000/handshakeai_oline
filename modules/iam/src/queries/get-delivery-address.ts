/**
 * iam.GetDeliveryAddress (10 §5.2): where to send one message. 22 and 24 call it from subscribers and jobs as
 * `system`; no request actor may read another person's address here (owners read their own contact points
 * through E-50's own query). `null` means "we cannot reach this person on that channel", which 22 turns into
 * the honest "We can't reach this address" state rather than a silent drop (E-50).
 *
 * `in_app` carries no address: the notification lives in 22's own table, so only the recipient's identity,
 * locale and time zone are returned.
 */
import { defineQuery, isSystem, ok } from '@pantheons/kernel';
import { GetDeliveryAddress } from '@pantheons/contracts/iam';
import { findDeliveryContact, findRecipient, isAccountClosed } from '../infra/directory-repo';

export const getDeliveryAddress = defineQuery(GetDeliveryAddress, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const recipient = await findRecipient(ctx.tx, {
      userId: input.userId,
      practitionerId: input.practitionerId,
      staffMemberId: input.staffMemberId,
    });
    if (recipient === null) return ok(null);
    const closed = recipient.userStatus === 'deleted' || (await isAccountClosed(ctx.tx, recipient.userId));
    const base = {
      userId: recipient.userId,
      recipientKind: recipient.recipientKind,
      practitionerId: recipient.practitionerId,
      labOrgId: recipient.labOrgId,
      locale: recipient.locale,
      timeZone: recipient.timeZone,
    };
    if (input.channel === 'in_app') {
      return ok({ ...base, address: null, addressSha256: null, contactPointId: null, changedAt: null, closed });
    }
    const contact = await findDeliveryContact(ctx.tx, recipient.userId, input.channel === 'email' ? 'email' : 'phone');
    if (contact === null) {
      return ok({ ...base, address: null, addressSha256: null, contactPointId: null, changedAt: null, closed: true });
    }
    return ok({
      ...base,
      address: contact.address,
      addressSha256: contact.addressSha256,
      contactPointId: contact.contactPointId,
      changedAt: contact.changedAt,
      // A bouncing address is closed for sending until the contact point is re-verified (R-049).
      closed: closed || contact.isBouncing,
    });
  },
});
