-- module: quality
-- class: expand
-- forward-fix: tables are created once; a wrong constraint is replaced by a later expand migration (new constraint added `not valid`, then validated), never by editing ledger rows.
--
-- Module 16 Quality, part 1 of 4: every table of 16 §2.2 (MVP and v1) and the v2 tables of §2.2 "Deferred tables",
-- with columns, constraints, indexes, classification comments and PII tags. Guards (state machines, C3, C5, C10,
-- C16, append-only) are in part 2, RLS helpers, policies and grants in part 3, reporting views in part 4.
-- Sources: 16 §2.2, §3, §4, §6.2, §10.1; 00 §3–§8; 34 §4.2 (retention categories); 35 R-008, R-012, R-021,
-- R-027, R-038, R-041, R-057, R-085, R-086, R-121, R-162.
--
-- Cross-module references (item, submission, brief, engagement, project, Standard version, clause, field,
-- practitioner, user, Decision Record, file, work session) are plain uuid columns validated by the owner's query
-- at command time (00 §4, 35 R-021). The only foreign key that leaves the schema is
-- `challenges.sla_clock_id` → platform.sla_clocks (kernel, allowed by R-021).
--
-- Tenant columns: `lab_org_id` is nullable only on rows that can belong to platform-owned qualification or
-- calibration sets (16 §2). Children carry a composite FK (lab_org_id, parent_id) plus a simple FK on parent_id,
-- and the `<table>__same_tenant` trigger (part 2) refuses a child whose lab_org_id differs from its parent's,
-- including null-versus-tenant mismatches that a MATCH SIMPLE composite key cannot catch.
--
-- Audit columns: mutable aggregates carry created_* / updated_* / lock_version; versioned documents carry
-- created_* / updated_* without lock_version (00 §6); append-only tables carry recorded_at / recorded_by.
-- created_by, updated_by and recorded_by are nullable because system actors have no user id (as in M1/M2).

-- ---------------------------------------------------------------------------------------
-- Pure helpers (immutable, no table access)
-- ---------------------------------------------------------------------------------------

-- Number of whitespace-separated words (W-05 "at least 15 words", E-28 "at least 50 words").
create function quality.word_count(p text) returns int
language sql immutable parallel safe set search_path = '' as $$
  select case when p is null or pg_catalog.btrim(p) = '' then 0
              else pg_catalog.array_length(pg_catalog.regexp_split_to_array(pg_catalog.btrim(p), '\s+'), 1) end
$$;

-- Sampling decision from a recorded draw (16 §4.1 step 5, §4.8.12): u = uint64(draw) / 2^64; sampled iff
-- u < π, with π = p_bps / 10000. Evaluated exactly in numeric: draw * 10000 < bps * 2^64.
create function quality.draw_below(p_draw_hex text, p_bps int) returns boolean
language plpgsql immutable strict parallel safe set search_path = '' as $$
declare
  v numeric := 0;
  i int;
begin
  for i in 1 .. 16 loop
    v := v * 16 + pg_catalog.strpos('0123456789abcdef', pg_catalog.substr(p_draw_hex, i, 1)) - 1;
  end loop;
  return v * 10000 < p_bps::numeric * 18446744073709551616::numeric;
end
$$;

-- SHA-256 of the UTF-8 bytes of a text, lowercase hex.
create function quality.sha256_hex(p text) returns char(64)
language sql immutable strict parallel safe set search_path = '' as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p, 'UTF8')), 'hex')::char(64)
$$;

-- Every element of a uuid array is distinct and non-null, and the array is not empty.
create function quality.uuid_set_valid(p uuid[]) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p is not null and pg_catalog.cardinality(p) > 0
     and pg_catalog.array_position(p, null) is null
     and pg_catalog.cardinality(p) = (select count(distinct x) from pg_catalog.unnest(p) as x)
$$;

-- ---------------------------------------------------------------------------------------
-- quality.review_policies (16 §2.2) · versioned document · tenant · quality_tenant
-- ---------------------------------------------------------------------------------------
create table quality.review_policies (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  engagement_id uuid not null,
  version_no int not null,
  status text not null default 'draft',
  source_workflow_version_id uuid,
  sample_rate_bps int not null,
  ramp_up_full_review_count int not null,
  post_release_full_review_count int not null,
  dual_author_rate_bps int not null,
  authors_per_overlap_item int not null,
  referee_double_review_rate_bps int not null,
  gold_injection_rate_bps int not null,
  gold_item_max_exposures int not null,
  blind_first boolean not null default false,
  rework_round_cap int not null,
  challenge_window_days int not null,
  issue_categories jsonb not null,
  issue_categories_schema_version int not null default 1,
  agreement_target_kind text,
  agreement_target_bps int,
  gold_accuracy_target_bps int,
  calibration_round_size int not null,
  calibration_threshold_count int not null,
  review_load_cap_per_day int,
  sampling_key_version int not null,
  effective_from timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_review_policies primary key (id),
  constraint uq_review_policies__tenant_id unique (lab_org_id, id),
  constraint uq_review_policies__engagement_version unique (engagement_id, version_no),
  constraint ck_review_policies__version_no check (version_no >= 1),
  constraint ck_review_policies__status check (status in ('draft','active','superseded')),
  constraint ck_review_policies__sample_rate_bps check (sample_rate_bps between 1000 and 10000),
  constraint ck_review_policies__ramp_up check (ramp_up_full_review_count >= 0),
  constraint ck_review_policies__post_release check (post_release_full_review_count >= 0),
  constraint ck_review_policies__dual_author_rate_bps check (dual_author_rate_bps between 0 and 10000),
  constraint ck_review_policies__authors_per_overlap_item check (authors_per_overlap_item between 2 and 5),
  constraint ck_review_policies__double_review check (referee_double_review_rate_bps between 0 and 10000),
  constraint ck_review_policies__gold_injection check (gold_injection_rate_bps between 0 and 2000),
  constraint ck_review_policies__gold_item_max_exposures check (gold_item_max_exposures >= 1),
  constraint ck_review_policies__rework_round_cap check (rework_round_cap between 1 and 5),
  constraint ck_review_policies__challenge_window_days check (challenge_window_days between 1 and 60),
  constraint ck_review_policies__issue_categories check (jsonb_typeof(issue_categories) = 'array' and jsonb_array_length(issue_categories) >= 1),
  constraint ck_review_policies__issue_categories_schema_version check (issue_categories_schema_version >= 1),
  constraint ck_review_policies__agreement_target_kind check (agreement_target_kind in ('absolute','ceiling_fraction')),
  constraint ck_review_policies__agreement_target check ((agreement_target_kind is null) = (agreement_target_bps is null)),
  constraint ck_review_policies__agreement_target_bps check (agreement_target_bps between 0 and 10000),
  constraint ck_review_policies__gold_accuracy_target_bps check (gold_accuracy_target_bps between 0 and 10000),
  constraint ck_review_policies__calibration_round_size check (calibration_round_size between 3 and 50),
  constraint ck_review_policies__calibration_threshold check (calibration_threshold_count between 1 and calibration_round_size),
  constraint ck_review_policies__review_load_cap check (review_load_cap_per_day >= 1),
  constraint ck_review_policies__sampling_key_version check (sampling_key_version >= 1),
  constraint ck_review_policies__effective_from check (status = 'draft' or effective_from is not null)
);
create unique index uq_review_policies__one_active on quality.review_policies (engagement_id) where status = 'active';
comment on table quality.review_policies is 'Per-engagement review configuration (16 §2.2, L-06). class:versioned_document; retention:quality_tenant';

-- ---------------------------------------------------------------------------------------
-- quality.submission_assessments · mutable aggregate · tenant (nullable) · quality_tenant
-- ---------------------------------------------------------------------------------------
create table quality.submission_assessments (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  submission_id uuid not null,
  brief_id uuid not null,
  item_id uuid not null,
  engagement_id uuid,
  author_practitioner_id uuid not null,
  field_id uuid not null,
  brief_type text not null,
  purpose text not null,
  standard_version_id uuid not null,
  revision_no int not null,
  previous_assessment_id uuid,
  rework_round int not null default 0,
  review_policy_id uuid,
  sampling_reason text not null,
  inclusion_probability_bps int not null,
  sampling_draw_hex char(16),
  is_sampled boolean not null,
  status text not null,
  accepted_via text,
  excluded_reason text,
  decided_at timestamptz,
  challenge_window_closes_at timestamptz,
  length_rate_ln numeric(10,6),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_submission_assessments primary key (id),
  constraint uq_submission_assessments__tenant_id unique (lab_org_id, id),
  constraint uq_submission_assessments__submission unique (submission_id),
  constraint fk_submission_assessments__previous_assessment_id foreign key (previous_assessment_id) references quality.submission_assessments (id),
  constraint fk_submission_assessments__tenant_previous foreign key (lab_org_id, previous_assessment_id) references quality.submission_assessments (lab_org_id, id),
  constraint fk_submission_assessments__review_policy_id foreign key (review_policy_id) references quality.review_policies (id),
  constraint fk_submission_assessments__tenant_policy foreign key (lab_org_id, review_policy_id) references quality.review_policies (lab_org_id, id),
  constraint ck_submission_assessments__brief_type check (brief_type in ('pairwise','ranked','rubric_grade','rubric_author','reference_response','code')),
  constraint ck_submission_assessments__purpose check (purpose in ('production','pilot','qualification','calibration','ceiling','realism','gold_check')),
  constraint ck_submission_assessments__tenant check (lab_org_id is not null or purpose in ('qualification','calibration')),
  constraint ck_submission_assessments__policy_tenant check (review_policy_id is null or lab_org_id is not null),
  constraint ck_submission_assessments__revision_no check (revision_no >= 1),
  constraint ck_submission_assessments__rework_round check (rework_round >= 0),
  constraint ck_submission_assessments__rework_chain check ((rework_round = 0) = (previous_assessment_id is null)),
  constraint ck_submission_assessments__sampling_reason check (sampling_reason in ('ramp_up','post_release','rework_resubmission','authenticity_signal','purpose_full_review','random','not_applicable')),
  constraint ck_submission_assessments__not_applicable check ((sampling_reason = 'not_applicable') = (purpose in ('calibration','gold_check'))),
  constraint ck_submission_assessments__inclusion_probability_bps check (inclusion_probability_bps between 0 and 10000),
  -- Forced strata review at π = 1 (16 §4.1 step 4); a random draw is recorded and decides (Q-INV-17).
  constraint ck_submission_assessments__forced_strata check (
    sampling_reason not in ('ramp_up','post_release','rework_resubmission','authenticity_signal','purpose_full_review')
    or (inclusion_probability_bps = 10000 and is_sampled)),
  constraint ck_submission_assessments__sampling_draw_hex check (sampling_draw_hex ~ '^[0-9a-f]{16}$'),
  constraint ck_submission_assessments__random_draw check (sampling_reason <> 'random'
    or (sampling_draw_hex is not null and is_sampled = quality.draw_below(sampling_draw_hex, inclusion_probability_bps))),
  constraint ck_submission_assessments__not_applicable_unsampled check (sampling_reason <> 'not_applicable' or not is_sampled),
  constraint ck_submission_assessments__status check (status in ('awaiting_review','in_review','rework_requested','escalated','accepted','not_accepted','superseded','excluded')),
  constraint ck_submission_assessments__accepted_via check (accepted_via in ('auto_accept','referee_approval','challenge_outcome','escalation_approval','calibration_scored')),
  constraint ck_submission_assessments__accepted check ((status = 'accepted') = (accepted_via is not null)),
  constraint ck_submission_assessments__auto_accept check (accepted_via is distinct from 'auto_accept' or (not is_sampled and purpose <> 'qualification')),
  constraint ck_submission_assessments__calibration_scored check (accepted_via is distinct from 'calibration_scored' or purpose in ('calibration','gold_check')),
  constraint ck_submission_assessments__reviewed_acceptance check (accepted_via not in ('referee_approval','challenge_outcome','escalation_approval') or is_sampled),
  constraint ck_submission_assessments__unsampled_states check (is_sampled or status in ('accepted','excluded','superseded')),
  constraint ck_submission_assessments__excluded_reason check (excluded_reason in ('problem_report','brief_voided','item_withdrawn')),
  constraint ck_submission_assessments__excluded check ((status = 'excluded') = (excluded_reason is not null)),
  constraint ck_submission_assessments__decided_at check (status not in ('accepted','not_accepted','excluded','superseded') or decided_at is not null)
);
create index ix_submission_assessments__queue on quality.submission_assessments (field_id, created_at) where status = 'awaiting_review';
create index ix_submission_assessments__author on quality.submission_assessments (author_practitioner_id, created_at desc);
create index ix_submission_assessments__tenant_engagement on quality.submission_assessments (lab_org_id, engagement_id, status);
create index ix_submission_assessments__item on quality.submission_assessments (item_id);
create index ix_submission_assessments__previous on quality.submission_assessments (previous_assessment_id) where previous_assessment_id is not null;
comment on table quality.submission_assessments is 'Quality''s view of one submission revision (16 §2.2, §3.1). class:mutable; retention:quality_tenant';

