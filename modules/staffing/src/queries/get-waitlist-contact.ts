/**
 * staffing.GetWaitlistContact (14 §5.2; 22 system). The facts query behind `staffing.waitlist_confirm` (M-19) and
 * `staffing.waitlist_opening` (M-04): the visitor's address at send time, and the one-click tokens.
 *
 * It answers **22's facts contract** (`factsQueryOutputSchema`): `recipients` because both types are `visitor` /
 * `requester` and a requester's address is read here rather than carried in the event (22 §3.6), and `facts` for
 * the variables the templates name. Anything else is `COMMS.FACTS_UNAVAILABLE (OUTPUT_SHAPE)` at the subscriber,
 * which sends nothing — so the shape is the feature.
 *
 * The confirm and unsubscribe tokens are keyed MACs of the subscription id (the pepper never leaves the server
 * runtime), so a token lives only in the email and the database keeps its hash (§2.2 `confirm_token_sha256`). They
 * are returned as **tokens**, not paths: the template owns the link, and the CTA is the confirm route, which is the
 * only thing that moves a subscription out of `pending_confirmation`.
 */
import { defineQuery, ok, parseTypedId } from '@pantheons/kernel';
import { GetWaitlistContact } from '@pantheons/contracts/staffing';
import { isSystemActor } from '../domain/authz';
import type { WaitlistTokens } from '../flows/ports';
import { sql } from '../infra/db';
import { ProfileGetTaxonomy } from '../infra/external';
import { contactFor } from '../infra/waitlist-repo';

/** An address that can still be written to: a row already unsubscribed or suppressed has none to give (C22). */
const SENDABLE = new Set(['pending_confirmation', 'confirmed', 'notified']);

export function makeGetWaitlistContact(tokens: () => WaitlistTokens) {
  return defineQuery(GetWaitlistContact, {
    authorize: isSystemActor,
    handler: async (ctx, input) => {
      // 22 passes the triggering event; the subscription is its aggregate (`aggregateId` at emit), and the typed id
      // in the payload is the fallback. `stillRelevant: false` cancels the send rather than failing the subscriber.
      const event = input.event;
      if (event === null) return ok({ facts: {}, stillRelevant: false });
      const fromPayload = parseTypedId(String(event.payload['subscription_id'] ?? ''), 'wls');
      const subscriptionId = fromPayload?.uuid ?? event.aggregate.id;

      const c = await contactFor(ctx.tx, subscriptionId);
      if (c === null || c.email === null || !SENDABLE.has(c.status)) return ok({ facts: {}, stillRelevant: false });

      const panel = c.panelId
        ? (await sql(ctx.tx)<{ slug: string; field_id: string; email_hmac: string }[]>`
            select p.slug, p.field_id, s.email_hmac
              from staffing.waitlist_subscriptions s join staffing.panels p on p.id = s.panel_id
             where s.id = ${subscriptionId}`)[0]
        : (await sql(ctx.tx)<{ slug: null; field_id: null; email_hmac: string }[]>`
            select null::text as slug, null::uuid as field_id, email_hmac from staffing.waitlist_subscriptions where id = ${subscriptionId}`)[0];
      if (!panel) return ok({ facts: {}, stillRelevant: false });

      // The panel's human name is its field's label in 11's published taxonomy — staffing stores a copy key
      // (`panels.display_name_key`), which is not something to put in an email. 11 unavailable ⇒ the slug, which is
      // at least the visitor's own words from the form; never an invented label.
      const taxonomy = await ctx.query(ProfileGetTaxonomy, ctx.tx, {});
      const field = taxonomy.ok && panel.field_id !== null ? taxonomy.value.fields.find((f) => f.id === panel.field_id) : undefined;
      const panelName = field?.label ?? panel.slug ?? 'the panel you asked about';

      const t = tokens();
      return ok({
        recipients: [{ userId: null, kind: 'visitor' as const, email: c.email, emailSha256: panel.email_hmac }],
        facts: {
          panel_name: panelName,
          field_slug: field?.slug ?? panel.slug ?? '',
          confirm_token: c.status === 'pending_confirmation' ? await t.confirmToken(subscriptionId) : '',
          unsubscribe_token: await t.unsubscribeToken(subscriptionId),
          opened_on: event.occurredAt.slice(0, 10),
        },
        subject: { type: 'waitlist_subscription', id: subscriptionId },
        stillRelevant: input.typeKey !== 'staffing.waitlist_confirm' || c.status === 'pending_confirmation',
      });
    },
  });
}
