-- module: ops
-- class: reference
-- forward-fix: parameter versions are never edited; a wrong proposal is withdrawn (WithdrawCommitmentParameter) and a new
-- version proposed. Insert-or-ignore by (param_key, version_no).
--
-- Commitment parameters whose values the architecture documents state (00 §12.3, 25 §2.2.24), seeded as version 1 in
-- status `proposed` only: approval is a two-person act (approver <> proposer, the commitment owner or another function's
-- sign-off holder, with a DR COMMIT/parameter, 25 §3.11), so getParameter keeps failing closed (OPS.PARAMETER_NOT_SET)
-- for every key until a person approves it on A-27. Values are the documents' build defaults ("default adopted per 35
-- R-166") with the decision that owns them in decision_ref.
--   proposed_by is the nil UUID (build default, as for config parameter seeds); is_weakening = false (first version).
--   [decided in build] effective_from = start of the seeding day + 14 days (ops.weakening_notice_days, rec. 14): the
--   ck_commitment_parameters__approved check needs effective_from >= approved_at and a proposal's effective_from never
--   changes, so an unapproved proposal past that date is withdrawn and re-proposed.
--   [decided in build] Representations not spelled out by the documents: booleans as enum ["true","false"];
--   C4.investigation_disclosure_mode as a list of {case_type, mode} objects covering every ops.ts_cases case type (25 §2.2).
-- Keys with no documented value are NOT seeded (reported): C2.min_notice_days.short, C2.min_change_notice_days,
-- C3.min_grace_days.criterion_change, C3.min_grace_days.scope_change, C4.appeal_extension_max_business_days,
-- C4.appeal_sla_target_bps, C5.fraud_standard_of_proof, C5.fraud_approver_roles (threshold), C5.release_sla_business_days,
-- C5.hold_review_sla_business_days, C5.dispute_*, C5.late_credit_bps_per_business_day, C5.late_credit_minimum_minor,
-- C5.late_credit_cap_bps, C5.rail_change_notice_days, C7.forecast_max_age_days, C7.pipeline_only_places_fraction,
-- C10.challenge_sla_business_days, C14.default_daily_exposure_cap_seconds, C14.default_weekly_exposure_cap_seconds,
-- C14.counselling_sessions_offered, C15.idv_vendor_retention_days, C16.document_review_business_days.
-- Aliases left for their owners (one key each must win): C2.notice_days_min (14) vs C2.min_notice_days.long/.short (13);
-- C2.max_client_pause_business_days (32) vs C2.max_pause_business_days (13, seeded); C4.response_window_days (18) vs
-- C4.account_response_window_days (25, seeded).

do $seed$
declare
  r record;
  v_text text;
  v_sha text;
  v_effective timestamptz := pg_catalog.date_trunc('day', pg_catalog.now()) + interval '14 days';
