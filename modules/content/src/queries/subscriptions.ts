/**
 * `content.GetSubscriptionContact` (22, system): the facts behind the content subscription notices.
 *
 * 22 cannot send a confirmation email without this. A `visitor` recipient has no account, so the address is read
 * here at send time rather than carried in the event (22 §3.6, 00 §9.1) — `content.subscription.pending` carries
 * only the subscription id and the topic.
 *
 * Two things this deliberately does NOT do. It does not build an absolute URL: it returns the confirm and
 * unsubscribe **tokens**, and the template's `ctaRoute` is filled with them and prefixed with the origin 22
 * resolves for the recipient kind (`CommsOrigins.public` for a visitor), so the link lands on the public host
 * without this module having to know that host. And it does not send to an address that is already confirmed:
 * `stillRelevant: false` cancels the send, which is also what stops "already subscribed" from being observable.
 */
import { defineQuery, ok, parseTypedId } from '@pantheons/kernel';
import { GetSubscriptionContact } from '@pantheons/contracts/content';
import { subscriptionToken } from '../commands/engagement';
import { findSubscription } from '../infra/subscriptions-repo';
import { sql } from '../infra/sql';

/** A row that can still be written to: an unsubscribed subscriber has no address to give. */
const SENDABLE = new Set(['pending_confirmation', 'active']);

export const getSubscriptionContact = defineQuery(GetSubscriptionContact, {
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    // 22 passes the triggering event; the subscription is its aggregate, and the typed id in the payload is the
    // fallback. A cancelled send is `stillRelevant: false`, never a failure: a failure would retry forever.
    const event = input.event;
    if (event === null) return ok({ facts: {}, stillRelevant: false });
    const fromPayload = parseTypedId(String(event.payload['subscription_id'] ?? ''), 'ups');
    const subscriptionId = fromPayload?.uuid ?? event.aggregate.id;

    const sub = await findSubscription(ctx.tx, subscriptionId);
    if (sub === null || !SENDABLE.has(sub.status)) return ok({ facts: {}, stillRelevant: false });

    // `update_subscriptions.email` is the address a visitor gave; a signed-in subscriber has none stored and is
    // reached through their account instead.
    const rows = await sql(ctx.tx)<{ email: string | null }[]>`
      select email from content.update_subscriptions where id = ${subscriptionId}`;
    const email = rows[0]?.email ?? null;
    if (email === null && sub.userId === null) return ok({ facts: {}, stillRelevant: false });

    const confirmToken = await subscriptionToken(sub.id, sub.topic);
    return ok({
      recipients: [{
        userId: sub.userId,
        kind: 'visitor' as const,
        email,
        emailSha256: sub.emailSha256,
      }],
      facts: {
        subscription_id: sub.id,
        topic: sub.topic,
        // The same keyed value the confirm and unsubscribe routes check; it lives only in the email.
        confirm_token: sub.status === 'pending_confirmation' ? confirmToken : '',
        unsubscribe_token: confirmToken,
      },
      // A confirmation is only still wanted while the subscription is waiting for it.
      stillRelevant: sub.status === 'pending_confirmation',
    });
  },
});
