-- module: work
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted (a brief type is retired with its status); a parameter changes only through a new config_parameter_versions row (SetConfigParameter, 26 §4.8).
--
-- Module 15, part 3 of 4: reference data the documents define.
--   1. The seeded brief types of 15 §2.3.7 (codes canonical per 35 R-009; UI labels are i18n keys, never
--      "rubric"). Phase per §2.3.7; mobile_capable per §11 Q-13 (pairwise and rubric_grade are the MVP Mobile
--      OK types); allowed purposes are the three the plugin contract names (§2.3.2). Plugin versions are not
--      seeded: work.sync_brief_type_registry registers them at release (R-143), with their schema hashes.
--   2. The operational parameters of 15 §10.3 that carry a default, in platform.config_parameters (00 §12.3).
--      Not seeded: work.time_added_note_threshold_minutes (default "never required", null), work.estimate_alert_ratio
--      (1.3 has no integer value type), work.rate_card_cache_seconds (no default stated); the work.* flags are
--      feature flags (26, ADR-0029).

insert into work.brief_types (code, ui_label_key, allowed_purposes, mobile_capable, available_from, status) values
  ('pairwise',           'brief_type.pairwise',           array['production','qualification','calibration'], true,  'mvp', 'active'),
  ('ranked',             'brief_type.ranked',             array['production','qualification','calibration'], false, 'mvp', 'active'),
  ('rubric_grade',       'brief_type.rubric_grade',       array['production','qualification','calibration'], true,  'mvp', 'active'),
  ('rubric_author',      'brief_type.rubric_author',      array['production','qualification','calibration'], false, 'mvp', 'active'),
  ('reference_response', 'brief_type.reference_response', array['production','qualification','calibration'], false, 'v1',  'active'),
  ('code',               'brief_type.code',               array['production','qualification','calibration'], false, 'v1',  'active'),
  ('composite',          'brief_type.composite',          array['production','qualification','calibration'], false, 'v1',  'active')
on conflict (code) do update
  set ui_label_key = excluded.ui_label_key, mobile_capable = excluded.mobile_capable, available_from = excluded.available_from;

do $seed$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('work.reservation_window_minutes', 'int', 'minutes', '120'::jsonb, 'Reservation slides to last activity plus this window (D-48; 15 §4.7).'),
      ('work.reservation_warning_minutes', 'int', 'minutes', '10'::jsonb, 'Warning before a reservation lapses (W §0.13; 15 §4.7).'),
      ('work.reservation_extend_minutes', 'int', 'minutes', '120'::jsonb, '"Keep holding" extends the reservation by this much (W §0.13).'),
      ('work.qualification_reservation_days', 'int', 'days', '7'::jsonb, 'Qualification briefs stay reserved this long (E-12; 15 §4.12).'),
      ('work.max_active_briefs_per_engagement', 'int', null, '1'::jsonb, 'Active briefs one practitioner may hold per engagement (W-01 Q3; 15 §4.1).'),
      ('work.idle_hold_minutes', 'int', 'minutes', '10'::jsonb, 'No input in the brief for this long holds the Work log (D-48, D-06; 15 §4.5).'),
      ('work.heartbeat_interval_seconds', 'seconds', 'seconds', '60'::jsonb, 'Heartbeat cadence while counting (15 §4.5).'),
      ('work.heartbeat_timeout_seconds', 'seconds', 'seconds', '150'::jsonb, 'A late offline event counts no time beyond the last heartbeat plus this (15 §4.5).'),
      ('work.heartbeat_grace_seconds', 'seconds', 'seconds', '30'::jsonb, 'Silent counting sessions are closed at last heartbeat plus this grace (15 §4.5).'),
      ('work.clock_skew_tolerance_seconds', 'seconds', 'seconds', '5'::jsonb, 'Tolerance added to server-observed spans (15 §4.5).'),
      ('work.draft_lease_ttl_seconds', 'seconds', 'seconds', '45'::jsonb, 'A draft lease seen within this window blocks another tab (15 §4.2).'),
      ('work.autosave_debounce_ms', 'int', 'ms', '800'::jsonb, 'Autosave debounce after the last change to an answer (W §0.5).'),
      ('work.autosave_dirty_interval_seconds', 'seconds', 'seconds', '15'::jsonb, 'Autosave interval while an answer is dirty (W §0.5).'),
      ('work.offline_detect_seconds', 'seconds', 'seconds', '5'::jsonb, 'Save latency that switches the workspace to offline mode (S-09).'),
      ('work.device_draft_ttl_days', 'int', 'days', '7'::jsonb, 'Encrypted device drafts are purged after this (W §0.5).'),
      ('work.returned_draft_retention_days', 'int', 'days', '7'::jsonb, 'Drafts of returned briefs are kept this long (W §0.11; 15 §3.3).'),
      ('work.time_correction_review_threshold_bps', 'bps', 'bps', '5000'::jsonb, 'Corrections above this share of logged time need a human decision (D-48, W-06).'),
      ('work.time_correction_review_business_days', 'int', 'business_days', '2'::jsonb, 'Review window for a pending time correction (D-48).'),
      ('work.offline_submission_grace_minutes', 'int', 'minutes', '30'::jsonb, 'Late offline submission grace after return (S-09; 15 §4.6.1).'),
      ('work.offline_submission_max_age_hours', 'int', 'hours', '72'::jsonb, 'Oldest queued offline submission accepted (S-09; 15 §4.6.1).'),
      ('work.problem_report_ack_business_hours', 'int', 'business_hours', '4'::jsonb, 'Acknowledgement target of a W-08 report (D-48; SLA-PROBLEM-ACK).'),
      ('work.outage_credit_max_minutes', 'int', 'minutes', '240'::jsonb, 'Most outage credit per gap (D-35; 15 §4.13).'),
      ('work.max_answer_bytes', 'int', 'bytes', '262144'::jsonb, 'Largest draft answer (15 §2.2).'),
      ('work.eligibility_max_staleness_seconds', 'seconds', 'seconds', '300'::jsonb, 'Older eligibility projections fall back to the owners'' queries (15 §4.1).'),
      ('work.import_inline_max_rows', 'int', 'rows', '5000'::jsonb, 'Larger item imports run as a durable workflow (15 §4.10).')
    ) as t(key, value_type, unit, value, description)
  loop
    insert into platform.config_parameters (key, owner_module, value_type, unit, description)
    values (r.key, 'work', r.value_type, r.unit, r.description)
    on conflict (key) do update set description = excluded.description, unit = excluded.unit
    returning id into v_id;
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, r.value, pg_catalog.now(), 'Default stated in 15 Work Execution §10.3',
            '00000000-0000-0000-0000-000000000000')
    on conflict (parameter_id, version_no) do nothing;
  end loop;
end
$seed$;
