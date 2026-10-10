-- module: quality
-- class: expand
-- forward-fix: a parameter changes only through a new config_parameter_versions row (SetConfigParameter, 26 §4.8); this
-- seeds version 1 at the defaults the documents state. Defaults with no documented value are omitted and fail closed
-- with PLATFORM.PARAMETER_MISSING (the C10.* challenge-window and SLA parameters belong to 25 and are seeded there).
--
-- Operational parameters of 16 Quality (16 §2.2 table ranges, §4.1 rates, §4.8.10 thresholds, §4.8.14, §4.9, §4.12,
-- §11). Review policies copy the review/sampling defaults at activation; measurement and jobs read the rest.

do $seed$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      -- Sampling and review policy defaults (16 §4.1, §4.2)
      ('quality.default_sample_rate_bps', 'bps', 'bps', '2000'::jsonb, 'Random review share when a workflow sets none (16 §4.1).'),
      ('quality.ramp_up_full_review_count', 'int', 'submissions', '10'::jsonb, 'First N submissions per author per engagement are fully reviewed (16 §4.1).'),
      ('quality.post_release_full_review_count', 'int', 'submissions', '3'::jsonb, 'Full review for N submissions after a Standard release takes effect (16 §4.1).'),
      ('quality.default_dual_author_rate_bps', 'bps', 'bps', '1000'::jsonb, 'Default share of items authored more than once for overlap (16 §4.1).'),
      ('quality.default_authors_per_overlap_item', 'int', 'authors', '2'::jsonb, 'Authors on an overlap item (16 §4.1).'),
      ('quality.default_referee_double_review_rate_bps', 'bps', 'bps', '500'::jsonb, 'Share of reviews given a second blind Referee (16 §4.2).'),
      ('quality.default_gold_injection_rate_bps', 'bps', 'bps', '200'::jsonb, 'Share of reservations that serve a gold check (16 §4.5).'),
      ('quality.default_gold_item_max_exposures', 'int', 'exposures', '50'::jsonb, 'Most times a gold item is served before retirement review (16 §4.5).'),
      ('quality.rework_cap_rounds', 'int', 'rounds', '2'::jsonb, 'Rework rounds before escalation (16 §4.2).'),
      ('quality.review_reservation_minutes', 'int', 'minutes', '120'::jsonb, 'A reserved review returns to the queue after this (16 §4.2).'),
      ('quality.same_referee_hold_hours', 'int', 'hours', '24'::jsonb, 'A resubmission prefers the prior Referee for this long (16 §4.2).'),
      ('quality.default_calibration_round_size', 'int', 'items', '10'::jsonb, 'Items in a calibration round (16 §4.6).'),
      ('quality.default_calibration_threshold_count', 'int', 'items', '7'::jsonb, 'Matches needed to calibrate (16 §4.6).'),
      ('quality.calibration_ordinal_tolerance_steps', 'int', 'steps', '0'::jsonb, 'Ordinal distance still counted a match (16 §4.6).'),
      ('quality.ordinal_consensus_steps', 'int', 'steps', '1'::jsonb, 'Ordinal spread allowed for a verdict consensus (16 §4.4).'),
      ('quality.calibration_max_replacements', 'int', 'items', '3'::jsonb, 'Disputed/retired round items replaced before a recount (16 §4.6).'),
      -- Agreement and measurement (16 §4.8.10, §4.8.6)
      ('quality.agreement_min_units', 'int', 'units', '30'::jsonb, 'Fewest units for a reportable figure (16 §4.8.10).'),
      ('quality.agreement_preliminary_units', 'int', 'units', '200'::jsonb, 'Units below which a figure is preliminary (16 §4.8.10).'),
      ('quality.min_raters_for_generalisation', 'int', 'raters', '5'::jsonb, 'Raters below which a figure is not generalised (16 §4.8.10).'),
      ('quality.prevalence_flag_bps', 'bps', 'bps', '9000'::jsonb, 'Majority-class share that flags a prevalence problem (16 §4.8.10).'),
      ('quality.bootstrap_replicates', 'int', 'replicates', '2000'::jsonb, 'Cluster bootstrap replicates (16 §4.8.6).'),
      ('quality.confidence_bps', 'bps', 'bps', '9500'::jsonb, 'Confidence level of every interval (16 §4.8.6).'),
      ('quality.alert_consecutive_days', 'int', 'days', '3'::jsonb, 'Consecutive below-target days before a quality alert (16 §4.8.10).'),
      ('quality.fairness_fdr_q_bps', 'bps', 'bps', '1000'::jsonb, 'Benjamini–Hochberg q for cohort fairness tests (16 §4.8.15).'),
      -- Reporting suppression (16 §4.8.10, L-11/L-12)
      ('quality.lab_min_cell_n', 'int', 'units', '5'::jsonb, 'Lab-facing cells below this n are suppressed (16 §4.8.10; C20).'),
      ('quality.per_practitioner_min_items', 'int', 'items', '20'::jsonb, 'Per-practitioner rate cells need this many items (L-12).'),
      ('quality.review_record_min_reviews', 'int', 'reviews', '5'::jsonb, 'Reviews before a period band is shown (16 §4.8.10; E-26).'),
      -- Gold disputes (16 §4.5 GD-1)
      ('quality.min_adjudicators', 'int', 'adjudicators', '2'::jsonb, 'Adjudicators to set a reference value (16 §4.5).'),
      ('quality.gold_dispute_min_raters', 'int', 'raters', '8'::jsonb, 'Raters before GD-1 can fire (16 §4.5).'),
      ('quality.gold_dispute_max_upper_bps', 'bps', 'bps', '5000'::jsonb, 'GD-1: Wilson upper bound of matches below this flags (16 §4.5).'),
      ('quality.gold_dispute_modal_share_bps', 'bps', 'bps', '6000'::jsonb, 'GD-1: modal non-reference share above this flags (16 §4.5).'),
      ('quality.gold_checks_per_practitioner_week', 'int', 'checks', '5'::jsonb, 'Gold checks a practitioner sees per week (16 §4.5).'),
      -- Expert ceiling (16 §4.9)
      ('quality.ceiling_items', 'int', 'items', '100'::jsonb, 'Items sampled for a ceiling measurement (16 §4.9).'),
      ('quality.ceiling_raters_per_item', 'int', 'raters', '3'::jsonb, 'Expert raters per ceiling item (16 §4.9).'),
      ('quality.ceiling_max_rater_share_bps', 'bps', 'bps', '4000'::jsonb, 'Most of a ceiling one rater may contribute (16 §4.9).'),
      ('quality.pooled_ceiling_min_projects', 'int', 'projects', '3'::jsonb, 'Projects before a pooled task-family ceiling is published (16 §4.9.2).'),
      -- Authenticity, lab issues (16 §4.10, §4.11)
      ('quality.investigation_account_days', 'int', 'days', '7'::jsonb, 'Response window after an account request (16 §4.10 AE-1).'),
      ('quality.lab_issue_reopen_days', 'int', 'days', '14'::jsonb, 'Window to reopen a resolved lab issue (16 §3.13).'),
      ('quality.referee_max_queue_share_bps', 'bps', 'bps', '5000'::jsonb, 'Most of an engagement''s review queue one Referee may hold (16 §4.2).')
    ) as t(key, value_type, unit, value, description)
  loop
    insert into platform.config_parameters (key, owner_module, value_type, unit, description)
    values (r.key, 'quality', r.value_type, r.unit, r.description)
    on conflict (key) do update set description = excluded.description, unit = excluded.unit
    returning id into v_id;
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, r.value, pg_catalog.now(), 'Default stated in 16 Quality', '00000000-0000-0000-0000-000000000000')
    on conflict (parameter_id, version_no) do nothing;
  end loop;
end
$seed$;