begin
  for r in
    select * from (values
      ('C1.unpaid_step_max_seconds',             'seconds',       '120'::jsonb, null::jsonb, 'D-01', '12 §10.3 (D-01 open: 120 or 300)'),
      ('C2.min_notice_days.long',                'calendar_days', '7',  null, 'D-39', '13 §10.3, 14 Q-10: at least 7 days for engagements over 4 weeks'),
      ('C2.long_engagement_threshold_days',      'calendar_days', '28', null, 'D-39', '13 §10.3, 14 Q-10: "over 4 weeks"'),
      ('C2.max_pause_business_days',             'business_days', '10', null, 'D-03', '13 §10.3 and Q-14, 14 Q-10'),
      ('C2.ending_ack_reminder_days',            'calendar_days', '3',  null, 'D-39', '14 Q-10: reminder 3 days'),
      ('C2.hours_reduction_threshold_bps',       'bps',           '2000', null, 'D-03', '14 Q-10: reduction threshold 20%'),
      ('C2.wind_down_expected_hours_rule',       'enum',          '"higher_of"', '["offer_hours","trailing_4_week_average","higher_of"]', 'D-27', '35 R-105, 17 §2.2'),
      ('C3.min_grace_days.clarification',        'business_days', '3',  null, 'D-44', '13 §10.3: 3 business days for minor changes (A-09)'),
      ('C3.min_grace_days.threshold_change',     'calendar_days', '7',  null, 'D-44', '13 §10.3: 7 days for threshold changes (A-09)'),
      ('C3.min_grace_days.safety_urgent',        'calendar_days', '0',  null, 'D-44', '13 §10.3: urgent 0 with Legal approval'),
      ('C4.appeal_sla_business_days',            'business_days', '10', null, 'D-39', '25 §2.2.24'),
      ('C4.account_response_window_days',        'calendar_days', '7',  null, 'D-39', '25 §2.2.24'),
      ('C4.appeal_levels_max',                   'integer',       '1',  null, 'D-50', '18 Q-6: one further review on new evidence'),
      ('C4.permitted_interim_scopes',            'list',          '["engagement","new_briefs","referee"]', '["engagement","new_briefs","referee"]', 'D-04', '25 §2.2.24, 35 R-108'),
      ('C4.investigation_disclosure_mode',       'list',          '[{"case_type":"fraud","mode":"at_proposal"},{"case_type":"account_sharing","mode":"at_proposal"},{"case_type":"impersonation","mode":"at_proposal"},{"case_type":"undisclosed_ai_use","mode":"at_opening"},{"case_type":"confidentiality","mode":"at_opening"},{"case_type":"harassment","mode":"at_opening"}]', null, 'D-04', '25 §2.2.24, 35 R-108'),
      ('C4.interim_breach_action',               'enum',          '"auto_lift_unless_renewed"', '["auto_lift_unless_renewed"]', 'D-04', '25 §2.2.24, 35 R-106'),
      ('C4.protective_lock_notify_minutes',      'minutes',       '60', null, null, '25 §2.2.24 (A-21)'),
      ('C4.protective_lock_review_business_days','business_days', '1',  null, null, '25 §2.2.24 (A-21)'),
      ('C5.hold_max_unnotified_hours',           'hours',         '24', null, 'D-05', '25 §2.2.24, 35 R-095'),
      ('C5.hold_breach_action',                  'enum',          '"auto_release_unless_renewed"', '["auto_release_unless_renewed"]', 'D-05', '25 §2.2.24, 35 R-106'),
      ('C5.late_credit_applies_to_released_holds','enum',         '"true"', '["true","false"]', 'D-28', '17 Q-PAY-03: applies to released holds'),
      ('C6.public_min_n',                        'integer',       '30', null, null, '20 §10'),
      ('C6.public_min_projects',                 'integer',       '3',  null, null, '20 §10'),
      ('C6.freeze_settle_business_days',         'business_days', '10', null, null, '20 §10'),
      ('C6.freeze_due_business_days',            'business_days', '20', null, null, '20 §10'),
      ('C6.publish_due_business_days',           'business_days', '25', null, null, '20 §10'),
      ('C7.forecast_horizon_weeks',              'integer',       '8',  null, 'D-41', '14 §4 (default 8 weeks)'),
      ('C7.intake_lookahead_weeks',              'integer',       '4',  null, 'D-41', '14 §4 (default 4 weeks)'),
      ('C7.wait_slip_notify_days',               'calendar_days', '7',  null, 'D-41', '14 §4 (default 7)'),
      ('C10.challenge_window_days',              'calendar_days', '7',  null, 'D-39', '16 §2.2 (default 7)'),
      ('C11.description_approval_business_days', 'business_days', '5',  null, null, '19 §10'),
      ('C11.letter_sign_business_days',          'business_days', '5',  null, null, '19 §10'),
      ('C14.welfare_ack_hours',                  'hours',         '24', null, null, '25 §2.2.24 (SLA-WELFARE)'),
      ('C15.breach_notice_hours',                'hours',         '72', null, 'D-84', '30 §16, 35 R-131 [Legal]'),
      ('C15.screening_recording_retention_days', 'calendar_days', '30', null, 'D-08', '12 §10.3, 35 R-132 (provisional)'),
      ('C16.lab_breach_notice_hours',            'hours',         '72', null, 'D-84', '30 §16, 35 R-131 [Legal]; never longer than a signed DPA'),
      ('C18.promotion_decision_business_days',   'business_days', '10', null, null, '19 §10'),
      ('C18.promotion_calibration_attempts_max', 'integer',       '2',  null, null, '19 §10'),
      ('C19.terms_change_notice_days',           'calendar_days', '30', null, null, '23 §4 (default 30, S-13)')
    ) as t(param_key, value_type, value, allowed_values, decision_ref, source)
  loop
    v_text := 'Build default proposed from the architecture documents (' || r.source || '). Pending approval by a second '
              || 'person under 25 §3.11; until approved, getParameter fails closed.';
    v_sha := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text, 'UTF8')), 'hex');
    if to_regclass('ops.case_texts') is not null then
      execute 'insert into ops.case_texts (sha256, body) values ($1, $2) on conflict (sha256) do nothing' using v_sha, v_text;
    end if;
    insert into ops.commitment_parameters (param_key, commitment_id, version_no, value, value_type, allowed_values, is_weakening,
                                           effective_from, status, rationale_sha256, proposed_by, decision_ref)
    select r.param_key, c.id, 1, r.value, r.value_type, r.allowed_values, false, v_effective, 'proposed', v_sha,
           '00000000-0000-0000-0000-000000000000', r.decision_ref
      from ops.commitments c
     where c.code = pg_catalog.split_part(r.param_key, '.', 1)
    on conflict (param_key, version_no) do nothing;
  end loop;
end
$seed$;
