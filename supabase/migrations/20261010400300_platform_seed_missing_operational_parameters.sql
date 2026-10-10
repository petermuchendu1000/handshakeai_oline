-- module: platform
-- class: expand
-- forward-fix: a parameter's value is changed by `platform.SetConfigParameter`, never by editing this migration;
-- these rows only make the key exist, so the command that reads it can run at all.
--
-- A sweep of every `getParameter` key read in module code against the keys any migration actually seeds (26
-- §4.8 item 1, 00 §12.3). The failure this closes is always the same and always at runtime on a clean database:
-- a command reads a key nothing creates, `platform.get_parameter` returns no row, and the command fails closed
-- with PARAMETER_MISSING. It never shows up at build time, and it never shows up on a database somebody has
-- hand-patched — which is exactly how these three survived: they existed in the shared local stack because an
-- agent inserted them by hand to finish a verification, and would have vanished at the next `db reset`.
--
-- Seeded here, with their sources:
--   staffing.waitlist_subscribe_limit            5     rate limit for M-19 "Notify me" (14 §8 Turnstile path)
--   staffing.waitlist_subscribe_window_seconds   3600  the window that limit applies over
--   staffing.waitlist_unconfirmed_ttl_hours      72    14 §2.2 and 34 §4.2 name this key for deleting
--                                                      unconfirmed waitlist rows; neither states the number
--
-- [decided in build] 14 and 34 name all three keys but state no values, so the numbers are the ones the public
-- waitlist is already being exercised with (5 subscribes per hour per hashed subject; unconfirmed rows kept 3
-- days). They are operational limits, not commitments: `SetConfigParameter` changes any of them with an audit
-- row and no sign-off, and nothing in UI copy states them. Module 14 should adopt the keys and set the values it
-- wants; this migration only stops the command failing closed on a clean database.
--
-- NOT seeded here, deliberately, and reported to their owners instead — each is read by a command but has no
-- value in any document, and inventing one would be inventing a figure (CLAUDE.md principle 5):
--   ops.harmful_report_rate_alert_bps        25 §7 marks it "(v1)" with no number            → 25
--   staffing.availability_factor_default_bps 14 §1373 names it, no number                    → 14
--   staffing.availability_factor_floor_bps   14 §1373 names it, no number                    → 14
--   staffing.availability_factor_min_n       14 §1373 names it, no number                    → 14
--   staffing.offer_expiry_days               14 §2.2 names it, no number                     → 14
--   staffing.parity_min_n                    14 F10 gives the ratio floor (8000), not min_n  → 14
--   quality.lab_issue_first_response_hours   16 §11 Q-11 is still open                       → 16
--   quality.referee_calibration_valid_days   16 §2060 names it, no number                    → 16
-- The two `quality.*` keys are additionally 16's to seed because 16's own pgTAP asserts an exact count of
-- `quality.%` parameters, so a row added from outside 16's migration would fail a test 16 owns.
--
-- `work.time_added_note_threshold_minutes` is correctly absent: 15 §2235 gives it the value `null` ("never
-- required", D-06) and 15's own reader treats a missing row as "no note required". Seeding it would change
-- behaviour, not fix a gap.

create or replace function platform._seed_parameter_v3(p_key text, p_value_type text, p_unit text, p_value jsonb,
                                                      p_description text, p_source text, p_is_public boolean default false)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into platform.config_parameters (key, owner_module, value_type, unit, description, is_public)
  values (p_key, pg_catalog.split_part(p_key, '.', 1), p_value_type, p_unit, p_description, p_is_public)
  on conflict (key) do update set description = excluded.description, unit = excluded.unit
  returning id into v_id;
  if v_id is null then
    select id into v_id from platform.config_parameters where key = p_key;
  end if;
  insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
  values (v_id, 1, p_value, pg_catalog.now(), 'Build default from ' || p_source, '00000000-0000-0000-0000-000000000000')
  on conflict (parameter_id, version_no) do nothing;
end;
$$;

select platform._seed_parameter_v3('staffing.waitlist_subscribe_limit', 'int', null, '5',
  'Waitlist subscribes allowed per hashed subject per window (M-19 "Notify me").', '14 §8; value decided in build');
select platform._seed_parameter_v3('staffing.waitlist_subscribe_window_seconds', 'int', 'seconds', '3600',
  'Window the waitlist subscribe limit applies over.', '14 §8; value decided in build');
select platform._seed_parameter_v3('staffing.waitlist_unconfirmed_ttl_hours', 'int', 'hours', '72',
  'Unconfirmed waitlist rows are hard-deleted after this long (category subscriber_contact).', '14 §2.2, 34 §4.2; value decided in build');

drop function platform._seed_parameter_v3(text, text, text, jsonb, text, text, boolean);

select platform.apply_schema_ownership('platform');