-- ---------------------------------------------------------------------------------------
-- quality.referee_qualifications · mutable aggregate · practitioner-global · quality_practitioner
-- (before reviews, which reference it)
-- ---------------------------------------------------------------------------------------
create table quality.referee_qualifications (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  field_id uuid not null,
  level_source text not null,
  basis jsonb not null,
  status text not null default 'proposed',
  load_cap_per_day int,
  qualified_at timestamptz,
  last_calibrated_at timestamptz,
  last_calibration_round_id uuid,
  suspended_by_restriction_id uuid,
  decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_referee_qualifications primary key (id),
  constraint ck_referee_qualifications__level_source check (level_source in ('referee','standards_author','panel_lead')),
  constraint ck_referee_qualifications__basis check (jsonb_typeof(basis) = 'object'),
  constraint ck_referee_qualifications__status check (status in ('proposed','active','calibration_required','suspended','lapsed','withdrawn')),
  constraint ck_referee_qualifications__load_cap check (load_cap_per_day >= 1),
  constraint ck_referee_qualifications__qualified check (status in ('proposed','withdrawn') or (qualified_at is not null and decision_record_id is not null)),
  constraint ck_referee_qualifications__suspended check (status <> 'suspended' or suspended_by_restriction_id is not null)
);
create unique index uq_referee_qualifications__live on quality.referee_qualifications (practitioner_id, field_id) where status not in ('lapsed','withdrawn');
create index ix_referee_qualifications__field_active on quality.referee_qualifications (field_id) where status = 'active';
comment on table quality.referee_qualifications is 'A practitioner''s capability to referee one field (16 §2.2, §3.5; C10, C18). class:mutable; retention:quality_practitioner';

-- ---------------------------------------------------------------------------------------
-- quality.reviews · mutable aggregate · tenant (nullable) · quality_tenant
-- ---------------------------------------------------------------------------------------
create table quality.reviews (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  assessment_id uuid not null,
  submission_id uuid not null,
  item_id uuid not null,
  author_practitioner_id uuid not null,
  review_kind text not null,
  is_decisive boolean not null,
  referee_practitioner_id uuid not null,
  referee_qualification_id uuid not null,
  field_id uuid not null,
  is_adjacent_field boolean not null default false,
  standard_version_id uuid not null,
  challenge_id uuid,
  escalation_reason text,
  escalated_to text,
  blind_first boolean not null default false,
  own_verdict jsonb,
  own_verdict_schema_version int,
  own_verdict_recorded_at timestamptz,
  revealed_at timestamptz,
  status text not null default 'in_progress',
  decision text,
  band text,
  outcome_type text,
  cover_message text,
  is_exemplary boolean not null default false,
  rework_round int not null default 0,
  work_session_id uuid,
  reserved_until timestamptz,
  started_at timestamptz not null default now(),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_reviews primary key (id),
  constraint uq_reviews__tenant_id unique (lab_org_id, id),
  constraint fk_reviews__assessment_id foreign key (assessment_id) references quality.submission_assessments (id),
  constraint fk_reviews__tenant_assessment foreign key (lab_org_id, assessment_id) references quality.submission_assessments (lab_org_id, id),
  constraint fk_reviews__referee_qualification_id foreign key (referee_qualification_id) references quality.referee_qualifications (id),
  constraint ck_reviews__review_kind check (review_kind in ('standard','double_blind','item_adjudication','escalation','challenge')),
  constraint ck_reviews__is_decisive check (is_decisive = (review_kind <> 'double_blind')),
  constraint ck_reviews__not_own_work check (referee_practitioner_id <> author_practitioner_id),
  constraint ck_reviews__challenge check ((review_kind = 'challenge') = (challenge_id is not null)),
  constraint ck_reviews__escalation_reason check (escalation_reason in ('standard_gap','outside_subspecialty','conflict_of_interest','rework_cap_reached','overlap_disagreement')),
  constraint ck_reviews__escalated_to check (escalated_to in ('second_referee','standards_author')),
  constraint ck_reviews__escalation_kind check (review_kind <> 'escalation' or escalation_reason is not null),
  constraint ck_reviews__escalated_decision check (decision is distinct from 'escalated' or (escalation_reason is not null and escalated_to is not null)),
  constraint ck_reviews__own_verdict check ((own_verdict is null) = (own_verdict_schema_version is null) and (own_verdict is null) = (own_verdict_recorded_at is null)),
  constraint ck_reviews__blind_first_order check (not blind_first or revealed_at is null
    or (own_verdict_recorded_at is not null and own_verdict_recorded_at <= revealed_at)),
  constraint ck_reviews__status check (status in ('in_progress','decided','released','voided')),
  constraint ck_reviews__decision check (decision in ('approved','rework_requested','escalated','not_accepted')),
  constraint ck_reviews__decision_iff_decided check ((status = 'decided') = (decision is not null) and (status = 'decided') = (decided_at is not null)),
  constraint ck_reviews__not_accepted_kind check (decision is distinct from 'not_accepted' or review_kind in ('escalation','challenge')),
  -- Q-INV-7: a double-blind review is a measurement, never an outcome for the author.
  constraint ck_reviews__double_blind_decision check (review_kind <> 'double_blind' or decision is null or decision in ('approved','rework_requested')),
  constraint ck_reviews__band check (band in ('exceeds','meets','approaching','below')),
  constraint ck_reviews__band_required check (not is_decisive or decision is null or decision = 'escalated' or band is not null),
  constraint ck_reviews__outcome_type check (outcome_type in ('approved','approved_with_notes','returned_for_rework','not_accepted','escalated')),
  constraint ck_reviews__outcome_matches_decision check (outcome_type is null or decision is null or
    (decision = 'approved' and outcome_type in ('approved','approved_with_notes'))
    or (decision = 'rework_requested' and outcome_type = 'returned_for_rework')
    or (decision = 'not_accepted' and outcome_type = 'not_accepted')
    or (decision = 'escalated' and outcome_type = 'escalated')),
  constraint ck_reviews__cover_message check (char_length(cover_message) <= 5000),
  constraint ck_reviews__rework_round check (rework_round >= 0)
);
create unique index uq_reviews__one_active_decisive on quality.reviews (assessment_id)
  where is_decisive and status in ('in_progress','decided') and review_kind in ('standard','escalation');
create index ix_reviews__referee on quality.reviews (referee_practitioner_id, status, started_at desc);
create index ix_reviews__tenant_item on quality.reviews (lab_org_id, item_id);
create index ix_reviews__reservation on quality.reviews (reserved_until) where status = 'in_progress';
create index ix_reviews__assessment on quality.reviews (assessment_id);
create index ix_reviews__submission on quality.reviews (submission_id);
create index ix_reviews__challenge on quality.reviews (challenge_id) where challenge_id is not null;
comment on table quality.reviews is 'One Referee''s review of one submission revision (16 §2.2, §3.2). class:mutable; retention:quality_tenant';

