-- module: comms
-- class: reference
-- forward-fix: catalogue rows are upserted by key and never deleted; a wrong row is corrected by a later reference
-- migration (or the release sync, 35 R-143) and a removed type is set `retired`.
--
-- Adds the one notification type 23's double opt-in needs: `content.subscription_confirm` (22 §2.2, §5.4;
-- 23 §5.3). Until it existed, `content.subscription.pending` had no consumer — a visitor who asked for content
-- updates was recorded as `pending` and then never heard from, so the subscription could not be confirmed and
-- the address could not legally be mailed. `arch check` reported it as a published event with no subscriber.
--
-- Shape notes (all read from 23's contracts, nothing invented here):
--   * audience `any` / recipient rule `requester`: the subscriber is a visitor with no account, so the address
--     comes from the facts query at send time and is never in the event payload (00 §9.1). Same shape as
--     `staffing.waitlist_confirm`.
--   * facts query `content.GetSubscriptionContact`: answers 22's `factsQueryOutputSchema` with
--     `recipients: [{ kind: 'visitor', email, … }]` plus `confirm_token` and `unsubscribe_token`. The facts are
--     TOKENS, not URLs: the template owns the link as a `ctaRoute`, and 22 prefixes it with `CommsOrigins.public`
--     because the recipient kind is `visitor`. Nothing here needs to know the public host.
--   * email only, `p2_transactional`, category `product_news`: a confirmation is transactional (it is the reply to
--     a request the person just made), but it belongs to the product-news topics, which is what E-48/M-41 show.
--     No `in_app` channel is possible — there is no account to show a card in — so `in_app_group` derives to null.
--   * `status = 'active'`: not deferrable. `content.ownership_update` and `content.subprocessors_update` are MVP
--     and active, and both go only to CONFIRMED topic subscribers, so a deferred confirm type would leave every
--     MVP subscription stuck at `pending` for ever.
--   * no `resolve_on_events` and no dedupe window: one send per `content.subscription.pending` event, and an
--     address that is already confirmed is cancelled by the facts query answering `stillRelevant: false`, not by
--     a dedupe window here.
--
-- The `… as (values …)` + `insert into comms.notification_types` shape is load-bearing: it is what
-- `modules/comms/scripts/catalogue-from-seed.mjs` parses to regenerate `catalogue.generated.ts`, and the unit
-- test `catalogue.matches_seed` fails if the generated file and these migrations disagree. Keep the 20 columns
-- in this order.

with rows (key, audience, recipient_rule, category, priority_class, default_channels, allowed_channels, locked_channels,
           is_lock_screen_private, is_action_needed, trigger_events, resolve_on_events, condition_query, facts_query,
           linked_page_id, commitments, required_variables, dedupe_window_seconds, digestible, status) as (values
  ('content.subscription_confirm', 'any', 'requester', 'product_news', 'p2_transactional', '{email}', '{email}', '{}', false, false,
   '{content.subscription.pending}', '{}', null, 'content.GetSubscriptionContact', 'M-41', '{}', '{}', 0, false, 'active')
)
insert into comms.notification_types (key, audience, category, in_app_group, priority_class, default_channels, allowed_channels,
  locked_channels, respects_quiet_hours, is_lock_screen_private, is_action_needed, trigger_events, recipient_rule, facts_query,
  condition_query, resolve_on_events, dedupe_window_seconds, digestible, linked_page_id, commitments, required_variables,
  catalogue_version, status, synced_at)
select r.key, r.audience, r.category,
       case when not ('in_app' = any (r.allowed_channels::text[])) then null
            when r.is_action_needed then 'action_needed'
            when r.category in ('pay','standing','engagements') then r.category
            else 'other' end,
       r.priority_class, r.default_channels::text[], r.allowed_channels::text[], r.locked_channels::text[],
       r.priority_class not in ('p0_auth_security','p1_rights'),
       r.is_lock_screen_private, r.is_action_needed, r.trigger_events::text[], r.recipient_rule, r.facts_query,
       r.condition_query, r.resolve_on_events::text[], r.dedupe_window_seconds, r.digestible, r.linked_page_id,
       r.commitments::text[], r.required_variables::text[], 1, r.status, now()
  from rows r
on conflict (key) do update
  set audience = excluded.audience, category = excluded.category, in_app_group = excluded.in_app_group,
      priority_class = excluded.priority_class, default_channels = excluded.default_channels,
      allowed_channels = excluded.allowed_channels, locked_channels = excluded.locked_channels,
      respects_quiet_hours = excluded.respects_quiet_hours, is_lock_screen_private = excluded.is_lock_screen_private,
      is_action_needed = excluded.is_action_needed, trigger_events = excluded.trigger_events,
      recipient_rule = excluded.recipient_rule, facts_query = excluded.facts_query,
      condition_query = excluded.condition_query, resolve_on_events = excluded.resolve_on_events,
      dedupe_window_seconds = excluded.dedupe_window_seconds, digestible = excluded.digestible,
      linked_page_id = excluded.linked_page_id, commitments = excluded.commitments,
      required_variables = excluded.required_variables, status = excluded.status, synced_at = excluded.synced_at;
