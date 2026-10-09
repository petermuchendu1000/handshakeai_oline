-- module: comms
-- class: reference
-- forward-fix: parameter and flag values change only through new versions (SetConfigParameter / SetFeatureFlag, 26 §4.8).
--
-- Module 22 build: the operational parameters 22 reads (§4.3, §4.6, §7) and the v1 channel flags (S-29, S-30).
-- The static support route and the release-authored templates are mirrored from code by comms.SyncCatalogue (22 §2.2). Values 22 states carry their source; the rest are
-- "[decided in build]" conservative choices, reported, and change only by a new parameter version.

do $seed$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('comms.resend_daily_limit', 'int', 'emails', '100'::jsonb, false, 'Resend free tier emails per UTC day (22 §4.3; 02 row 9). Raise to the Pro value after the upgrade.'),
      ('comms.resend_monthly_limit', 'int', 'emails', '3000'::jsonb, false, 'Resend free tier emails per month (22 §4.3).'),
      ('comms.resend_daily_reserve', 'int', 'emails', '30'::jsonb, false, 'Daily slots kept for p0 sign-in/security and p1 rights emails (22 §4.3).'),
      ('comms.resend_nudge_headroom', 'int', 'emails', '20'::jsonb, false, 'p3/p4 sends stop when fewer than this many slots remain (22 §4.3).'),
      ('comms.budget_alert_bps', 'bps', 'bps', '7000'::jsonb, false, 'Usage share that raises the 70% budget alert (22 §4.3).'),
      ('comms.upgrade_day_sends', 'int', 'emails', '80'::jsonb, false, 'A day above this records the Resend Pro upgrade trigger (02 row 9).'),
      ('comms.upgrade_month_sends', 'int', 'emails', '2400'::jsonb, false, 'A month above this records the Resend Pro upgrade trigger (02 row 9).'),
      ('comms.max_send_attempts', 'int', null, '5'::jsonb, false, 'Provider attempts per email before it fails (22 §3.2 backoff 1, 5, 15, 60 min). Decided in build.'),
      ('comms.rights_email_alert_minutes', 'int', 'minutes', '60'::jsonb, false, 'A rights email not sent after this raises a P1 alert (22 §7 comms.rights_delivery_watch).'),
      ('comms.reply_route_days', 'int', 'days', '30'::jsonb, false, 'Lifetime of a per-message reply address (22 §2.2 reply_routes). Decided in build: 30 days, the reopen window of 24 is shorter.'),
      ('comms.webhook_endpoints_per_lab', 'int', null, '10'::jsonb, false, 'Webhook endpoints a lab may register (L-17). Decided in build.'),
      ('comms.webhook_max_attempts', 'int', null, '8'::jsonb, false, 'Attempts per lab webhook delivery (22 §3.5: backoff 30 s to 12 h).'),
      ('comms.webhook_disable_after_failures', 'int', null, '20'::jsonb, false, 'Consecutive failures over at least 24 h that disable an endpoint (22 §3.5). Decided in build.'),
      ('comms.webhook_secret_overlap_hours', 'int', 'hours', '24'::jsonb, false, 'Hours the previous webhook secret keeps signing after a rotation (22 §3.5).'),
      ('comms.webhook_download_url_minutes', 'int', 'minutes', '15'::jsonb, false, 'Lifetime of signed download URLs in webhook payloads (22 §4.6).'),
      ('comms.push_daily_cap', 'int', null, '3'::jsonb, false, 'Push notifications per user per day, v1 (S-29). Decided in build.'),
      ('comms.resend_requests_per_second', 'int', null, '2'::jsonb, false, 'Resend API requests per second (22 §4.4; Resend default rate limit).')
    ) as t(key, value_type, unit, value, is_public, description)
  loop
    insert into platform.config_parameters (key, owner_module, value_type, unit, description, is_public)
    values (r.key, 'comms', r.value_type, r.unit, r.description, r.is_public)
    on conflict (key) do update set description = excluded.description, unit = excluded.unit, is_public = excluded.is_public
    returning id into v_id;
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, r.value, pg_catalog.now(), 'Build default from 22 and 35 R-166', '00000000-0000-0000-0000-000000000000')
    on conflict (parameter_id, version_no) do nothing;
  end loop;

  for r in
    select * from (values
      ('comms.push', 'release', false, 'Web Push channel (S-29, D-81, v1); off until a push provider is wired.'),
      ('comms.sms', 'release', false, 'SMS channel (S-29, D-52, v1); off until an SMS provider is contracted (02).'),
      ('comms.chat', 'release', false, 'Slack/Teams lab chat integrations (S-30, D-59, v1).'),
      ('comms.lab_webhooks', 'release', true, 'Lab webhooks (L-17, 22 §4.6); a kill switch for outbound deliveries.')
    ) as t(key, kind, default_on, description)
  loop
    insert into platform.feature_flags (key, owner_module, kind, description)
    values (r.key, 'comms', r.kind, r.description)
    on conflict (key) do nothing
    returning id into v_id;
    if v_id is not null then
      insert into platform.feature_flag_versions (flag_id, version_no, rules, reason, set_by_user_id)
      values (v_id, 1, pg_catalog.jsonb_build_object('default', r.default_on), 'Build default from 22', '00000000-0000-0000-0000-000000000000');
    end if;
  end loop;
end
$seed$;

select platform.apply_schema_ownership('comms');