-- ---------------------------------------------------------------------------------------
-- quality.quality_texts · erasable companion text (00 §8.4) · retention per referencing row
-- Rows are never deleted (append-only rows reference them by hash); app_retention redacts the body to '' and
-- sets erased_at. Until then the hash must match the body.
-- ---------------------------------------------------------------------------------------
create table quality.quality_texts (
  id uuid not null default app.uuid_v7(),
  text_sha256 char(64) not null,
  lab_org_id uuid,
  body text not null,
  erased_at timestamptz,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_quality_texts primary key (id),
  constraint uq_quality_texts__sha unique (text_sha256),
  constraint ck_quality_texts__text_sha256 check (text_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_quality_texts__body check (erased_at is not null or char_length(body) between 1 and 20000),
  constraint ck_quality_texts__erased check (erased_at is null or body = ''),
  constraint ck_quality_texts__hash_matches check (erased_at is not null or text_sha256 = quality.sha256_hex(body))
);
comment on table quality.quality_texts is 'Erasable free text referenced by append-only rows by hash (16 §2.2, 00 §8.4). class:companion_text; retention:per referencing row';

-- ---------------------------------------------------------------------------------------
-- quality.review_issues · mutable child of review · tenant · quality_tenant
-- ---------------------------------------------------------------------------------------
create table quality.review_issues (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  review_id uuid not null,
  issue_no int not null,
  anchor_kind text not null,
  anchor jsonb not null,
  anchor_schema_version int not null default 1,
  category_key text not null,
  clause_id uuid not null,
  standard_version_id uuid not null,
  severity text not null,
  comment text not null,
  suggested_correction text,
  status text not null default 'draft',
  withdrawn_reason text,
  carried_from_issue_id uuid,
  deleted_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_review_issues primary key (id),
  constraint uq_review_issues__tenant_id unique (lab_org_id, id),
  constraint uq_review_issues__review_no unique (review_id, issue_no),
  constraint fk_review_issues__review_id foreign key (review_id) references quality.reviews (id),
  constraint fk_review_issues__tenant_review foreign key (lab_org_id, review_id) references quality.reviews (lab_org_id, id),
  constraint fk_review_issues__carried_from_issue_id foreign key (carried_from_issue_id) references quality.review_issues (id),
  constraint ck_review_issues__issue_no check (issue_no >= 1),
  constraint ck_review_issues__anchor_kind check (anchor_kind in ('question','span','step','criterion','region','time_range','general')),
  constraint ck_review_issues__anchor check (jsonb_typeof(anchor) = 'object'),
  constraint ck_review_issues__category_key check (category_key ~ '^[a-z0-9_.-]{1,64}$'),
  constraint ck_review_issues__severity check (severity in ('must_fix','note')),
  constraint ck_review_issues__comment check (char_length(comment) between 1 and 5000),
  constraint ck_review_issues__must_fix_min_words check (severity <> 'must_fix' or quality.word_count(comment) >= 15),
  constraint ck_review_issues__suggested_correction check (char_length(suggested_correction) <= 2000),
  constraint ck_review_issues__status check (status in ('draft','open','replied','addressed','accepted','challenged','resolved','withdrawn')),
  constraint ck_review_issues__withdrawn_reason check (status <> 'withdrawn' or coalesce(char_length(withdrawn_reason), 0) >= 10),
  constraint ck_review_issues__deleted_only_draft check (deleted_at is null or status = 'draft'),
  constraint ck_review_issues__resolved_at check (status <> 'resolved' or resolved_at is not null)
);
create index ix_review_issues__review on quality.review_issues (review_id, status);
create index ix_review_issues__clause on quality.review_issues (lab_org_id, clause_id);
comment on table quality.review_issues is 'A clause-cited problem pinned to part of a submission (16 §2.2, §3.3). class:mutable; retention:quality_tenant';

-- ---------------------------------------------------------------------------------------
-- quality.issue_messages · append-only ledger · tenant · quality_tenant (bodies erasable)
-- ---------------------------------------------------------------------------------------
create table quality.issue_messages (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  issue_id uuid not null,
  author_kind text not null,
  author_user_id uuid,
  message_kind text not null,
  edits_message_id uuid,
  body_sha256 char(64),
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_issue_messages primary key (id),
  constraint uq_issue_messages__tenant_id unique (lab_org_id, id),
  constraint fk_issue_messages__issue_id foreign key (issue_id) references quality.review_issues (id),
  constraint fk_issue_messages__tenant_issue foreign key (lab_org_id, issue_id) references quality.review_issues (lab_org_id, id),
  constraint fk_issue_messages__edits_message_id foreign key (edits_message_id) references quality.issue_messages (id),
  constraint fk_issue_messages__body_sha256 foreign key (body_sha256) references quality.quality_texts (text_sha256) deferrable,
  constraint ck_issue_messages__author_kind check (author_kind in ('referee','author','second_referee','qa_staff','system')),
  constraint ck_issue_messages__author_user check ((author_user_id is null) = (author_kind = 'system')),
  constraint ck_issue_messages__message_kind check (message_kind in ('reply','edit','mark_addressed','accept_as_noted','withdraw','challenge_link','report_comment','system_note')),
  constraint ck_issue_messages__edit check ((message_kind = 'edit') = (edits_message_id is not null)),
  constraint ck_issue_messages__body check (message_kind not in ('reply','edit','report_comment') or body_sha256 is not null)
);
create index ix_issue_messages__issue on quality.issue_messages (issue_id, recorded_at);
comment on table quality.issue_messages is 'Thread entries on a review issue, edits as new rows (16 §2.2). class:append_only; retention:quality_tenant (bodies in quality_texts)';

-- ---------------------------------------------------------------------------------------
-- Gold sets and calibration (before challenges, which reference calibration results and gold items)
-- ---------------------------------------------------------------------------------------
create table quality.gold_sets (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  project_id uuid,
  field_id uuid not null,
  brief_type text not null,
  name text not null,
  source text not null,
  purpose text not null,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_gold_sets primary key (id),
  constraint uq_gold_sets__tenant_id unique (lab_org_id, id),
  constraint ck_gold_sets__brief_type check (brief_type in ('pairwise','ranked','rubric_grade','rubric_author','reference_response','code')),
  constraint ck_gold_sets__name check (char_length(name) between 1 and 200),
  constraint ck_gold_sets__source check (source in ('client','adjudicated','mixed')),
  constraint ck_gold_sets__client_tenant check (source = 'adjudicated' or lab_org_id is not null),
  constraint ck_gold_sets__purpose check (purpose in ('production_reference','calibration','qualification','referee_calibration')),
  constraint ck_gold_sets__status check (status in ('active','archived')),
  constraint ck_gold_sets__project_tenant check (project_id is null or lab_org_id is not null)
);
create index ix_gold_sets__field on quality.gold_sets (field_id, purpose) where status = 'active';
comment on table quality.gold_sets is 'A named reference-verdict set (16 §2.2, A-13). class:mutable; retention:quality_tenant';

create table quality.gold_set_versions (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  gold_set_id uuid not null,
  version_no int not null,
  standard_version_id uuid not null,
  status text not null default 'draft',
  item_count int not null default 0,
  content_sha256 char(64),
  supersedes_version_id uuid,
  published_at timestamptz,
  decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_gold_set_versions primary key (id),
  constraint uq_gold_set_versions__tenant_id unique (lab_org_id, id),
  constraint uq_gold_set_versions__set_version unique (gold_set_id, version_no),
  constraint fk_gold_set_versions__gold_set_id foreign key (gold_set_id) references quality.gold_sets (id),
  constraint fk_gold_set_versions__tenant_set foreign key (lab_org_id, gold_set_id) references quality.gold_sets (lab_org_id, id),
  constraint fk_gold_set_versions__supersedes_version_id foreign key (supersedes_version_id) references quality.gold_set_versions (id),
  constraint ck_gold_set_versions__version_no check (version_no >= 1),
  constraint ck_gold_set_versions__status check (status in ('draft','published','superseded')),
  constraint ck_gold_set_versions__item_count check (item_count >= 0),
  constraint ck_gold_set_versions__content_sha256 check (content_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_gold_set_versions__published check (status = 'draft'
    or (content_sha256 is not null and published_at is not null and decision_record_id is not null and item_count >= 1))
);
create unique index uq_gold_set_versions__one_published on quality.gold_set_versions (gold_set_id) where status = 'published';
comment on table quality.gold_set_versions is 'Version of a gold set bound to one Standard version (16 §2.2, §3.6; C3). class:versioned_document; retention:quality_tenant or quality_method';

create table quality.gold_items (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  gold_set_version_id uuid not null,
  item_id uuid not null,
  reference_values jsonb,
  rationale text,
  adjudicator_count int not null default 0,
  adjudication_agreement_bps int,
  status text not null default 'candidate',
  exposure_count int not null default 0,
  disputed_at timestamptz,
  retired_at timestamptz,
  retire_reason text,
  retire_decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_gold_items primary key (id),
  constraint uq_gold_items__tenant_id unique (lab_org_id, id),
  constraint uq_gold_items__version_item unique (gold_set_version_id, item_id),
  constraint fk_gold_items__gold_set_version_id foreign key (gold_set_version_id) references quality.gold_set_versions (id),
  constraint fk_gold_items__tenant_version foreign key (lab_org_id, gold_set_version_id) references quality.gold_set_versions (lab_org_id, id),
  constraint ck_gold_items__reference_values check (reference_values is null or jsonb_typeof(reference_values) = 'object'),
  constraint ck_gold_items__rationale check (char_length(rationale) <= 5000),
  -- A candidate has no reference yet; every other state carries the reference and its rationale (E-22).
  constraint ck_gold_items__reference_present check ((status = 'candidate') = (reference_values is null)
    and (status = 'candidate' or coalesce(char_length(rationale), 0) >= 1)),
  constraint ck_gold_items__adjudicator_count check (adjudicator_count >= 0),
  constraint ck_gold_items__adjudication_agreement_bps check (adjudication_agreement_bps between 0 and 10000),
  constraint ck_gold_items__status check (status in ('candidate','active','disputed','retired')),
  constraint ck_gold_items__exposure_count check (exposure_count >= 0),
  constraint ck_gold_items__disputed check (status <> 'disputed' or disputed_at is not null),
  constraint ck_gold_items__retire_reason check (retire_reason in ('incorrect_reference','leaked','standard_changed','ambiguous','over_exposed')),
  constraint ck_gold_items__retired check ((status = 'retired') = (retired_at is not null)
    and (status <> 'retired' or (retire_reason is not null and retire_decision_record_id is not null)))
);
create index ix_gold_items__item on quality.gold_items (item_id);
create index ix_gold_items__version_status on quality.gold_items (gold_set_version_id, status);
comment on table quality.gold_items is 'One reference verdict; content immutable once its version is published (16 §2.2, §3.7). class:mutable; retention:quality_tenant';

create table quality.adjudications (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  gold_item_id uuid not null,
  adjudicator_practitioner_id uuid,
  adjudicator_user_id uuid not null,
  adjudicator_role text not null,
  round text not null,
  "values" jsonb not null,
  rationale_sha256 char(64) not null,
  work_session_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_adjudications primary key (id),
  constraint uq_adjudications__tenant_id unique (lab_org_id, id),
  constraint fk_adjudications__gold_item_id foreign key (gold_item_id) references quality.gold_items (id),
  constraint fk_adjudications__tenant_item foreign key (lab_org_id, gold_item_id) references quality.gold_items (lab_org_id, id),
  constraint fk_adjudications__rationale_sha256 foreign key (rationale_sha256) references quality.quality_texts (text_sha256),
  constraint ck_adjudications__adjudicator_role check (adjudicator_role in ('referee','standards_author','lab_reference')),
  constraint ck_adjudications__practitioner check ((adjudicator_practitioner_id is null) = (adjudicator_role = 'lab_reference')),
  constraint ck_adjudications__round check (round in ('initial','re_adjudication')),
  constraint ck_adjudications__values check (jsonb_typeof("values") = 'object')
);
create unique index uq_adjudications__one_per_round on quality.adjudications
  (gold_item_id, adjudicator_user_id, round, ((recorded_at at time zone 'UTC')::date));
create index ix_adjudications__item on quality.adjudications (gold_item_id);
comment on table quality.adjudications is 'One adjudicator''s independent verdict on a gold candidate (16 §2.2, §4.5). class:append_only; retention:quality_tenant';

create table quality.calibration_rounds (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  engagement_id uuid,
  purpose text not null,
  practitioner_id uuid not null,
  field_id uuid not null,
  gold_set_version_id uuid not null,
  round_no int not null,
  item_count int not null,
  threshold_count int not null,
  status text not null default 'issued',
  outcome text,
  matched_count int,
  scored_count int,
  pending_dispute_count int not null default 0,
  first_completed_outcome text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_calibration_rounds primary key (id),
  constraint uq_calibration_rounds__tenant_id unique (lab_org_id, id),
  constraint fk_calibration_rounds__gold_set_version_id foreign key (gold_set_version_id) references quality.gold_set_versions (id),
  constraint ck_calibration_rounds__purpose check (purpose in ('practitioner_onboarding','practitioner_recalibration','referee_calibration')),
  constraint ck_calibration_rounds__round_no check (round_no >= 1),
  constraint ck_calibration_rounds__item_count check (item_count >= 1),
  constraint ck_calibration_rounds__threshold_count check (threshold_count between 1 and item_count),
  constraint ck_calibration_rounds__status check (status in ('issued','in_progress','scoring','completed','cancelled')),
  constraint ck_calibration_rounds__outcome check (outcome in ('calibrated','below_threshold')),
  constraint ck_calibration_rounds__first_completed_outcome check (first_completed_outcome in ('calibrated','below_threshold')),
  constraint ck_calibration_rounds__completed check ((status = 'completed') = (outcome is not null)
    and (status <> 'completed' or (completed_at is not null and matched_count is not null and scored_count is not null
                                   and first_completed_outcome is not null))),
  constraint ck_calibration_rounds__counts check (matched_count >= 0 and scored_count >= 0 and matched_count <= scored_count),
  constraint ck_calibration_rounds__pending_dispute_count check (pending_dispute_count >= 0)
);
create unique index uq_calibration_rounds__natural on quality.calibration_rounds
  (practitioner_id, coalesce(engagement_id, field_id), purpose, round_no);
create index ix_calibration_rounds__practitioner on quality.calibration_rounds (practitioner_id, created_at desc);
comment on table quality.calibration_rounds is 'A paid set of calibration briefs for one practitioner or Referee (16 §2.2, §3.8). class:mutable; retention:quality_practitioner';

alter table quality.referee_qualifications
  add constraint fk_referee_qualifications__last_calibration_round_id
  foreign key (last_calibration_round_id) references quality.calibration_rounds (id);

create table quality.calibration_results (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  calibration_round_id uuid not null,
  gold_item_id uuid not null,
  brief_id uuid not null,
  submission_id uuid not null,
  unit_results jsonb not null,
  is_match boolean not null,
  deciding_clause_id uuid,
  status text not null,
  result_version int not null,
  supersedes_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_calibration_results primary key (id),
  constraint uq_calibration_results__tenant_id unique (lab_org_id, id),
  constraint uq_calibration_results__version unique (calibration_round_id, gold_item_id, result_version),
  constraint fk_calibration_results__calibration_round_id foreign key (calibration_round_id) references quality.calibration_rounds (id),
  constraint fk_calibration_results__tenant_round foreign key (lab_org_id, calibration_round_id) references quality.calibration_rounds (lab_org_id, id),
  constraint fk_calibration_results__gold_item_id foreign key (gold_item_id) references quality.gold_items (id),
  constraint fk_calibration_results__supersedes_id foreign key (supersedes_id) references quality.calibration_results (id),
  constraint ck_calibration_results__unit_results check (jsonb_typeof(unit_results) = 'object'),
  constraint ck_calibration_results__status check (status in ('scored','excluded_disputed','excluded_retired','excluded_problem_report')),
  constraint ck_calibration_results__excluded_no_match check (status = 'scored' or not is_match),
  constraint ck_calibration_results__result_version check (result_version >= 1),
  constraint ck_calibration_results__supersedes check ((result_version = 1) = (supersedes_id is null))
);
create index ix_calibration_results__round on quality.calibration_results (calibration_round_id);
create index ix_calibration_results__gold_item on quality.calibration_results (gold_item_id);
comment on table quality.calibration_results is 'Per-brief comparison with the reference verdict; recalculation writes a new version (16 §2.2, §4.6). class:append_only; retention:quality_practitioner';

-- ---------------------------------------------------------------------------------------
-- Challenges (C10)
-- ---------------------------------------------------------------------------------------
create table quality.challenges (
  id uuid not null default app.uuid_v7(),
  ref text not null default app.new_ref('CH'),
  lab_org_id uuid,
  subject_type text not null,
  review_id uuid,
  qualification_result_id uuid,
  calibration_result_id uuid,
  gold_item_id uuid,
  practitioner_id uuid not null,
  field_id uuid not null,
  standard_version_id uuid not null,
  statement text,
  attachment_file_ids uuid[] not null default '{}',
  status text not null default 'draft',
  second_referee_practitioner_id uuid,
  assignment_rule text,
  assignment_note text,
  conflict_exclusions jsonb not null default '[]',
  sla_clock_id uuid,
  window_closes_at timestamptz not null,
  submitted_at timestamptz,
  assigned_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_challenges primary key (id),
  constraint uq_challenges__tenant_id unique (lab_org_id, id),
  constraint uq_challenges__ref unique (ref),
  constraint fk_challenges__review_id foreign key (review_id) references quality.reviews (id),
  constraint fk_challenges__tenant_review foreign key (lab_org_id, review_id) references quality.reviews (lab_org_id, id),
  constraint fk_challenges__calibration_result_id foreign key (calibration_result_id) references quality.calibration_results (id),
  constraint fk_challenges__gold_item_id foreign key (gold_item_id) references quality.gold_items (id),
  constraint fk_challenges__sla_clock_id foreign key (sla_clock_id) references platform.sla_clocks (id),
  constraint ck_challenges__ref check (ref ~ '^CH-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_challenges__subject_type check (subject_type in ('review','qualification_result','calibration_reference')),
  constraint ck_challenges__one_subject check (
       (subject_type = 'review' and review_id is not null and qualification_result_id is null and calibration_result_id is null and gold_item_id is null)
    or (subject_type = 'qualification_result' and qualification_result_id is not null and review_id is null and calibration_result_id is null and gold_item_id is null)
    or (subject_type = 'calibration_reference' and calibration_result_id is not null and gold_item_id is not null and review_id is null and qualification_result_id is null)),
  constraint ck_challenges__statement check (char_length(statement) <= 5000),
  constraint ck_challenges__statement_on_submit check (status in ('draft','expired') or quality.word_count(statement) >= 50),
  constraint ck_challenges__attachments check (cardinality(attachment_file_ids) <= 10),
  constraint ck_challenges__status check (status in ('draft','submitted','assigned','decided','withdrawn','expired')),
  constraint ck_challenges__second_referee_not_challenger check (second_referee_practitioner_id <> practitioner_id),
  constraint ck_challenges__assignment_rule check (assignment_rule in ('same_field','parent_field','standards_author')),
  constraint ck_challenges__assigned check (status not in ('assigned','decided')
    or (second_referee_practitioner_id is not null and assignment_rule is not null and assigned_at is not null)),
  constraint ck_challenges__fallback_disclosed check (assignment_rule is null or assignment_rule = 'same_field' or coalesce(char_length(assignment_note), 0) >= 1),
  constraint ck_challenges__conflict_exclusions check (jsonb_typeof(conflict_exclusions) = 'array'),
  constraint ck_challenges__submitted check (status in ('draft','expired') or (submitted_at is not null and submitted_at < window_closes_at)),
  constraint ck_challenges__clock check (status not in ('submitted','assigned','decided') or sla_clock_id is not null),
  constraint ck_challenges__decided_at check ((status = 'decided') = (decided_at is not null))
);
create unique index uq_challenges__one_open_per_review on quality.challenges (review_id) where status in ('submitted','assigned');
create index ix_challenges__queue on quality.challenges (field_id, submitted_at) where status in ('submitted','assigned');
create index ix_challenges__practitioner on quality.challenges (practitioner_id, created_at desc);
create index ix_challenges__second_referee on quality.challenges (second_referee_practitioner_id, status);
comment on table quality.challenges is 'A practitioner''s written challenge to a decisive review, qualification result or calibration reference (16 §2.2, §3.4; C10). class:mutable; retention:quality_practitioner';

alter table quality.reviews
  add constraint fk_reviews__challenge_id foreign key (challenge_id) references quality.challenges (id);

create table quality.challenge_points (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  challenge_id uuid not null,
  point_kind text not null,
  issue_id uuid,
  criterion_key text,
  outcome text,
  outcome_reasoning text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_challenge_points primary key (id),
  constraint uq_challenge_points__tenant_id unique (lab_org_id, id),
  constraint fk_challenge_points__challenge_id foreign key (challenge_id) references quality.challenges (id),
  constraint fk_challenge_points__tenant_challenge foreign key (lab_org_id, challenge_id) references quality.challenges (lab_org_id, id),
  constraint fk_challenge_points__issue_id foreign key (issue_id) references quality.review_issues (id),
  constraint ck_challenge_points__point_kind check (point_kind in ('overall_outcome','issue','clause_applied','criterion_band','reference_verdict')),
  constraint ck_challenge_points__issue check ((point_kind = 'issue') = (issue_id is not null)),
  constraint ck_challenge_points__criterion check ((point_kind = 'criterion_band') = (criterion_key is not null)),
  constraint ck_challenge_points__outcome check (outcome in ('upheld','revised','overturned')),
  constraint ck_challenge_points__outcome_reasoning check (char_length(outcome_reasoning) <= 5000),
  constraint ck_challenge_points__reasoned check (outcome is null or coalesce(char_length(btrim(outcome_reasoning)), 0) >= 1)
);
create unique index uq_challenge_points__natural on quality.challenge_points
  (challenge_id, point_kind, coalesce(issue_id::text, criterion_key, ''));
comment on table quality.challenge_points is 'Each contested point with its per-point outcome; frozen when the challenge is decided (16 §2.2). class:mutable; retention:quality_practitioner';

create table quality.challenge_decisions (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  challenge_id uuid not null,
  outcome text not null,
  decided_by_practitioner_id uuid not null,
  decided_by_role text not null,
  new_decision text,
  new_band text,
  effect_on_assessment text not null,
  decision_record_id uuid not null,
  on_time boolean not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_challenge_decisions primary key (id),
  constraint uq_challenge_decisions__tenant_id unique (lab_org_id, id),
  constraint uq_challenge_decisions__challenge unique (challenge_id),
  constraint fk_challenge_decisions__challenge_id foreign key (challenge_id) references quality.challenges (id),
  constraint fk_challenge_decisions__tenant_challenge foreign key (lab_org_id, challenge_id) references quality.challenges (lab_org_id, id),
  constraint ck_challenge_decisions__outcome check (outcome in ('upheld','revised','overturned')),
  constraint ck_challenge_decisions__decided_by_role check (decided_by_role in ('second_referee','cross_panel_referee','standards_author')),
  constraint ck_challenge_decisions__new_decision check (new_decision in ('approved','rework_requested','not_accepted')),
  constraint ck_challenge_decisions__new_band check (new_band in ('exceeds','meets','approaching','below')),
  constraint ck_challenge_decisions__effect check (effect_on_assessment in ('none','accepted','rework_withdrawn','rework_reduced','result_revised','reference_corrected')),
  constraint ck_challenge_decisions__upheld_no_change check (outcome <> 'upheld' or (new_decision is null and effect_on_assessment = 'none'))
);
comment on table quality.challenge_decisions is 'The second Referee''s decision on a challenge; reasoning lives in the Decision Record (16 §2.2). class:append_only; retention:quality_practitioner';

-- ---------------------------------------------------------------------------------------
-- Referee calibration flags and assignments
-- ---------------------------------------------------------------------------------------
create table quality.referee_calibration_flags (
  id uuid not null default app.uuid_v7(),
  referee_qualification_id uuid not null,
  practitioner_id uuid not null,
  flag_kind text not null,
  metric_value_bps int,
  comparison_value_bps int,
  n int,
  window_start timestamptz,
  window_end timestamptz,
  rule_version text not null,
  calibration_round_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_referee_calibration_flags primary key (id),
  constraint fk_referee_calibration_flags__qualification foreign key (referee_qualification_id) references quality.referee_qualifications (id),
  constraint fk_referee_calibration_flags__round foreign key (calibration_round_id) references quality.calibration_rounds (id),
  constraint ck_referee_calibration_flags__flag_kind check (flag_kind in ('reversal_burst','reversal_rate_high','gold_accuracy_low','double_review_disagreement','comment_reported','self_requested')),
  constraint ck_referee_calibration_flags__n check (n >= 0),
  constraint ck_referee_calibration_flags__window check (window_start is null or window_end is null or window_start <= window_end),
  constraint ck_referee_calibration_flags__rule_version check (char_length(rule_version) between 1 and 40)
);
create unique index uq_referee_calibration_flags__idempotency on quality.referee_calibration_flags
  (referee_qualification_id, flag_kind, window_end);
create index ix_referee_calibration_flags__practitioner on quality.referee_calibration_flags (practitioner_id, recorded_at desc);
comment on table quality.referee_calibration_flags is 'Signals that a Referee should recalibrate; never a sanction (16 §2.2, §4.12; C4). class:append_only; retention:quality_practitioner';

create table quality.referee_assignments (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  engagement_id uuid,
  referee_qualification_id uuid not null,
  practitioner_id uuid not null,
  field_id uuid not null,
  is_adjacent_field boolean not null default false,
  adjacent_reason text,
  approved_by_user_id uuid not null,
  status text not null default 'active',
  started_at timestamptz not null,
  ended_at timestamptz,
  end_reason text,
  decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_referee_assignments primary key (id),
  constraint uq_referee_assignments__tenant_id unique (lab_org_id, id),
  constraint fk_referee_assignments__qualification foreign key (referee_qualification_id) references quality.referee_qualifications (id),
  constraint ck_referee_assignments__adjacent check (not is_adjacent_field or (coalesce(char_length(adjacent_reason), 0) >= 20 and decision_record_id is not null)),
  constraint ck_referee_assignments__status check (status in ('active','ended')),
  constraint ck_referee_assignments__end_reason check (end_reason in ('project_complete','referee_request','calibration_required','suspended','reassigned','conflict')),
  constraint ck_referee_assignments__ended check ((status = 'ended') = (ended_at is not null) and (status = 'ended') = (end_reason is not null))
);
create unique index uq_referee_assignments__active on quality.referee_assignments
  (project_id, practitioner_id, coalesce(engagement_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'active';
create index ix_referee_assignments__practitioner on quality.referee_assignments (practitioner_id) where status = 'active';
comment on table quality.referee_assignments is 'Referee × project, field-locked (16 §2.2, A-12). class:mutable; retention:quality_tenant';

-- ---------------------------------------------------------------------------------------
-- Measurement: methods, references, runs, snapshots, observations (16 §2.2, §4.8, §4.9)
-- ---------------------------------------------------------------------------------------
create table quality.agreement_methods (
  id uuid not null default app.uuid_v7(),
  method_key text not null,
  version_no int not null,
  status text not null default 'draft',
  spec jsonb not null,
  spec_schema_version int not null default 1,
  spec_sha256 char(64) not null,
  plain_summary text not null,
  approved_by_user_id uuid,
  decision_record_id uuid,
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_agreement_methods primary key (id),
  constraint uq_agreement_methods__key_version unique (method_key, version_no),
  constraint ck_agreement_methods__method_key check (method_key ~ '^[A-Z][A-Z0-9]{1,15}$'),
  constraint ck_agreement_methods__version_no check (version_no >= 1),
  constraint ck_agreement_methods__status check (status in ('draft','active','superseded')),
  constraint ck_agreement_methods__spec check (jsonb_typeof(spec) = 'object'),
  constraint ck_agreement_methods__spec_sha256 check (spec_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_agreement_methods__plain_summary check (char_length(plain_summary) between 1 and 20000),
  -- METHOD/publish is consequential (C6): an active or superseded version carries its approver and DR.
  constraint ck_agreement_methods__published check (status = 'draft'
    or (approved_by_user_id is not null and decision_record_id is not null and activated_at is not null))
);
create unique index uq_agreement_methods__one_active on quality.agreement_methods (method_key) where status = 'active';
comment on table quality.agreement_methods is 'The versioned statistical method, AGR-1 at MVP (16 §2.2, §4.8.11). class:versioned_document; retention:quality_method';

create table quality.ceiling_references (
  id uuid not null default app.uuid_v7(),
  label text not null,
  citation text not null,
  source_url text,
  statistic text not null,
  value_bps int not null,
  n_items int,
  task_family text not null,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_ceiling_references primary key (id),
  constraint uq_ceiling_references__label_citation unique (label, citation),
  constraint ck_ceiling_references__label check (char_length(label) between 1 and 200),
  -- Never displayed without its citation (L-11).
  constraint ck_ceiling_references__citation check (char_length(btrim(citation)) between 10 and 2000),
  constraint ck_ceiling_references__source_url check (source_url ~ '^https://'),
  constraint ck_ceiling_references__statistic check (statistic in ('percent_agreement','krippendorff_alpha','cohen_kappa','fleiss_kappa','other')),
  constraint ck_ceiling_references__value_bps check (value_bps between -10000 and 10000),
  constraint ck_ceiling_references__n_items check (n_items >= 1),
  constraint ck_ceiling_references__task_family check (char_length(task_family) between 1 and 200),
  constraint ck_ceiling_references__status check (status in ('active','retired'))
);
comment on table quality.ceiling_references is 'Published external human–human agreement figures, shown only as labelled references (16 §2.2, §4.9.3). class:reference; retention:quality_method';

create table quality.agreement_runs (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  project_id uuid,
  trigger text not null,
  method_version_id uuid not null,
  as_of timestamptz not null,
  input_sha256 char(64),
  observation_count int,
  seed_hex char(32) not null,
  status text not null default 'queued',
  error_code text,
  job_run_id uuid,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_agreement_runs primary key (id),
  constraint uq_agreement_runs__tenant_id unique (lab_org_id, id),
  constraint fk_agreement_runs__method_version_id foreign key (method_version_id) references quality.agreement_methods (id),
  constraint ck_agreement_runs__trigger check (trigger in ('schedule_daily','schedule_weekly','batch_prepared','pilot_results','ceiling_measurement','gold_change','manual_recompute','ledger_freeze')),
  constraint ck_agreement_runs__input_sha256 check (input_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_agreement_runs__observation_count check (observation_count >= 0),
  constraint ck_agreement_runs__seed_hex check (seed_hex ~ '^[0-9a-f]{32}$'),
  constraint ck_agreement_runs__status check (status in ('queued','running','completed','failed')),
  constraint ck_agreement_runs__running check (status in ('queued') or (started_at is not null)),
  constraint ck_agreement_runs__input check (status not in ('running','completed') or (input_sha256 is not null and observation_count is not null)),
  constraint ck_agreement_runs__completed check ((status = 'completed') = (completed_at is not null)),
  constraint ck_agreement_runs__failed check (status <> 'failed' or error_code is not null),
  constraint ck_agreement_runs__project_tenant check (project_id is null or lab_org_id is not null)
);
create unique index uq_agreement_runs__one_open on quality.agreement_runs
  (coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid), trigger) where status in ('queued','running');
create index ix_agreement_runs__project on quality.agreement_runs (project_id, as_of desc);
comment on table quality.agreement_runs is 'One computation over a frozen set of observations (16 §2.2, §3.12; C6). class:mutable; retention:quality_method';

create table quality.agreement_snapshots (
  id uuid not null default app.uuid_v7(),
  run_id uuid not null,
  lab_org_id uuid,
  metric_kind text not null,
  scope_kind text not null,
  scope_key text not null,
  project_id uuid,
  field_id uuid,
  standard_version_id uuid,
  clause_id uuid,
  delivery_batch_id uuid,
  pilot_round_id uuid,
  subject_practitioner_id uuid,
  unit_key text,
  period_start timestamptz,
  period_end timestamptz not null,
  coefficient text not null,
  scale_kind text,
  value numeric(9,6),
  ci_low numeric(9,6),
  ci_high numeric(9,6),
  ci_method text not null,
  confidence_bps int not null default 9500,
  bootstrap_replicates int,
  n_units int not null,
  n_pairable_values int,
  n_raters int,
  n_items int not null,
  n_eff numeric(12,2),
  observed_disagreement numeric(12,8),
  expected_disagreement numeric(12,8),
  prevalence_flag boolean not null default false,
  ceiling_kind text not null,
  ceiling_snapshot_id uuid,
  ceiling_reference_id uuid,
  delta_vs_ceiling numeric(9,6),
  delta_ci_low numeric(9,6),
  delta_ci_high numeric(9,6),
  ceiling_status text,
  target_value numeric(9,6),
  target_status text not null,
  reporting_state text not null,
  method_version_id uuid not null,
  input_sha256 char(64) not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_agreement_snapshots primary key (id),
  constraint uq_agreement_snapshots__tenant_id unique (lab_org_id, id),
  constraint fk_agreement_snapshots__run_id foreign key (run_id) references quality.agreement_runs (id),
  constraint fk_agreement_snapshots__tenant_run foreign key (lab_org_id, run_id) references quality.agreement_runs (lab_org_id, id),
  constraint fk_agreement_snapshots__method_version_id foreign key (method_version_id) references quality.agreement_methods (id),
  constraint fk_agreement_snapshots__ceiling_snapshot_id foreign key (ceiling_snapshot_id) references quality.agreement_snapshots (id),
  constraint fk_agreement_snapshots__ceiling_reference_id foreign key (ceiling_reference_id) references quality.ceiling_references (id),
  constraint ck_agreement_snapshots__metric_kind check (metric_kind in ('panel_agreement','expert_ceiling','referee_agreement','referee_author_agreement','adjudicator_agreement','gold_accuracy','observed_agreement','review_outcome_rate','challenge_rate','reversal_rate','realism_share','cohort_disparity')),
  constraint ck_agreement_snapshots__scope_kind check (scope_kind in ('network','field','project','engagement','standard_version','clause','criterion','batch','pilot_round','gold_set_version','referee','practitioner','cohort')),
  constraint ck_agreement_snapshots__scope_key check (char_length(scope_key) between 1 and 1000),
  constraint ck_agreement_snapshots__person_scope check (scope_kind not in ('referee','practitioner') or subject_practitioner_id is not null),
  constraint ck_agreement_snapshots__batch_scope check (scope_kind <> 'batch' or delivery_batch_id is not null),
  constraint ck_agreement_snapshots__project_scope check (scope_kind <> 'project' or project_id is not null),
  constraint ck_agreement_snapshots__period check (period_start is null or period_start <= period_end),
  constraint ck_agreement_snapshots__coefficient check (coefficient in ('krippendorff_alpha','cohen_kappa','fleiss_kappa','gwet_ac1','percent_agreement','proportion','hajek_proportion','difference')),
  constraint ck_agreement_snapshots__scale_kind check (scale_kind in ('nominal','ordinal','interval')),
  constraint ck_agreement_snapshots__ci_method check (ci_method in ('bootstrap_bca','bootstrap_percentile','wilson','wilson_kish','none')),
  constraint ck_agreement_snapshots__confidence_bps check (confidence_bps between 5000 and 9999),
  constraint ck_agreement_snapshots__bootstrap check ((ci_method like 'bootstrap%') = (bootstrap_replicates is not null) and (bootstrap_replicates is null or bootstrap_replicates >= 100)),
  constraint ck_agreement_snapshots__counts check (n_units >= 0 and n_items >= 0 and n_pairable_values >= 0 and n_raters >= 0 and n_eff >= 0),
  constraint ck_agreement_snapshots__ci_order check (ci_low is null or ci_high is null or ci_low <= ci_high),
  -- C16 (Q-INV-5): a lab-facing or Ledger-bound figure carries coefficient, CI, n units, n raters, ceiling kind
  -- and method version, or an explicit non-reportable state.
  constraint ck_agreement_snapshots__reportable_has_ci_n check (reporting_state not in ('reportable','preliminary')
    or (value is not null and ci_low is not null and ci_high is not null and ci_method <> 'none' and n_raters is not null and n_units > 0)),
  constraint ck_agreement_snapshots__not_computable check (reporting_state <> 'not_computable' or (value is null and ci_low is null and ci_high is null)),
  constraint ck_agreement_snapshots__ci_needs_value check (value is not null or (ci_low is null and ci_high is null)),
  constraint ck_agreement_snapshots__ceiling_kind check (ceiling_kind in ('project_measured','pooled_task_family','published_reference','none')),
  constraint ck_agreement_snapshots__ceiling_source check (
       (ceiling_kind in ('project_measured','pooled_task_family') and ceiling_snapshot_id is not null and ceiling_reference_id is null)
    or (ceiling_kind = 'published_reference' and ceiling_reference_id is not null and ceiling_snapshot_id is null)
    or (ceiling_kind = 'none' and ceiling_snapshot_id is null and ceiling_reference_id is null)),
  constraint ck_agreement_snapshots__ceiling_status check (ceiling_status in ('above','consistent','below','no_ceiling')),
  constraint ck_agreement_snapshots__no_ceiling check (ceiling_kind <> 'none' or ceiling_status is null or ceiling_status = 'no_ceiling'),
  constraint ck_agreement_snapshots__delta_ci check (delta_ci_low is null or delta_ci_high is null or delta_ci_low <= delta_ci_high),
  constraint ck_agreement_snapshots__target_status check (target_status in ('meets','below','inconclusive','not_set')),
  constraint ck_agreement_snapshots__target check ((target_status = 'not_set') = (target_value is null)),
  constraint ck_agreement_snapshots__reporting_state check (reporting_state in ('reportable','preliminary','insufficient_n','not_computable')),
  constraint ck_agreement_snapshots__input_sha256 check (input_sha256 ~ '^[0-9a-f]{64}$')
);
create index ix_agreement_snapshots__lookup on quality.agreement_snapshots (lab_org_id, project_id, metric_kind, scope_kind, period_end desc);
create index ix_agreement_snapshots__run on quality.agreement_snapshots (run_id);
create unique index uq_agreement_snapshots__run_scope on quality.agreement_snapshots
  (run_id, metric_kind, scope_key, coalesce(unit_key, ''), coalesce(period_start, '-infinity'::timestamptz));
create index ix_agreement_snapshots__subject on quality.agreement_snapshots (subject_practitioner_id) where subject_practitioner_id is not null;
create index ix_agreement_snapshots__batch on quality.agreement_snapshots (delivery_batch_id) where delivery_batch_id is not null;
comment on table quality.agreement_snapshots is 'One computed figure for one scope; frozen figures feed ledger.metric_values (16 §2.2, §4.8; C6, C16). class:append_only; retention:quality_method';

create table quality.rating_observations (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  project_id uuid,
  engagement_id uuid,
  item_id uuid not null,
  unit_key text not null,
  scale_kind text not null,
  scale_key text not null,
  value_num numeric(10,4),
  value_cat text,
  rater_practitioner_id uuid,
  rater_role text not null,
  source_type text not null,
  source_id uuid not null,
  submission_revision_no int,
  is_first_revision boolean not null default false,
  is_final boolean not null default false,
  is_independent boolean not null default false,
  purpose text not null,
  standard_version_id uuid not null,
  field_id uuid not null,
  brief_type text not null,
  clause_id uuid,
  excluded boolean not null default false,
  observed_at timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_rating_observations primary key (id),
  constraint uq_rating_observations__tenant_id unique (lab_org_id, id),
  constraint uq_rating_observations__source unique (source_type, source_id, unit_key),
  constraint ck_rating_observations__unit_key check (unit_key ~ '^(pref|rank:[0-9]+>[0-9]+|crit:[a-z0-9_.-]+|total|decision|check:[a-z0-9_.-]+|realism)$'),
  constraint ck_rating_observations__scale_kind check (scale_kind in ('nominal','ordinal','interval')),
  constraint ck_rating_observations__scale_key check (scale_key ~ '^[a-z0-9_]{1,40}$'),
  constraint ck_rating_observations__one_value check (
       (scale_kind = 'nominal' and value_cat is not null and value_num is null)
    or (scale_kind in ('ordinal','interval') and value_num is not null and value_cat is null)),
  constraint ck_rating_observations__value_cat check (char_length(value_cat) <= 64),
  constraint ck_rating_observations__rater_role check (rater_role in ('author','referee','double_blind_referee','adjudicator','ceiling_rater','lab_reference')),
  constraint ck_rating_observations__rater check ((rater_practitioner_id is null) = (rater_role = 'lab_reference')),
  constraint ck_rating_observations__source_type check (source_type in ('submission','review','adjudication','gold_reference')),
  constraint ck_rating_observations__purpose check (purpose in ('production','pilot','qualification','calibration','ceiling','realism','gold_check')),
  constraint ck_rating_observations__brief_type check (brief_type in ('pairwise','ranked','rubric_grade','rubric_author','reference_response','code')),
  constraint ck_rating_observations__revision check (submission_revision_no is null or submission_revision_no >= 1),
  constraint ck_rating_observations__first_revision check (not is_first_revision or (source_type = 'submission' and submission_revision_no = 1))
);
create index ix_rating_observations__compute on quality.rating_observations (lab_org_id, project_id, unit_key, item_id) where not excluded;
create index ix_rating_observations__item on quality.rating_observations (item_id);
create index ix_rating_observations__rater on quality.rating_observations (rater_practitioner_id, observed_at);
comment on table quality.rating_observations is 'Every comparable judgment, one value per (item, unit, rater, source); rebuildable (16 §2.2, §4.8.2). class:projection; retention:quality_tenant';

create table quality.item_verdicts (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  item_id uuid not null,
  version_no int not null,
  supersedes_id uuid,
  verdict jsonb not null,
  verdict_schema_version int not null default 1,
  how_reached text not null,
  source_submission_ids uuid[] not null,
  deciding_review_id uuid,
  standard_version_id uuid not null,
  finalised_reason text not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_item_verdicts primary key (id),
  constraint uq_item_verdicts__tenant_id unique (lab_org_id, id),
  constraint uq_item_verdicts__item_version unique (item_id, version_no),
  constraint fk_item_verdicts__tenant_supersedes foreign key (lab_org_id, supersedes_id) references quality.item_verdicts (lab_org_id, id),
  constraint fk_item_verdicts__deciding_review_id foreign key (deciding_review_id) references quality.reviews (id),
  constraint ck_item_verdicts__version_no check (version_no >= 1),
  constraint ck_item_verdicts__supersedes check ((version_no = 1) = (supersedes_id is null)),
  constraint ck_item_verdicts__verdict check (jsonb_typeof(verdict) = 'object'),
  constraint ck_item_verdicts__verdict_schema_version check (verdict_schema_version >= 1),
  constraint ck_item_verdicts__how_reached check (how_reached in ('single_author','unanimous','majority','referee','escalated')),
  constraint ck_item_verdicts__sources check (quality.uuid_set_valid(source_submission_ids)),
  constraint ck_item_verdicts__deciding_review check (how_reached not in ('referee','escalated') or deciding_review_id is not null),
  constraint ck_item_verdicts__finalised_reason check (finalised_reason in ('initial','challenge_outcome','reference_correction','lab_issue_rework'))
);
create index ix_item_verdicts__tenant_item on quality.item_verdicts (lab_org_id, item_id, version_no desc);
comment on table quality.item_verdicts is 'The final accepted verdict per item; each change is a new version (16 §2.2, §4.4; Q-INV-18). class:append_only; retention:quality_tenant';

-- ---------------------------------------------------------------------------------------
-- Pilots (L-10)
-- ---------------------------------------------------------------------------------------
create table quality.pilot_rounds (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  engagement_id uuid not null,
  round_no int not null,
  standard_version_id uuid not null,
  gold_set_version_id uuid,
  planned_item_count int not null,
  practitioner_count int not null,
  referee_count int not null,
  status text not null default 'planned',
  results_run_id uuid,
  decision text,
  decision_note text,
  decided_by_user_id uuid,
  decision_record_id uuid,
  started_at timestamptz,
  results_ready_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_pilot_rounds primary key (id),
  constraint uq_pilot_rounds__tenant_id unique (lab_org_id, id),
  constraint uq_pilot_rounds__project_round unique (project_id, round_no),
  constraint fk_pilot_rounds__gold_set_version_id foreign key (gold_set_version_id) references quality.gold_set_versions (id),
  constraint fk_pilot_rounds__tenant_gold_set_version foreign key (lab_org_id, gold_set_version_id) references quality.gold_set_versions (lab_org_id, id),
  constraint fk_pilot_rounds__results_run_id foreign key (results_run_id) references quality.agreement_runs (id),
  constraint fk_pilot_rounds__tenant_results_run foreign key (lab_org_id, results_run_id) references quality.agreement_runs (lab_org_id, id),
  constraint ck_pilot_rounds__round_no check (round_no >= 1),
  constraint ck_pilot_rounds__planned_item_count check (planned_item_count > 0),
  constraint ck_pilot_rounds__counts check (practitioner_count >= 0 and referee_count >= 0),
  constraint ck_pilot_rounds__status check (status in ('planned','in_progress','results_ready','decided','cancelled')),
  constraint ck_pilot_rounds__decision check (decision in ('go','revise','stop')),
  constraint ck_pilot_rounds__decision_note check (char_length(decision_note) between 20 and 5000),
  constraint ck_pilot_rounds__decided check ((status = 'decided') = (decision is not null)
    and (status <> 'decided' or (decision_note is not null and decided_by_user_id is not null
                                 and decision_record_id is not null and decided_at is not null))),
  constraint ck_pilot_rounds__results_ready check (status not in ('results_ready','decided') or (results_run_id is not null and results_ready_at is not null))
);
comment on table quality.pilot_rounds is 'A lab''s calibration batch with a go / revise / stop decision (16 §2.2, §3.9, L-10). class:mutable; retention:quality_tenant';

alter table quality.agreement_snapshots
  add constraint fk_agreement_snapshots__pilot_round_id foreign key (pilot_round_id) references quality.pilot_rounds (id);

create table quality.pilot_criterion_results (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  pilot_round_id uuid not null,
  sow_version_id uuid not null,
  criterion_key text not null,
  criterion_text text not null,
  metric text not null,
  target jsonb not null,
  observed jsonb,
  evidence_snapshot_id uuid,
  status text not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_pilot_criterion_results primary key (id),
  constraint uq_pilot_criterion_results__tenant_id unique (lab_org_id, id),
  constraint uq_pilot_criterion_results__natural unique (pilot_round_id, criterion_key),
  constraint fk_pilot_criterion_results__tenant_pilot foreign key (lab_org_id, pilot_round_id) references quality.pilot_rounds (lab_org_id, id),
  constraint fk_pilot_criterion_results__evidence_snapshot_id foreign key (evidence_snapshot_id) references quality.agreement_snapshots (id),
  constraint ck_pilot_criterion_results__criterion_key check (criterion_key ~ '^[a-z0-9_.-]{1,64}$'),
  constraint ck_pilot_criterion_results__criterion_text check (char_length(criterion_text) between 1 and 2000),
  constraint ck_pilot_criterion_results__metric check (metric in ('agreement','ceiling_fraction','gold_accuracy','referee_reversal_rate','minutes_per_item','realism_share','manual')),
  constraint ck_pilot_criterion_results__target check (jsonb_typeof(target) = 'object' and target ->> 'op' in ('gte','lte') and jsonb_typeof(target -> 'value') = 'number'),
  constraint ck_pilot_criterion_results__observed check (observed is null or jsonb_typeof(observed) = 'object'),
  constraint ck_pilot_criterion_results__status check (status in ('met','not_met','not_measurable')),
  -- §4.8.10: met / not_met only on a measured interval; otherwise not_measurable ("inconclusive at n").
  constraint ck_pilot_criterion_results__measured check (status = 'not_measurable' or observed is not null)
);
comment on table quality.pilot_criterion_results is 'SOW exit criteria evaluated for a pilot round against the CI (16 §2.2, §4.7). class:mutable; retention:quality_tenant';

create table quality.reference_disagreement_actions (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  pilot_round_id uuid,
  gold_item_id uuid not null,
  action text not null,
  note_sha256 char(64),
  acted_by_user_id uuid not null,
  follow_up_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_reference_disagreement_actions primary key (id),
  constraint uq_reference_disagreement_actions__tenant_id unique (lab_org_id, id),
  constraint fk_reference_disagreement_actions__tenant_pilot foreign key (lab_org_id, pilot_round_id) references quality.pilot_rounds (lab_org_id, id),
  constraint fk_reference_disagreement_actions__tenant_gold_item foreign key (lab_org_id, gold_item_id) references quality.gold_items (lab_org_id, id),
  constraint fk_reference_disagreement_actions__note_sha256 foreign key (note_sha256) references quality.quality_texts (text_sha256),
  constraint ck_reference_disagreement_actions__action check (action in ('reference_wrong','clarify_standard','practitioners_wrong'))
);
create unique index uq_reference_disagreement_actions__natural on quality.reference_disagreement_actions (gold_item_id, action, acted_by_user_id);
comment on table quality.reference_disagreement_actions is 'L-10 row actions on reference disagreements (16 §2.2, §4.7). class:append_only; retention:quality_tenant';

-- ---------------------------------------------------------------------------------------
-- Authenticity (C9, C16, C4)
-- ---------------------------------------------------------------------------------------
create table quality.authenticity_investigations (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  subject_practitioner_id uuid not null,
  project_id uuid,
  status text not null default 'open',
  independent_signal_count int not null default 0,
  has_non_detector_signal boolean not null default false,
  analysis_sha256 char(64),
  analyst_user_id uuid,
  account_requested_at timestamptz,
  account_received_at timestamptz,
  account_request_waived boolean not null default false,
  waiver_legal_approver_id uuid,
  evidence_item_ids uuid[] not null default '{}',
  ai_use_policy_ref text,
  outcome text,
  decision_record_id uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_authenticity_investigations primary key (id),
  constraint uq_authenticity_investigations__tenant_id unique (lab_org_id, id),
  constraint fk_authenticity_investigations__analysis_sha256 foreign key (analysis_sha256) references quality.quality_texts (text_sha256),
  constraint ck_authenticity_investigations__status check (status in ('open','needs_corroboration','awaiting_account','analysis','decided')),
  constraint ck_authenticity_investigations__independent_signal_count check (independent_signal_count >= 0),
  constraint ck_authenticity_investigations__waiver check (not account_request_waived or waiver_legal_approver_id is not null),
  constraint ck_authenticity_investigations__account_order check (account_received_at is null or account_requested_at is not null),
  constraint ck_authenticity_investigations__analyst check ((analysis_sha256 is null) = (analyst_user_id is null)),
  constraint ck_authenticity_investigations__ai_use_policy_ref check (char_length(ai_use_policy_ref) between 1 and 200),
  constraint ck_authenticity_investigations__outcome check (outcome in ('cleared','coaching','restriction_proposed')),
  constraint ck_authenticity_investigations__decided check ((status = 'decided') = (outcome is not null)
    and (status <> 'decided' or (decision_record_id is not null and decided_at is not null))),
  -- AE-1 (16 §4.10, C16, Q-INV-13): a restriction proposal needs ≥ 2 independent signals, one not a detector,
  -- a written analysis by a qualified human, the practitioner's account (or its Legal-approved waiver),
  -- evidence attached through 18 and the AI-use policy cited. The linked signal rows are re-counted in part 2.
  constraint ck_authenticity_investigations__evidence_standard check (outcome is distinct from 'restriction_proposed' or (
        independent_signal_count >= 2 and has_non_detector_signal and analysis_sha256 is not null
    and (account_received_at is not null or account_requested_at is not null or account_request_waived)
    and cardinality(evidence_item_ids) >= 1 and ai_use_policy_ref is not null))
);
create index ix_authenticity_investigations__subject on quality.authenticity_investigations (subject_practitioner_id, created_at desc);
comment on table quality.authenticity_investigations is 'Investigation to the A-15 evidence standard AE-1 (16 §2.2, §3.11, §4.10). class:mutable; retention:quality_practitioner';

create table quality.authenticity_signals (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  subject_practitioner_id uuid not null,
  submission_id uuid,
  brief_id uuid,
  item_id uuid,
  signal_type text not null,
  signal_class text not null,
  strength text not null,
  score numeric(10,4),
  rule_id text,
  rule_version text,
  details jsonb not null default '{}',
  status text not null,
  suppressed_reason text,
  investigation_id uuid,
  reported_by_user_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_authenticity_signals primary key (id),
  constraint uq_authenticity_signals__tenant_id unique (lab_org_id, id),
  constraint fk_authenticity_signals__investigation_id foreign key (investigation_id) references quality.authenticity_investigations (id),
  -- C9 allowlist (16 §4.10): nothing reads screenshots, keystrokes, pointer data, clipboard, tabs or audio.
  constraint ck_authenticity_signals__signal_type check (signal_type in ('referee_suspicion','client_flag','time_length_anomaly','near_duplicate_text','stylistic_shift','model_output_similarity','insertion_burst')),
  constraint ck_authenticity_signals__signal_class check (
       (signal_class = 'detector' and signal_type in ('stylistic_shift','model_output_similarity'))
    or (signal_class = 'process' and signal_type in ('time_length_anomaly','near_duplicate_text','insertion_burst'))
    or (signal_class = 'human' and signal_type in ('referee_suspicion','client_flag'))),
  constraint ck_authenticity_signals__strength check (strength in ('weak','moderate','strong')),
  constraint ck_authenticity_signals__rule check ((rule_id is null) = (rule_version is null) and (signal_class = 'human' or rule_id is not null)),
  constraint ck_authenticity_signals__human_reporter check (signal_class <> 'human' or reported_by_user_id is not null),
  constraint ck_authenticity_signals__details check (jsonb_typeof(details) = 'object'),
  constraint ck_authenticity_signals__status check (status in ('recorded','suppressed','linked','closed')),
  constraint ck_authenticity_signals__suppressed_reason check (suppressed_reason in ('policy_allows_tool','duplicate','rule_retired')),
  constraint ck_authenticity_signals__suppressed check ((status = 'suppressed') = (suppressed_reason is not null)),
  constraint ck_authenticity_signals__linked check (status <> 'linked' or investigation_id is not null)
);
create index ix_authenticity_signals__subject on quality.authenticity_signals (subject_practitioner_id, created_at desc);
create index ix_authenticity_signals__queue on quality.authenticity_signals (status, created_at) where status = 'recorded';
create index ix_authenticity_signals__investigation on quality.authenticity_signals (investigation_id) where investigation_id is not null;
comment on table quality.authenticity_signals is 'A non-decisive indicator of possible AI substitution or fraud (16 §2.2, §3.10, §4.10; C9). class:mutable; retention:quality_practitioner';

-- ---------------------------------------------------------------------------------------
-- Lab issues (L-14; v1 — MVP records tagged support threads here manually)
-- ---------------------------------------------------------------------------------------
create table quality.lab_issues (
  id uuid not null default app.uuid_v7(),
  ref text not null default app.new_ref('LI'),
  lab_org_id uuid not null,
  project_id uuid not null,
  category text not null,
  title text not null,
  description text not null,
  linked_clause_id uuid,
  is_about_one_practitioner boolean not null default false,
  routed_practitioner_id uuid,
  owner_kind text not null,
  owner_practitioner_id uuid,
  owner_user_id uuid,
  status text not null default 'open',
  resolution_type text,
  resolution_note text,
  resolution_standard_version_id uuid,
  reworked_item_count int,
  raised_by_user_id uuid,
  origin_module text,
  origin_ref text,
  first_response_due_at timestamptz,
  first_responded_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_lab_issues primary key (id),
  constraint uq_lab_issues__tenant_id unique (lab_org_id, id),
  constraint uq_lab_issues__ref unique (ref),
  constraint ck_lab_issues__ref check (ref ~ '^LI-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_lab_issues__category check (category in ('standard_unclear','systematic_error','item_level_error','content_problem','delivery_format')),
  constraint ck_lab_issues__title check (char_length(title) between 3 and 200),
  constraint ck_lab_issues__description check (char_length(description) between 1 and 5000),
  constraint ck_lab_issues__routed check (not is_about_one_practitioner or routed_practitioner_id is not null),
  constraint ck_lab_issues__owner_kind check (owner_kind in ('referee','delivery_lead','standards_author')),
  constraint ck_lab_issues__owner check (
       (owner_kind in ('referee','standards_author') and owner_practitioner_id is not null)
    or (owner_kind = 'delivery_lead' and owner_user_id is not null)),
  constraint ck_lab_issues__status check (status in ('open','awaiting_lab','in_progress','resolved')),
  constraint ck_lab_issues__resolution_type check (resolution_type in ('standard_clarified','items_reworked','practitioner_feedback_given','no_change_explained','escalated')),
  constraint ck_lab_issues__resolved check (status <> 'resolved' or (resolution_type is not null and resolved_at is not null)),
  constraint ck_lab_issues__items_reworked check (resolution_type is distinct from 'items_reworked' or coalesce(reworked_item_count, 0) >= 1),
  constraint ck_lab_issues__standard_clarified check (resolution_type is distinct from 'standard_clarified' or resolution_standard_version_id is not null),
  constraint ck_lab_issues__resolution_note check (char_length(resolution_note) <= 5000),
  constraint ck_lab_issues__reworked_item_count check (reworked_item_count >= 0),
  -- RaiseLabIssue: a lab member, a support escalation or the system (onBatchReworkRequested, 35 R-041).
  constraint ck_lab_issues__raised_by check (raised_by_user_id is not null or origin_module is not null),
  -- 35 R-162: optional origin {module, ref} echoed in quality.lab_issue.raised.
  constraint ck_lab_issues__origin check ((origin_module is null) = (origin_ref is null)
    and (origin_module is null or origin_module in ('delivery','support','ops','labs'))),
  constraint ck_lab_issues__origin_ref check (char_length(origin_ref) between 1 and 64)
);
create index ix_lab_issues__project on quality.lab_issues (lab_org_id, project_id, status);
create index ix_lab_issues__owner_practitioner on quality.lab_issues (owner_practitioner_id) where owner_practitioner_id is not null;
create index ix_lab_issues__due on quality.lab_issues (first_response_due_at) where status = 'open';
comment on table quality.lab_issues is 'Lab feedback routed through Referees, never to a practitioner directly (16 §2.2, §3.13, §4.11; C20). class:mutable; retention:quality_tenant';

create table quality.lab_issue_items (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  lab_issue_id uuid not null,
  item_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_lab_issue_items primary key (id),
  constraint uq_lab_issue_items__tenant_id unique (lab_org_id, id),
  constraint uq_lab_issue_items__natural unique (lab_issue_id, item_id),
  constraint fk_lab_issue_items__tenant_issue foreign key (lab_org_id, lab_issue_id) references quality.lab_issues (lab_org_id, id)
);
comment on table quality.lab_issue_items is 'Items affected by a lab issue (16 §2.2). class:append_only; retention:quality_tenant';

create table quality.lab_issue_messages (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  lab_issue_id uuid not null,
  author_kind text not null,
  author_user_id uuid,
  visibility text not null,
  body_sha256 char(64) not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_lab_issue_messages primary key (id),
  constraint uq_lab_issue_messages__tenant_id unique (lab_org_id, id),
  constraint fk_lab_issue_messages__tenant_issue foreign key (lab_org_id, lab_issue_id) references quality.lab_issues (lab_org_id, id),
  constraint fk_lab_issue_messages__body_sha256 foreign key (body_sha256) references quality.quality_texts (text_sha256),
  constraint ck_lab_issue_messages__author_kind check (author_kind in ('lab_member','referee','delivery_lead','standards_author','system')),
  constraint ck_lab_issue_messages__author_user check ((author_user_id is null) = (author_kind = 'system')),
  constraint ck_lab_issue_messages__visibility check (visibility in ('lab_and_staff','internal')),
  -- A lab member's message is always visible to the lab side.
  constraint ck_lab_issue_messages__lab_visible check (author_kind <> 'lab_member' or visibility = 'lab_and_staff')
);
create index ix_lab_issue_messages__issue on quality.lab_issue_messages (lab_issue_id, recorded_at);
comment on table quality.lab_issue_messages is 'Lab-issue thread; the lab sees roles, never names (16 §2.2, L-14). class:append_only; retention:quality_tenant';

-- ---------------------------------------------------------------------------------------
-- v2 tables (16 §2.2 "Deferred tables"; L-23, L-24, M-44). Designed now so the schema is final.
-- [decided in build] ablation results are a separate append-only table, because 16 requires the pre-registration
-- hash to be stored before any result row.
-- ---------------------------------------------------------------------------------------
create table quality.ablation_studies (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  title text not null,
  base_model text not null,
  conditions jsonb not null,
  eval_sets jsonb not null,
  pre_registration_sha256 char(64),
  pre_registered_at timestamptz,
  pre_registration_file_id uuid,
  status text not null default 'requested',
  result_file_id uuid,
  requested_by_user_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_ablation_studies primary key (id),
  constraint uq_ablation_studies__tenant_id unique (lab_org_id, id),
  constraint ck_ablation_studies__title check (char_length(title) between 3 and 200),
  constraint ck_ablation_studies__base_model check (char_length(base_model) between 1 and 200),
  constraint ck_ablation_studies__conditions check (jsonb_typeof(conditions) = 'array' and jsonb_array_length(conditions) >= 2),
  constraint ck_ablation_studies__eval_sets check (jsonb_typeof(eval_sets) = 'array' and jsonb_array_length(eval_sets) >= 1),
  constraint ck_ablation_studies__pre_registration_sha256 check (pre_registration_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_ablation_studies__status check (status in ('requested','pre_registered','training','evaluating','reported')),
  constraint ck_ablation_studies__pre_registered check (status = 'requested'
    or (pre_registration_sha256 is not null and pre_registered_at is not null)),
  constraint ck_ablation_studies__reported check (status <> 'reported' or result_file_id is not null)
);
comment on table quality.ablation_studies is 'Blind ablation study with pre-registration (v2; 16 §2.2 deferred tables, L-23, M-44). class:mutable; retention:quality_tenant';

create table quality.ablation_results (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  ablation_study_id uuid not null,
  eval_set_key text not null,
  condition_key text not null,
  delta_value numeric(12,6) not null,
  ci_low numeric(12,6),
  ci_high numeric(12,6),
  ci_method text not null,
  n_items int not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_ablation_results primary key (id),
  constraint uq_ablation_results__tenant_id unique (lab_org_id, id),
  constraint uq_ablation_results__natural unique (ablation_study_id, eval_set_key, condition_key),
  constraint fk_ablation_results__tenant_study foreign key (lab_org_id, ablation_study_id) references quality.ablation_studies (lab_org_id, id),
  constraint ck_ablation_results__keys check (eval_set_key ~ '^[a-z0-9_.-]{1,64}$' and condition_key ~ '^[a-z0-9_.-]{1,64}$'),
  constraint ck_ablation_results__ci check (ci_method = 'none' or (ci_low is not null and ci_high is not null and ci_low <= ci_high)),
  constraint ck_ablation_results__ci_method check (ci_method in ('bootstrap_bca','bootstrap_percentile','wilson','none')),
  constraint ck_ablation_results__n_items check (n_items >= 1)
);
comment on table quality.ablation_results is 'Delta per eval set with CI for an ablation study; only after pre-registration (v2, L-23). class:append_only; retention:quality_tenant';

create table quality.model_error_findings (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  failure_mode text not null,
  field_id uuid not null,
  n_items int not null,
  model_agreement_bps int not null,
  practitioner_agreement_snapshot_id uuid,
  severity text not null,
  example_item_ids uuid[] not null default '{}',
  status text not null default 'draft',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_model_error_findings primary key (id),
  constraint uq_model_error_findings__tenant_id unique (lab_org_id, id),
  constraint fk_model_error_findings__tenant_snapshot foreign key (lab_org_id, practitioner_agreement_snapshot_id) references quality.agreement_snapshots (lab_org_id, id),
  constraint ck_model_error_findings__failure_mode check (char_length(failure_mode) between 3 and 200),
  constraint ck_model_error_findings__n_items check (n_items >= 1),
  constraint ck_model_error_findings__model_agreement_bps check (model_agreement_bps between 0 and 10000),
  constraint ck_model_error_findings__severity check (severity in ('low','medium','high')),
  constraint ck_model_error_findings__examples check (cardinality(example_item_ids) <= 20),
  constraint ck_model_error_findings__status check (status in ('draft','published','withdrawn'))
);
comment on table quality.model_error_findings is 'Model failure modes where practitioners agree and the model is wrong (v2; 16 §2.2 deferred tables, L-24). class:mutable; retention:quality_tenant';

-- ---------------------------------------------------------------------------------------
-- Classification (00 §14): PII tags. Practitioner ids are pii:indirect; lab free text tenant:confidential.
-- ---------------------------------------------------------------------------------------
select platform.tag_columns('quality.review_policies', 'internal');
select platform.tag_columns('quality.submission_assessments', 'internal', '{"author_practitioner_id":"pii:indirect"}');
select platform.tag_columns('quality.referee_qualifications', 'internal', '{"practitioner_id":"pii:indirect"}');
select platform.tag_columns('quality.reviews', 'internal', '{"author_practitioner_id":"pii:indirect","referee_practitioner_id":"pii:indirect","cover_message":"pii:indirect","own_verdict":"tenant:confidential"}');
select platform.tag_columns('quality.quality_texts', 'internal', '{"body":"pii:indirect"}');
select platform.tag_columns('quality.review_issues', 'internal', '{"comment":"pii:indirect","suggested_correction":"pii:indirect","anchor":"tenant:confidential"}');
select platform.tag_columns('quality.issue_messages', 'internal', '{"author_user_id":"pii:indirect"}');
select platform.tag_columns('quality.gold_sets', 'internal');
select platform.tag_columns('quality.gold_set_versions', 'internal');
select platform.tag_columns('quality.gold_items', 'tenant:confidential', '{"id":"internal","lab_org_id":"internal","gold_set_version_id":"internal","item_id":"internal","status":"internal","created_at":"internal","created_by":"internal","updated_at":"internal","updated_by":"internal","lock_version":"internal"}');
select platform.tag_columns('quality.adjudications', 'internal', '{"adjudicator_practitioner_id":"pii:indirect","adjudicator_user_id":"pii:indirect","values":"tenant:confidential"}');
select platform.tag_columns('quality.calibration_rounds', 'internal', '{"practitioner_id":"pii:indirect"}');
select platform.tag_columns('quality.calibration_results', 'internal', '{"unit_results":"tenant:confidential"}');
select platform.tag_columns('quality.challenges', 'internal', '{"practitioner_id":"pii:indirect","second_referee_practitioner_id":"pii:indirect","statement":"pii:indirect","conflict_exclusions":"pii:indirect","assignment_note":"pii:indirect"}');
select platform.tag_columns('quality.challenge_points', 'internal', '{"outcome_reasoning":"pii:indirect"}');
select platform.tag_columns('quality.challenge_decisions', 'internal', '{"decided_by_practitioner_id":"pii:indirect"}');
select platform.tag_columns('quality.referee_calibration_flags', 'internal', '{"practitioner_id":"pii:indirect"}');
select platform.tag_columns('quality.referee_assignments', 'internal', '{"practitioner_id":"pii:indirect","approved_by_user_id":"pii:indirect","adjacent_reason":"pii:indirect"}');
select platform.tag_columns('quality.agreement_methods', 'public', '{"approved_by_user_id":"internal","decision_record_id":"internal","created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('quality.ceiling_references', 'public', '{"created_by":"internal","updated_by":"internal","lock_version":"internal"}');
select platform.tag_columns('quality.agreement_runs', 'internal');
select platform.tag_columns('quality.agreement_snapshots', 'internal', '{"subject_practitioner_id":"pii:indirect"}');
select platform.tag_columns('quality.rating_observations', 'internal', '{"rater_practitioner_id":"pii:indirect","value_cat":"tenant:confidential","value_num":"tenant:confidential"}');
select platform.tag_columns('quality.item_verdicts', 'internal', '{"verdict":"tenant:confidential"}');
select platform.tag_columns('quality.pilot_rounds', 'internal', '{"decision_note":"tenant:confidential","decided_by_user_id":"pii:indirect"}');
select platform.tag_columns('quality.pilot_criterion_results', 'internal', '{"criterion_text":"tenant:confidential"}');
select platform.tag_columns('quality.reference_disagreement_actions', 'internal', '{"acted_by_user_id":"pii:indirect"}');
select platform.tag_columns('quality.authenticity_investigations', 'internal', '{"subject_practitioner_id":"pii:indirect","analyst_user_id":"pii:indirect","waiver_legal_approver_id":"pii:indirect"}');
select platform.tag_columns('quality.authenticity_signals', 'internal', '{"subject_practitioner_id":"pii:indirect","reported_by_user_id":"pii:indirect"}');
select platform.tag_columns('quality.lab_issues', 'internal', '{"title":"tenant:confidential","description":"tenant:confidential","resolution_note":"tenant:confidential","routed_practitioner_id":"pii:indirect","owner_practitioner_id":"pii:indirect","owner_user_id":"pii:indirect","raised_by_user_id":"pii:indirect"}');
select platform.tag_columns('quality.lab_issue_items', 'internal');
select platform.tag_columns('quality.lab_issue_messages', 'internal', '{"author_user_id":"pii:indirect"}');
select platform.tag_columns('quality.ablation_studies', 'tenant:confidential', '{"id":"internal","lab_org_id":"internal","status":"internal","requested_by_user_id":"pii:indirect","created_at":"internal","created_by":"internal","updated_at":"internal","updated_by":"internal","lock_version":"internal"}');
select platform.tag_columns('quality.ablation_results', 'tenant:confidential', '{"id":"internal","lab_org_id":"internal","ablation_study_id":"internal","recorded_at":"internal","recorded_by":"internal"}');
select platform.tag_columns('quality.model_error_findings', 'tenant:confidential', '{"id":"internal","lab_org_id":"internal","status":"internal","created_at":"internal","created_by":"internal","updated_at":"internal","updated_by":"internal","lock_version":"internal"}');

select platform.apply_schema_ownership('quality');
