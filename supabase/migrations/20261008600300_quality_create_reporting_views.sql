-- module: quality
-- class: expand
-- forward-fix: a breaking change creates `rv_<name>_v2`; the old view stays until no Ledger definition version pins it (20 §8.2 rule 1).
--
-- Module 16 Quality, part 4 of 4: reporting views for 20 Open Ledger (16 §2.2 "Reporting views"; 34 §6.3
-- catalogue; 20 §8.2 contract; 35 R-007, R-008). Every view is `security_invoker`, `security_barrier`, row-grain,
-- pseudonymous (typed-ID uuids only, no free text, no names), readable by app_system only, and exposes the event
-- instant and `recorded_at` of each row so "state as of T" is computable (20 §8.2 rule 4).
--   rv_project_agreement      one row per panel_agreement snapshot of a project scope from a completed run,
--                             with `is_latest_for_scope` (LG-IAA)
--   rv_project_gold_accuracy  one row per gold_accuracy snapshot of a project scope (LG-GOLD)
--   rv_review_challenges      one row per decisive review and one per challenge, with the SLA clock id
--                             (LG-REF-REV, LG-CHAL-SLA; 34 §6.3 "must become one row per decisive review and
--                             challenge with clock_id")
--   rv_review_coverage        one row per assessment: stratum, π and the Hájek weight 10000/π (L-11, A-11)

create view quality.rv_project_agreement with (security_invoker = true, security_barrier = true) as
select s.id as snapshot_id,
       s.run_id,
       s.lab_org_id,
       s.project_id,
       s.field_id,
       s.standard_version_id,
       s.unit_key,
       s.period_start,
       s.period_end,
       r.as_of,
       r.completed_at as run_completed_at,
       s.coefficient,
       s.scale_kind,
       s.value,
       s.ci_low,
       s.ci_high,
       s.ci_method,
       s.confidence_bps,
       s.n_units,
       s.n_items,
       s.n_raters,
       s.prevalence_flag,
       s.ceiling_kind,
       coalesce(cs.value, cr.value_bps / 10000.0)::numeric(9,6) as ceiling_value,
       s.ceiling_snapshot_id,
       s.ceiling_reference_id,
       s.ceiling_status,
       s.delta_vs_ceiling,
       s.delta_ci_low,
       s.delta_ci_high,
       s.target_value,
       s.target_status,
       s.reporting_state,
       s.method_version_id,
       m.method_key,
       m.version_no as method_version_no,
       s.input_sha256,
       s.recorded_at,
       (row_number() over (partition by s.project_id, coalesce(s.unit_key, ''), s.period_start, s.period_end
                           order by r.completed_at desc, s.recorded_at desc) = 1) as is_latest_for_scope
  from quality.agreement_snapshots s
  join quality.agreement_runs r on r.id = s.run_id and r.status = 'completed'
  join quality.agreement_methods m on m.id = s.method_version_id
  left join quality.agreement_snapshots cs on cs.id = s.ceiling_snapshot_id
  left join quality.ceiling_references cr on cr.id = s.ceiling_reference_id
 where s.metric_kind = 'panel_agreement' and s.scope_kind = 'project';
comment on view quality.rv_project_agreement is 'LG-IAA source: project-scope panel agreement snapshots with CI, n, ceiling and method version (16 §2.2, 34 §6.3).';

create view quality.rv_project_gold_accuracy with (security_invoker = true, security_barrier = true) as
select s.id as snapshot_id,
       s.run_id,
       s.lab_org_id,
       s.project_id,
       s.field_id,
       s.standard_version_id,
       s.unit_key,
       s.period_start,
       s.period_end,
       r.as_of,
       r.completed_at as run_completed_at,
       s.coefficient,
       s.value,
       s.ci_low,
       s.ci_high,
       s.ci_method,
       s.confidence_bps,
       s.n_units,
       s.n_items,
       s.n_raters,
       s.n_eff,
       s.target_value,
       s.target_status,
       s.reporting_state,
       s.method_version_id,
       m.method_key,
       m.version_no as method_version_no,
       s.input_sha256,
       s.recorded_at,
       (row_number() over (partition by s.project_id, coalesce(s.unit_key, ''), s.period_start, s.period_end
                           order by r.completed_at desc, s.recorded_at desc) = 1) as is_latest_for_scope
  from quality.agreement_snapshots s
  join quality.agreement_runs r on r.id = s.run_id and r.status = 'completed'
  join quality.agreement_methods m on m.id = s.method_version_id
 where s.metric_kind = 'gold_accuracy' and s.scope_kind = 'project';
comment on view quality.rv_project_gold_accuracy is 'LG-GOLD source: project-scope reference-verdict accuracy snapshots with the CI as recorded (16 §2.2, 34 §6.3).';

create view quality.rv_review_challenges with (security_invoker = true, security_barrier = true) as
select 'decisive_review'::text as row_kind,
       rv.id as review_id,
       null::uuid as challenge_id,
       rv.lab_org_id,
       p.project_id,
       a.engagement_id,
       rv.field_id,
       a.purpose,
       rv.review_kind,
       rv.decision,
       rv.band,
       rv.decided_at as event_at,
       a.challenge_window_closes_at,
       null::text as subject_type,
       null::text as challenge_status,
       null::timestamptz as submitted_at,
       null::timestamptz as challenge_decided_at,
       null::text as outcome,
       null::text as effect_on_assessment,
       null::boolean as on_time,
       null::uuid as sla_clock_id,
       null::text as assignment_rule,
       rv.updated_at as recorded_at
  from quality.reviews rv
  join quality.submission_assessments a on a.id = rv.assessment_id
  left join quality.review_policies p on p.id = a.review_policy_id
 where rv.is_decisive and rv.status = 'decided' and rv.review_kind in ('standard','escalation')
   and rv.decision in ('approved','rework_requested','not_accepted')
union all
select 'challenge'::text,
       c.review_id,
       c.id,
       c.lab_org_id,
       p.project_id,
       a.engagement_id,
       c.field_id,
       a.purpose,
       rv.review_kind,
       rv.decision,
       rv.band,
       coalesce(c.decided_at, c.submitted_at),
       a.challenge_window_closes_at,
       c.subject_type,
       c.status,
       c.submitted_at,
       c.decided_at,
       d.outcome,
       d.effect_on_assessment,
       d.on_time,
       c.sla_clock_id,
       c.assignment_rule,
       coalesce(d.recorded_at, c.updated_at)
  from quality.challenges c
  left join quality.challenge_decisions d on d.challenge_id = c.id
  left join quality.reviews rv on rv.id = c.review_id
  left join quality.submission_assessments a on a.id = rv.assessment_id
  left join quality.review_policies p on p.id = a.review_policy_id
 where c.status in ('submitted','assigned','decided','withdrawn');
comment on view quality.rv_review_challenges is 'LG-REF-REV, LG-CHAL-SLA source: one row per decisive review and per challenge with its SLA clock (16 §2.2, 34 §6.3, 35 R-008). Challenges never count against the challenger: no practitioner column (Q-INV-16).';

create view quality.rv_review_coverage with (security_invoker = true, security_barrier = true) as
select a.id as assessment_id,
       a.lab_org_id,
       p.project_id,
       a.engagement_id,
       a.field_id,
       a.brief_type,
       a.purpose,
       a.sampling_reason,
       a.inclusion_probability_bps,
       a.is_sampled,
       case when a.inclusion_probability_bps > 0 then 10000.0 / a.inclusion_probability_bps end::numeric(12,4) as hajek_weight,
       a.status,
       a.rework_round,
       a.review_policy_id,
       a.created_at as event_at,
       a.decided_at,
       a.updated_at as recorded_at
  from quality.submission_assessments a
  left join quality.review_policies p on p.id = a.review_policy_id
 where a.purpose in ('production','pilot');
comment on view quality.rv_review_coverage is 'Sampling coverage by stratum with inclusion probability and Hájek weight (16 §2.2, §4.8.13; L-11, A-11).';

revoke all on quality.rv_project_agreement, quality.rv_project_gold_accuracy, quality.rv_review_challenges,
  quality.rv_review_coverage from public, anon, authenticated, writer_quality;
grant select on quality.rv_project_agreement, quality.rv_project_gold_accuracy, quality.rv_review_challenges,
  quality.rv_review_coverage to app_system;

select platform.apply_schema_ownership('quality');
