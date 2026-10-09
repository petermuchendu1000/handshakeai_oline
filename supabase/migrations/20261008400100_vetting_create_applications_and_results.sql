-- module: vetting
-- class: expand
-- forward-fix: append-only rows are never edited by a migration; a faulty guard is replaced with `create or replace` in a later expand migration.
--
-- 12 Vetting & Qualification, part 2 of 3: application intents, applications and their checklist and timeline,
-- qualification attempts, brief grades, results and criteria, screening conversations (v1), decision drafts,
-- decisions, AI-assist summaries and case notes. Sources: 12 §2.2, §3.1–§3.7, §6.2, §10.1; 00 §8; 31 §8.4;
-- 35 R-001, R-007, R-078, R-112, R-132, R-165.
--
-- Commitments enforced in the schema: C8 (human decider and DR on every decision and result, VET-1), C4 (decline
-- carries the appeal route, VET-2), C1 (no unpaid required step over the threshold, VET-4), C10 (revisions only
-- from a challenge or appeal, VET-8), Rule Lock for attempts (VET-6), C15 (recording deletion date, VET-14).

-- ---------------------------------------------------------------------------------------------------------
-- vetting.application_intents (ephemeral, E-01 before the account exists)
-- [decided in build] `source` is stored (ConvertApplicationIntent passes the intent's source to StartApplication,
-- 12 §5.1) and audit columns are added; the upsert key is (email hash, target) among unconverted intents.
-- ---------------------------------------------------------------------------------------------------------
create table vetting.application_intents (
  id uuid not null default app.uuid_v7(),
  email_sha256 char(64) not null,
  target_type text not null,
  engagement_id uuid,
  panel_id uuid,
  display_name text not null,
  linkedin_url text,
  declares_no_linkedin boolean not null default false,
  registry_url text,
  agreement_version_id uuid not null,
  eligibility_ack boolean not null default false,
  source text not null,
  converted_application_id uuid,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_application_intents primary key (id),
  constraint ck_application_intents__email_sha256 check (email_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_application_intents__target_type check (target_type in ('engagement','panel')),
  constraint ck_application_intents__target check ((target_type = 'engagement' and engagement_id is not null)
    or (target_type = 'panel' and panel_id is not null)),
  constraint ck_application_intents__display_name check (char_length(display_name) between 1 and 120),
  constraint ck_application_intents__linkedin_url check (linkedin_url is null or linkedin_url ~ '^https://(www\.)?linkedin\.com/in/'),
  constraint ck_application_intents__linkedin_or_declaration check (linkedin_url is not null or declares_no_linkedin),
  constraint ck_application_intents__registry_url check (registry_url is null or registry_url ~ '^https://'),
  constraint ck_application_intents__eligibility_ack check (eligibility_ack),
  constraint ck_application_intents__source check (source in ('listing','panel_page','referral','lab_outreach','direct'))
);
create index ix_application_intents__email_sha256 on vetting.application_intents (email_sha256);
create index ix_application_intents__expires_at on vetting.application_intents (expires_at);
create unique index uq_application_intents__open_target on vetting.application_intents (email_sha256, target_type,
  coalesce(engagement_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(panel_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where converted_application_id is null;
comment on table vetting.application_intents is 'E-01 form values before the account exists (12 §2.2). class:ephemeral (hard-deleted after vetting.intent_ttl_days by app_retention); scope:system; retention:7 days or until converted';
create trigger application_intents__set_audit_columns before insert or update on vetting.application_intents
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.applications
-- ---------------------------------------------------------------------------------------------------------
create table vetting.applications (
  id uuid not null default app.uuid_v7(),
  ref text not null default app.new_ref('AP'),
  practitioner_id uuid not null,
  target_type text not null,
  engagement_id uuid,
  panel_id uuid not null,
  field_id uuid not null,
  status text not null default 'in_progress',
  blocked_reason text,
  checklist_version int not null default 1,
  completed_at timestamptz,
  sla_clock_id uuid,
  decision_due_on date,
  is_overdue boolean not null default false,
  assigned_to uuid,
  current_decision_id uuid,
  withdrawn_at timestamptz,
  source text not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_applications primary key (id),
  constraint uq_applications__ref unique (ref),
  constraint ck_applications__ref check (ref ~ '^AP-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_applications__target_type check (target_type in ('engagement','panel')),
  constraint ck_applications__engagement check (target_type <> 'engagement' or engagement_id is not null),
  constraint ck_applications__status check (status in ('in_progress','under_review','information_requested','decided','withdrawn')),
  constraint ck_applications__blocked_reason check (blocked_reason in ('jurisdiction','credential_unverifiable','ts_hold')),
  constraint ck_applications__checklist_version check (checklist_version >= 1),
  constraint ck_applications__completed check (status not in ('under_review','information_requested','decided') or completed_at is not null),
  constraint ck_applications__withdrawn check ((status = 'withdrawn') = (withdrawn_at is not null)),
  constraint ck_applications__source check (source in ('listing','panel_page','referral','lab_outreach','direct'))
);
create unique index uq_applications__active_target on vetting.applications (practitioner_id, panel_id,
  coalesce(engagement_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status not in ('withdrawn','decided');
create index ix_applications__status__field_id__decision_due_on on vetting.applications (status, field_id, decision_due_on);
create index ix_applications__practitioner_id on vetting.applications (practitioner_id);
comment on table vetting.applications is 'Practitioner x target application (12 §2.2, §3.1). class:mutable; scope:practitioner-private, staff applications:read (field-scoped); retention:applicant_evidence';
create trigger applications__set_audit_columns before insert or update on vetting.applications
  for each row execute function platform.set_audit_columns();

-- 12 §3.1 transitions (the domain table mirrored). Also allowed: information_requested -> decided, because a
-- reviewer may decide after the response window "through the normal decision path" (12 §4.6 step 2).
create function vetting.applications_status_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'VETTING.INVALID_STATE: applications are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'in_progress' then
      raise exception 'VETTING.INVALID_STATE: an application starts in_progress' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if new.practitioner_id <> old.practitioner_id or new.ref <> old.ref then
    raise exception 'VETTING.INVALID_STATE: practitioner and ref never change' using errcode = 'restrict_violation';
  end if;
  if new.status = old.status
     or (old.status, new.status) in (('in_progress','under_review'), ('in_progress','withdrawn'),
                                     ('under_review','information_requested'), ('under_review','decided'),
                                     ('under_review','withdrawn'), ('under_review','in_progress'),
                                     ('information_requested','under_review'), ('information_requested','withdrawn'),
                                     ('information_requested','decided')) then
    return new;
  end if;
  raise exception 'VETTING.INVALID_STATE: application % -> %', old.status, new.status using errcode = 'P0001';
end;
$$;
create trigger applications__status_transition_guard before insert or update or delete on vetting.applications
  for each row execute function vetting.applications_status_guard();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.application_steps: checklist snapshot (C1, VET-4)
-- ---------------------------------------------------------------------------------------------------------
create table vetting.application_steps (
  id uuid not null default app.uuid_v7(),
  application_id uuid not null,
  kind text not null,
  position int not null,
  group_key text not null,
  requirement text not null,
  status text not null,
  lock_reason text,
  is_paid boolean not null,
  pay_rate_minor bigint,
  pay_rate_currency char(3),
  pay_rate_unit text,
  estimate_min_seconds int not null,
  estimate_max_seconds int not null,
  subject_type text,
  subject_id uuid,
  reused_done_at timestamptz,
  reused_from_application_id uuid,
  done_at timestamptz,
  waiting_detail_key text,
  c1_threshold_seconds int not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_application_steps primary key (id),
  constraint fk_application_steps__application_id foreign key (application_id) references vetting.applications (id),
  constraint fk_application_steps__reused_from_application_id foreign key (reused_from_application_id) references vetting.applications (id),
  constraint ck_application_steps__kind check (kind in ('profile','credentials','availability','identity','work_authorisation','phone',
    'background_check','qualification','screening_conversation','decision')),
  constraint ck_application_steps__group_key check (group_key in ('profile','verification','qualification','decision')),
  constraint ck_application_steps__requirement check (requirement in ('required','optional','client_required')),
  constraint ck_application_steps__status check (status in ('locked','not_started','in_progress','waiting_on_us','needs_attention','done','not_required')),
  constraint ck_application_steps__lock_reason check (lock_reason is null or char_length(lock_reason) <= 200),
  constraint ck_application_steps__pay_rate check ((pay_rate_minor is null or pay_rate_minor > 0)
    and (pay_rate_currency is null or pay_rate_currency ~ '^[A-Z]{3}$')
    and (pay_rate_unit is null or pay_rate_unit in ('hour'))
    and ((pay_rate_minor is null) = (pay_rate_currency is null))),
  constraint ck_application_steps__estimate check (estimate_min_seconds > 0 and estimate_max_seconds >= estimate_min_seconds),
  constraint ck_application_steps__subject_type check (subject_type is null
    or subject_type in ('credential_requirement','qualification','qualification_attempt','background_check')),
  constraint ck_application_steps__done check (status <> 'done' or done_at is not null or reused_done_at is not null),
  constraint ck_application_steps__waiting_detail_key check (waiting_detail_key is null or waiting_detail_key ~ '^[a-z][a-z0-9_]{1,80}$'),
  constraint ck_application_steps__c1_threshold_seconds check (c1_threshold_seconds >= 0),
  -- C1 (D-01): an unpaid required step over the threshold cannot exist.
  constraint ck_application_steps__c1_paid check (requirement = 'optional' or is_paid or estimate_max_seconds <= c1_threshold_seconds)
);
create unique index uq_application_steps__application_id__kind__subject_id on vetting.application_steps (application_id, kind,
  coalesce(subject_id, '00000000-0000-0000-0000-000000000000'::uuid));
comment on table vetting.application_steps is 'Checklist snapshot rows (12 §2.2, §3.2). class:mutable; scope:as applications; retention:applicant_evidence';
create trigger application_steps__set_audit_columns before insert or update on vetting.application_steps
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.application_events: the E-05 timeline (append-only)
-- [decided in build] `message_id` is a uuid (22's message id; the MSG- ref is rendered from it) and
-- `facts_schema_version` is added beside `facts` (00 §7.3).
-- ---------------------------------------------------------------------------------------------------------
create table vetting.application_events (
  id uuid not null default app.uuid_v7(),
  application_id uuid not null,
  kind text not null,
  step_kind text,
  occurred_at timestamptz not null,
  message_id uuid,
  facts jsonb not null default '{}',
  facts_schema_version int not null default 1,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_application_events primary key (id),
  constraint fk_application_events__application_id foreign key (application_id) references vetting.applications (id),
  constraint ck_application_events__kind check (kind in ('applied','step_done','step_needs_attention','completed','information_requested',
    'information_provided','decision_issued','decision_revised','withdrawn','message_sent','decision_date_moved','retargeted',
    'checklist_reopened','panel_admitted','panel_waitlisted')),
  constraint ck_application_events__step_kind check (step_kind is null or step_kind in ('profile','credentials','availability','identity',
    'work_authorisation','phone','background_check','qualification','screening_conversation','decision')),
  constraint ck_application_events__facts check (jsonb_typeof(facts) = 'object')
);
create index ix_application_events__application_id__occurred_at on vetting.application_events (application_id, occurred_at);
comment on table vetting.application_events is 'E-05 application timeline (12 §2.2). class:append_only; scope:owner and staff; retention:applicant_evidence';
create trigger application_events__append_only before update or delete on vetting.application_events
  for each row execute function platform.forbid_mutation();
create trigger application_events__no_truncate before truncate on vetting.application_events
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.qualification_attempts (VET-6 Rule Lock: pinned version)
-- ---------------------------------------------------------------------------------------------------------
create table vetting.qualification_attempts (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  qualification_version_id uuid not null,
  qualification_id uuid not null,
  application_id uuid,
  attempt_no int not null,
  counts_toward_limit boolean not null default true,
  status text not null default 'in_progress',
  started_at timestamptz not null default now(),
  resume_by timestamptz not null,
  submitted_at timestamptz,
  authenticity_attested_at timestamptz,
  sla_clock_id uuid,
  result_due_on date,
  is_overdue boolean not null default false,
  graded_brief_count int not null default 0,
  excluded_brief_count int not null default 0,
  proposed_band_code text,
  grader_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_qualification_attempts primary key (id),
  constraint fk_qualification_attempts__qualification_version_id foreign key (qualification_version_id) references vetting.qualification_versions (id),
  constraint fk_qualification_attempts__qualification_id foreign key (qualification_id) references vetting.qualifications (id),
  constraint fk_qualification_attempts__application_id foreign key (application_id) references vetting.applications (id),
  constraint uq_qualification_attempts__attempt_no unique (practitioner_id, qualification_id, attempt_no),
  constraint ck_qualification_attempts__attempt_no check (attempt_no >= 1),
  constraint ck_qualification_attempts__status check (status in ('in_progress','submitted','graded','result_issued','expired','withdrawn')),
  constraint ck_qualification_attempts__resume_by check (resume_by > started_at),
  constraint ck_qualification_attempts__submitted check (status not in ('submitted','graded','result_issued')
    or (submitted_at is not null and authenticity_attested_at is not null)),
  constraint ck_qualification_attempts__not_counted check (status not in ('expired','withdrawn') or not counts_toward_limit),
  constraint ck_qualification_attempts__counts check (graded_brief_count >= 0 and excluded_brief_count >= 0),
  constraint ck_qualification_attempts__graded check (status not in ('graded','result_issued') or proposed_band_code is not null)
);
create index ix_qualification_attempts__practitioner_id__status on vetting.qualification_attempts (practitioner_id, status);
create index ix_qualification_attempts__status__resume_by on vetting.qualification_attempts (status, resume_by);
create index ix_qualification_attempts__application_id on vetting.qualification_attempts (application_id);
create unique index uq_qualification_attempts__open on vetting.qualification_attempts (practitioner_id, qualification_id)
  where status = 'in_progress';
comment on table vetting.qualification_attempts is 'Practitioner x qualification version (12 §2.2, §3.3). class:mutable; scope:owner, staff applications:read, assigned grader; retention:qualification_answer';
create trigger qualification_attempts__set_audit_columns before insert or update on vetting.qualification_attempts
  for each row execute function platform.set_audit_columns();

-- VET-6: the version is pinned at start (published at that moment) and never changes; identity columns are frozen.
create function vetting.qualification_attempts_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_version vetting.qualification_versions;
begin
  if tg_op = 'DELETE' then
    raise exception 'VETTING.INVALID_STATE: attempts are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    select * into v_version from vetting.qualification_versions v where v.id = new.qualification_version_id;
    if v_version.status is distinct from 'published' then
      raise exception 'VETTING.QUALIFICATION_NOT_PUBLISHED: an attempt pins a published version' using errcode = 'P0001';
    end if;
    if v_version.qualification_id <> new.qualification_id then
      raise exception 'VETTING.ATTEMPT_VERSION_PINNED: version belongs to another qualification' using errcode = 'P0001';
    end if;
    if new.status <> 'in_progress' then
      raise exception 'VETTING.INVALID_STATE: an attempt starts in_progress' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.qualification_version_id, new.qualification_id, new.practitioner_id, new.attempt_no, new.started_at, new.application_id)
     is distinct from (old.qualification_version_id, old.qualification_id, old.practitioner_id, old.attempt_no, old.started_at, old.application_id) then
    raise exception 'VETTING.ATTEMPT_VERSION_PINNED: the pinned version and identity of an attempt never change'
      using errcode = 'restrict_violation';
  end if;
  if new.status = old.status
     or (old.status, new.status) in (('in_progress','submitted'), ('in_progress','expired'), ('in_progress','withdrawn'),
                                     ('submitted','graded'), ('graded','result_issued')) then
    return new;
  end if;
  raise exception 'VETTING.INVALID_STATE: attempt % -> %', old.status, new.status using errcode = 'P0001';
end;
$$;
create trigger qualification_attempts__pinned_version before insert or update or delete on vetting.qualification_attempts
  for each row execute function vetting.qualification_attempts_guard();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.qualification_brief_grades (append-only; a regrade is a new row with supersedes_id)
-- ---------------------------------------------------------------------------------------------------------
create table vetting.qualification_brief_grades (
  id uuid not null default app.uuid_v7(),
  attempt_id uuid not null,
  brief_id uuid not null,
  submission_id uuid,
  review_id uuid,
  status text not null,
  criterion_bands jsonb,
  criterion_bands_schema_version int not null default 1,
  referee_id uuid,
  supersedes_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_qualification_brief_grades primary key (id),
  constraint fk_qualification_brief_grades__attempt_id foreign key (attempt_id) references vetting.qualification_attempts (id),
  constraint fk_qualification_brief_grades__supersedes_id foreign key (supersedes_id) references vetting.qualification_brief_grades (id),
  constraint ck_qualification_brief_grades__status check (status in ('graded','excluded')),
  constraint ck_qualification_brief_grades__criterion_bands check ((criterion_bands is null or jsonb_typeof(criterion_bands) = 'object')
    and (status = 'excluded' or criterion_bands is not null))
);
create index ix_qualification_brief_grades__attempt_id__brief_id on vetting.qualification_brief_grades (attempt_id, brief_id, recorded_at);
comment on table vetting.qualification_brief_grades is 'Per-brief criterion grades from 16 (12 §2.2). class:append_only; scope:owner, grader, staff; retention:qualification_answer';
create trigger qualification_brief_grades__append_only before update or delete on vetting.qualification_brief_grades
  for each row execute function platform.forbid_mutation();
create trigger qualification_brief_grades__no_truncate before truncate on vetting.qualification_brief_grades
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.qualification_results (append-only; C8, C10, VET-1, VET-7, VET-8)
-- ---------------------------------------------------------------------------------------------------------
create table vetting.qualification_results (
  id uuid not null default app.uuid_v7(),
  attempt_id uuid not null,
  practitioner_id uuid not null,
  qualification_version_id uuid not null,
  outcome text not null,
  band_code text not null,
  proposed_band_code text not null,
  threshold_band_code text not null,
  band_scheme_version int not null,
  band_override_reason_sha256 char(64),
  summary_sha256 char(64) not null,
  is_partially_graded boolean not null,
  decided_by_kind text not null,
  decided_by uuid not null,
  decided_by_role_label text not null,
  decision_record_id uuid not null,
  cause text not null,
  supersedes_result_id uuid,
  challenge_deadline_on date not null,
  retake_available_on date,
  valid_until date,
  issued_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_qualification_results primary key (id),
  constraint fk_qualification_results__attempt_id foreign key (attempt_id) references vetting.qualification_attempts (id),
  constraint fk_qualification_results__qualification_version_id foreign key (qualification_version_id) references vetting.qualification_versions (id),
  constraint fk_qualification_results__supersedes_result_id foreign key (supersedes_result_id) references vetting.qualification_results (id),
  constraint ck_qualification_results__outcome check (outcome in ('qualified','not_qualified')),
  constraint ck_qualification_results__band_scheme_version check (band_scheme_version >= 1),
  constraint ck_qualification_results__hashes check ((band_override_reason_sha256 is null or band_override_reason_sha256 ~ '^[0-9a-f]{64}$')
    and summary_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_qualification_results__no_system check (decided_by_kind in ('referee','staff')),
  constraint ck_qualification_results__role_label check (char_length(decided_by_role_label) between 1 and 200),
  constraint ck_qualification_results__override_reason check (band_code = proposed_band_code or band_override_reason_sha256 is not null),
  constraint ck_qualification_results__cause check (cause in ('initial','challenge_outcome','appeal_outcome')),
  constraint ck_qualification_results__revision_has_cause check (cause = 'initial' or supersedes_result_id is not null),
  constraint ck_qualification_results__initial_supersedes_nothing check (cause <> 'initial' or supersedes_result_id is null),
  constraint ck_qualification_results__retake check (retake_available_on is null or outcome = 'not_qualified')
);
-- VET-8: a result is superseded by exactly one revision.
create unique index uq_qualification_results__supersedes_result_id on vetting.qualification_results (supersedes_result_id)
  where supersedes_result_id is not null;
create index ix_qualification_results__attempt_id on vetting.qualification_results (attempt_id, issued_at);
create index ix_qualification_results__practitioner_id on vetting.qualification_results (practitioner_id);
comment on table vetting.qualification_results is 'Issued qualification results (12 §2.2). class:append_only; scope:owner, staff; retention:qualification_answer (qualified results are Record facts in 19)';
create trigger qualification_results__append_only before update or delete on vetting.qualification_results
  for each row execute function platform.forbid_mutation();
create trigger qualification_results__no_truncate before truncate on vetting.qualification_results
  for each statement execute function platform.forbid_mutation();

-- VET-6 and VET-8: a result is issued against the attempt's pinned version and practitioner; a revision supersedes a
-- result of the same attempt.
create function vetting.qualification_results_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_attempt vetting.qualification_attempts;
  v_prev vetting.qualification_results;
begin
  select * into v_attempt from vetting.qualification_attempts a where a.id = new.attempt_id;
  if v_attempt.qualification_version_id <> new.qualification_version_id or v_attempt.practitioner_id <> new.practitioner_id then
    raise exception 'VETTING.ATTEMPT_VERSION_PINNED: a result is issued against the attempt''s pinned version and practitioner'
      using errcode = 'P0001';
  end if;
  if new.supersedes_result_id is not null then
    select * into v_prev from vetting.qualification_results r where r.id = new.supersedes_result_id;
    if v_prev.attempt_id <> new.attempt_id then
      raise exception 'VETTING.SOURCE_DR_REQUIRED: a revision supersedes a result of the same attempt' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger qualification_results__revision_guard before insert on vetting.qualification_results
  for each row execute function vetting.qualification_results_guard();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.qualification_result_criteria (append-only)
-- ---------------------------------------------------------------------------------------------------------
create table vetting.qualification_result_criteria (
  id uuid not null default app.uuid_v7(),
  result_id uuid not null,
  criterion_key text not null,
  band_code text not null,
  reason_sha256 char(64) not null,
  evidence_submission_id uuid,
  evidence_anchor jsonb,
  evidence_anchor_schema_version int not null default 1,
  clause_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_qualification_result_criteria primary key (id),
  constraint fk_qualification_result_criteria__result_id foreign key (result_id) references vetting.qualification_results (id),
  constraint uq_qualification_result_criteria__result_id__criterion_key unique (result_id, criterion_key),
  constraint ck_qualification_result_criteria__criterion_key check (criterion_key ~ '^[a-z][a-z0-9_]{0,60}$'),
  constraint ck_qualification_result_criteria__reason_sha256 check (reason_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_qualification_result_criteria__evidence_anchor check (evidence_anchor is null or jsonb_typeof(evidence_anchor) = 'object')
);
comment on table vetting.qualification_result_criteria is 'Per-criterion bands and reasons of a result (12 §2.2, E-14). class:append_only; scope:owner, staff; retention:qualification_answer';
create trigger qualification_result_criteria__append_only before update or delete on vetting.qualification_result_criteria
  for each row execute function platform.forbid_mutation();
create trigger qualification_result_criteria__no_truncate before truncate on vetting.qualification_result_criteria
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.screening_conversations (v1, flag vetting.screening_conversations; C15)
-- ---------------------------------------------------------------------------------------------------------
create table vetting.screening_conversations (
  id uuid not null default app.uuid_v7(),
  attempt_id uuid not null,
  format text not null,
  status text not null,
  scheduled_at timestamptz,
  booking_ref text,
  room_ref text,
  interviewer_staff_id uuid,
  question_set_version int not null,
  current_question_no int not null default 0,
  accommodation_requested boolean not null default false,
  flagged_reason text,
  transcript_file_id uuid,
  recording_file_id uuid,
  recording_delete_on date,
  recording_deleted_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_screening_conversations primary key (id),
  constraint fk_screening_conversations__attempt_id foreign key (attempt_id) references vetting.qualification_attempts (id),
  constraint fk_screening_conversations__transcript_file_id foreign key (transcript_file_id) references platform.files (id),
  constraint fk_screening_conversations__recording_file_id foreign key (recording_file_id) references platform.files (id),
  constraint uq_screening_conversations__attempt_id unique (attempt_id),
  constraint ck_screening_conversations__format check (format in ('live_person','ai_assisted','written')),
  constraint ck_screening_conversations__status check (status in ('booked','ready','in_progress','interrupted','completed','cancelled','flagged')),
  constraint ck_screening_conversations__live_person check (status <> 'booked' or (format = 'live_person' and scheduled_at is not null)),
  constraint ck_screening_conversations__booking_ref check (booking_ref is null or char_length(booking_ref) <= 200),
  constraint ck_screening_conversations__room_ref check (room_ref is null or char_length(room_ref) <= 200),
  constraint ck_screening_conversations__question check (question_set_version >= 1 and current_question_no >= 0),
  constraint ck_screening_conversations__flagged_reason check (flagged_reason in ('inappropriate_question','interviewer_error','accessibility')),
  constraint ck_screening_conversations__flagged check (status <> 'flagged' or flagged_reason is not null),
  -- C15: every recording carries its deletion date.
  constraint ck_screening_conversations__recording_delete_on check (recording_file_id is null or recording_delete_on is not null)
);
create index ix_screening_conversations__recording_delete_on on vetting.screening_conversations (recording_delete_on)
  where recording_file_id is not null;
create unique index uq_screening_conversations__booking_ref on vetting.screening_conversations (booking_ref) where booking_ref is not null;
comment on table vetting.screening_conversations is 'Screening conversation (12 §2.2, §3.6, v1). class:mutable; scope:owner (no recording id), staff screening:read; never lab-visible (C15, L-09); retention:screening_recording';
create trigger screening_conversations__set_audit_columns before insert or update on vetting.screening_conversations
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.vetting_decision_drafts (A-03, rule proposals; AP4: rules only draft)
-- [decided in build] `remedy_id` is a column (12 §3.4 "Rule and remedy drafts carry rule_version or remedy_id").
-- ---------------------------------------------------------------------------------------------------------
create table vetting.vetting_decision_drafts (
  id uuid not null default app.uuid_v7(),
  application_id uuid not null,
  origin text not null,
  rule_version text,
  remedy_id uuid,
  outcome text not null,
  reason_code text,
  reasoning text,
  what_would_change text,
  band_code text,
  qualification_result_id uuid,
  requested_items jsonb,
  requested_items_schema_version int not null default 1,
  status text not null default 'drafting',
  requires_second_review boolean not null,
  prepared_by uuid,
  second_reviewer_id uuid,
  preview_snapshot_sha256 char(64),
  capacity_snapshot jsonb,
  issued_decision_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_vetting_decision_drafts primary key (id),
  constraint fk_vetting_decision_drafts__application_id foreign key (application_id) references vetting.applications (id),
  constraint fk_vetting_decision_drafts__qualification_result_id foreign key (qualification_result_id) references vetting.qualification_results (id),
  constraint ck_vetting_decision_drafts__origin check (origin in ('reviewer','capacity_rule','eligibility_rule','appeal_remedy','result_revision')),
  constraint ck_vetting_decision_drafts__rule_version check ((origin not in ('capacity_rule','eligibility_rule')) or rule_version is not null),
  constraint ck_vetting_decision_drafts__remedy check (origin <> 'appeal_remedy' or remedy_id is not null),
  constraint ck_vetting_decision_drafts__outcome check (outcome in ('admit','waitlist','decline','need_info')),
  constraint ck_vetting_decision_drafts__reasoning check (reasoning is null or char_length(reasoning) <= 5000),
  constraint ck_vetting_decision_drafts__what_would_change check (what_would_change is null or char_length(what_would_change) <= 1000),
  constraint ck_vetting_decision_drafts__requested_items check (requested_items is null or jsonb_typeof(requested_items) in ('object','array')),
  constraint ck_vetting_decision_drafts__status check (status in ('drafting','awaiting_second_review','issued','discarded','superseded')),
  constraint ck_vetting_decision_drafts__second_reviewer check (second_reviewer_id is null or second_reviewer_id <> prepared_by),
  constraint ck_vetting_decision_drafts__preview check (preview_snapshot_sha256 is null or preview_snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_vetting_decision_drafts__capacity check (capacity_snapshot is null or jsonb_typeof(capacity_snapshot) = 'object'),
  -- VET-12 (AP4): a reviewer draft names its human preparer; a rule or remedy draft gets one only when a human adopts it,
  -- and nothing is issued or sent for second review without a human preparer.
  constraint ck_vetting_decision_drafts__human_preparer check ((origin <> 'reviewer' and status = 'drafting')
    or status in ('discarded','superseded') or prepared_by is not null),
  constraint ck_vetting_decision_drafts__issued check ((status = 'issued') = (issued_decision_id is not null)),
  constraint ck_vetting_decision_drafts__what_would_change_required check (status not in ('awaiting_second_review','issued')
    or outcome not in ('decline','waitlist') or what_would_change is not null),
  constraint ck_vetting_decision_drafts__reason_required check (status not in ('awaiting_second_review','issued')
    or (reason_code is not null and reasoning is not null))
);
create unique index uq_vetting_decision_drafts__one_open on vetting.vetting_decision_drafts (application_id)
  where status in ('drafting','awaiting_second_review');
comment on table vetting.vetting_decision_drafts is 'Decision in preparation (12 §2.2, §3.4). class:mutable; scope:staff only; retention:applicant_evidence';
create trigger vetting_decision_drafts__set_audit_columns before insert or update on vetting.vetting_decision_drafts
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.vetting_decisions (append-only; C8, C4, VET-1, VET-2, VET-13)
-- [decided in build] `draft_id` is nullable: RequestMoreInformation (need_info) and ApplyAppealOutcome
-- (reinstate_application) write decisions without a draft (12 §5.1); every other decision needs one.
-- A waitlist also carries review_route = appeal (35 R-165, 12 §5 "APP/waitlist ... appeal").
-- ---------------------------------------------------------------------------------------------------------
create table vetting.vetting_decisions (
  id uuid not null default app.uuid_v7(),
  application_id uuid not null,
  practitioner_id uuid not null,
  field_id uuid not null,
  outcome text not null,
  reason_code text not null,
  reasoning_sha256 char(64) not null,
  what_would_change_sha256 char(64),
  band_code text,
  qualification_result_id uuid,
  capacity_snapshot jsonb,
  decided_by uuid not null,
  decided_by_role_label text not null,
  second_approver_id uuid,
  decision_record_id uuid not null,
  draft_id uuid,
  review_route text,
  review_deadline_on date,
  reapply_available_on date,
  cause text not null,
  remedy_id uuid,
  supersedes_decision_id uuid,
  issued_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_vetting_decisions primary key (id),
  constraint fk_vetting_decisions__application_id foreign key (application_id) references vetting.applications (id),
  constraint fk_vetting_decisions__qualification_result_id foreign key (qualification_result_id) references vetting.qualification_results (id),
  constraint fk_vetting_decisions__draft_id foreign key (draft_id) references vetting.vetting_decision_drafts (id),
  constraint fk_vetting_decisions__supersedes_decision_id foreign key (supersedes_decision_id) references vetting.vetting_decisions (id),
  constraint ck_vetting_decisions__outcome check (outcome in ('admit','waitlist','decline','need_info')),
  constraint ck_vetting_decisions__reason_code check (reason_code ~ '^APP/[a-z0-9_]+$'),
  constraint ck_vetting_decisions__hashes check (reasoning_sha256 ~ '^[0-9a-f]{64}$'
    and (what_would_change_sha256 is null or what_would_change_sha256 ~ '^[0-9a-f]{64}$')),
  constraint ck_vetting_decisions__band check (qualification_result_id is null or band_code is not null),
  constraint ck_vetting_decisions__capacity check ((capacity_snapshot is null or jsonb_typeof(capacity_snapshot) = 'object')
    and (outcome <> 'admit' or capacity_snapshot is not null)),
  constraint ck_vetting_decisions__role_label check (char_length(decided_by_role_label) between 1 and 200),
  constraint ck_vetting_decisions__second_approver check (second_approver_id is null or second_approver_id <> decided_by),
  constraint ck_vetting_decisions__review_route check (review_route in ('appeal','challenge','none')),
  constraint ck_vetting_decisions__decline_route check (outcome <> 'decline'
    or (review_route = 'appeal' and review_deadline_on is not null and what_would_change_sha256 is not null)),
  constraint ck_vetting_decisions__waitlist_change check (outcome <> 'waitlist'
    or (what_would_change_sha256 is not null and review_route = 'appeal')),
  constraint ck_vetting_decisions__cause check (cause in ('initial','appeal_outcome','result_revision')),
  constraint ck_vetting_decisions__supersedes check (cause = 'initial' or supersedes_decision_id is not null),
  constraint ck_vetting_decisions__remedy check (cause <> 'appeal_outcome' or remedy_id is not null),
  constraint ck_vetting_decisions__draft check (draft_id is not null or outcome = 'need_info' or cause = 'appeal_outcome')
);
create index ix_vetting_decisions__application_id__issued_at on vetting.vetting_decisions (application_id, issued_at);
create index ix_vetting_decisions__practitioner_id on vetting.vetting_decisions (practitioner_id);
comment on table vetting.vetting_decisions is 'Issued application decisions (12 §2.2). class:append_only; scope:owner through vetting.my_decisions_v (role label only, D-40), staff applications:read (field-scoped); retention:applicant_evidence';
create trigger vetting_decisions__append_only before update or delete on vetting.vetting_decisions
  for each row execute function platform.forbid_mutation();
create trigger vetting_decisions__no_truncate before truncate on vetting.vetting_decisions
  for each statement execute function platform.forbid_mutation();

-- A decision belongs to its application's practitioner and field.
create function vetting.vetting_decisions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_app vetting.applications;
begin
  select * into v_app from vetting.applications a where a.id = new.application_id;
  if v_app.practitioner_id <> new.practitioner_id or v_app.field_id <> new.field_id then
    raise exception 'VETTING.INVALID_STATE: decision practitioner and field must match the application' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger vetting_decisions__application_match before insert on vetting.vetting_decisions
  for each row execute function vetting.vetting_decisions_guard();

alter table vetting.applications
  add constraint fk_applications__current_decision_id foreign key (current_decision_id)
  references vetting.vetting_decisions (id) deferrable initially deferred;
alter table vetting.vetting_decision_drafts
  add constraint fk_vetting_decision_drafts__issued_decision_id foreign key (issued_decision_id)
  references vetting.vetting_decisions (id) deferrable initially deferred;

-- ---------------------------------------------------------------------------------------------------------
-- vetting.ai_assist_summaries (A-03; staff only; never decides, C8)
-- ---------------------------------------------------------------------------------------------------------
create table vetting.ai_assist_summaries (
  id uuid not null default app.uuid_v7(),
  application_id uuid not null,
  status text not null default 'queued',
  model text,
  prompt_version text,
  input_digest_sha256 char(64),
  claims jsonb,
  claims_schema_version int not null default 1,
  outcome_hint text,
  reviewer_opened_at timestamptz,
  generated_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_ai_assist_summaries primary key (id),
  constraint fk_ai_assist_summaries__application_id foreign key (application_id) references vetting.applications (id),
  constraint ck_ai_assist_summaries__status check (status in ('queued','generating','ready','failed','superseded')),
  constraint ck_ai_assist_summaries__model check (model is null or char_length(model) <= 100),
  constraint ck_ai_assist_summaries__prompt_version check (prompt_version is null or char_length(prompt_version) <= 100),
  constraint ck_ai_assist_summaries__input_digest check (input_digest_sha256 is null or input_digest_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_ai_assist_summaries__claims check (claims is null or jsonb_typeof(claims) = 'array'),
  constraint ck_ai_assist_summaries__outcome_hint check (outcome_hint in ('admit','waitlist','decline','need_info')),
  constraint ck_ai_assist_summaries__ready check (status <> 'ready' or (claims is not null and generated_at is not null and model is not null))
);
create index ix_ai_assist_summaries__application_id on vetting.ai_assist_summaries (application_id, status);
comment on table vetting.ai_assist_summaries is 'Labelled AI summaries for reviewers (12 §2.2, §3.7). class:mutable; scope:staff ai_assist:read (field-scoped); never practitioner- or lab-facing; retention:applicant_evidence';
create trigger ai_assist_summaries__set_audit_columns before insert or update on vetting.ai_assist_summaries
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- vetting.case_notes (A-03 internal notes)
-- ---------------------------------------------------------------------------------------------------------
create table vetting.case_notes (
  id uuid not null default app.uuid_v7(),
  application_id uuid not null,
  author_id uuid not null,
  body text not null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_case_notes primary key (id),
  constraint fk_case_notes__application_id foreign key (application_id) references vetting.applications (id),
  constraint ck_case_notes__body check (char_length(body) between 1 and 2000)
);
create index ix_case_notes__application_id on vetting.case_notes (application_id);
comment on table vetting.case_notes is 'A-03 internal notes (12 §2.2). class:mutable (edits keep history in platform.audit_log); scope:staff only; retention:applicant_evidence';
create trigger case_notes__set_audit_columns before insert or update on vetting.case_notes
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- RLS (12 §6.2). Staff field scope is checked inline against the application (or the qualification) because
-- every RLS helper lives in `app` (35 R-086); 12's `vetting.application_field_id` / `attempt_field_id` are
-- written as correlated subqueries instead.
-- ---------------------------------------------------------------------------------------------------------
alter table vetting.application_intents enable row level security;
alter table vetting.application_intents force row level security;
alter table vetting.applications enable row level security;
alter table vetting.applications force row level security;
alter table vetting.application_steps enable row level security;
alter table vetting.application_steps force row level security;
alter table vetting.application_events enable row level security;
alter table vetting.application_events force row level security;
alter table vetting.qualification_attempts enable row level security;
alter table vetting.qualification_attempts force row level security;
alter table vetting.qualification_brief_grades enable row level security;
alter table vetting.qualification_brief_grades force row level security;
alter table vetting.qualification_results enable row level security;
alter table vetting.qualification_results force row level security;
alter table vetting.qualification_result_criteria enable row level security;
alter table vetting.qualification_result_criteria force row level security;
alter table vetting.screening_conversations enable row level security;
alter table vetting.screening_conversations force row level security;
alter table vetting.vetting_decision_drafts enable row level security;
alter table vetting.vetting_decision_drafts force row level security;
alter table vetting.vetting_decisions enable row level security;
alter table vetting.vetting_decisions force row level security;
alter table vetting.ai_assist_summaries enable row level security;
alter table vetting.ai_assist_summaries force row level security;
alter table vetting.case_notes enable row level security;
alter table vetting.case_notes force row level security;

revoke all on vetting.application_intents, vetting.applications, vetting.application_steps, vetting.application_events,
  vetting.qualification_attempts, vetting.qualification_brief_grades, vetting.qualification_results,
  vetting.qualification_result_criteria, vetting.screening_conversations, vetting.vetting_decision_drafts,
  vetting.vetting_decisions, vetting.ai_assist_summaries, vetting.case_notes
  from public, anon, authenticated, app_system, app_retention;

-- application_intents: system only; the form posts to a Server Action (12 §6.2).
grant select on vetting.application_intents to app_system, writer_vetting;
grant insert, update on vetting.application_intents to writer_vetting;
grant select, delete on vetting.application_intents to app_retention;
create policy application_intents__select__system on vetting.application_intents for select to app_system using (true);
create policy application_intents__select__writer on vetting.application_intents for select to writer_vetting using (true);
create policy application_intents__insert__writer on vetting.application_intents for insert to writer_vetting with check (true);
create policy application_intents__update__writer on vetting.application_intents for update to writer_vetting using (true) with check (true);
create policy application_intents__select__retention on vetting.application_intents for select to app_retention using (true);
create policy application_intents__delete__retention on vetting.application_intents for delete to app_retention
  using (expires_at <= now() or converted_application_id is not null);

-- applications
grant select on vetting.applications to authenticated, app_system, writer_vetting;
grant insert, update on vetting.applications to writer_vetting;
create policy applications__select__owner on vetting.applications for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy applications__select__staff on vetting.applications for select to authenticated
  using ((select app.staff_can('applications:read', null, field_id)));
create policy applications__select__writer on vetting.applications for select to writer_vetting using (true);
create policy applications__insert__writer on vetting.applications for insert to writer_vetting with check (true);
create policy applications__update__writer on vetting.applications for update to writer_vetting using (true) with check (true);
create policy applications__select__system on vetting.applications for select to app_system using (true);

-- application_steps and application_events: as applications.
grant select on vetting.application_steps, vetting.application_events to authenticated, app_system, writer_vetting;
grant insert, update on vetting.application_steps to writer_vetting;
grant insert on vetting.application_events to writer_vetting;
create policy application_steps__select__owner on vetting.application_steps for select to authenticated
  using (exists (select 1 from vetting.applications a where a.id = application_id and a.practitioner_id = (select app.practitioner_id())));
create policy application_steps__select__staff on vetting.application_steps for select to authenticated
  using (exists (select 1 from vetting.applications a where a.id = application_id
                   and (select app.staff_can('applications:read', null, a.field_id))));
create policy application_steps__select__writer on vetting.application_steps for select to writer_vetting using (true);
create policy application_steps__insert__writer on vetting.application_steps for insert to writer_vetting with check (true);
create policy application_steps__update__writer on vetting.application_steps for update to writer_vetting using (true) with check (true);
create policy application_steps__select__system on vetting.application_steps for select to app_system using (true);
create policy application_events__select__owner on vetting.application_events for select to authenticated
  using (exists (select 1 from vetting.applications a where a.id = application_id and a.practitioner_id = (select app.practitioner_id())));
create policy application_events__select__staff on vetting.application_events for select to authenticated
  using (exists (select 1 from vetting.applications a where a.id = application_id
                   and (select app.staff_can('applications:read', null, a.field_id))));
create policy application_events__select__writer on vetting.application_events for select to writer_vetting using (true);
create policy application_events__insert__writer on vetting.application_events for insert to writer_vetting with check (true);
create policy application_events__select__system on vetting.application_events for select to app_system using (true);

-- qualification_attempts: owner; staff field-scoped through the qualification; the assigned grader.
grant select on vetting.qualification_attempts to authenticated, app_system, writer_vetting;
grant insert, update on vetting.qualification_attempts to writer_vetting;
create policy qualification_attempts__select__owner on vetting.qualification_attempts for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy qualification_attempts__select__staff on vetting.qualification_attempts for select to authenticated
  using (exists (select 1 from vetting.qualifications q where q.id = qualification_id
                   and (select app.staff_can('applications:read', null, q.field_id))));
create policy qualification_attempts__select__grader on vetting.qualification_attempts for select to authenticated
  using (grader_id = (select app.practitioner_id()));
create policy qualification_attempts__select__writer on vetting.qualification_attempts for select to writer_vetting using (true);
create policy qualification_attempts__insert__writer on vetting.qualification_attempts for insert to writer_vetting with check (true);
create policy qualification_attempts__update__writer on vetting.qualification_attempts for update to writer_vetting using (true) with check (true);
create policy qualification_attempts__select__system on vetting.qualification_attempts for select to app_system using (true);

-- qualification_brief_grades: owner, grader and staff through the attempt.
grant select on vetting.qualification_brief_grades to authenticated, app_system, writer_vetting;
grant insert on vetting.qualification_brief_grades to writer_vetting;
create policy qualification_brief_grades__select__owner on vetting.qualification_brief_grades for select to authenticated
  using (exists (select 1 from vetting.qualification_attempts a where a.id = attempt_id and a.practitioner_id = (select app.practitioner_id())));
create policy qualification_brief_grades__select__grader on vetting.qualification_brief_grades for select to authenticated
  using (exists (select 1 from vetting.qualification_attempts a where a.id = attempt_id and a.grader_id = (select app.practitioner_id())));
create policy qualification_brief_grades__select__staff on vetting.qualification_brief_grades for select to authenticated
  using (exists (select 1 from vetting.qualification_attempts a join vetting.qualifications q on q.id = a.qualification_id
                  where a.id = attempt_id and (select app.staff_can('applications:read', null, q.field_id))));
create policy qualification_brief_grades__select__writer on vetting.qualification_brief_grades for select to writer_vetting using (true);
create policy qualification_brief_grades__insert__writer on vetting.qualification_brief_grades for insert to writer_vetting with check (true);
create policy qualification_brief_grades__select__system on vetting.qualification_brief_grades for select to app_system using (true);

-- qualification_results and criteria.
grant select on vetting.qualification_results, vetting.qualification_result_criteria to authenticated, app_system, writer_vetting;
grant insert on vetting.qualification_results, vetting.qualification_result_criteria to writer_vetting;
create policy qualification_results__select__owner on vetting.qualification_results for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy qualification_results__select__staff on vetting.qualification_results for select to authenticated
  using (exists (select 1 from vetting.qualification_attempts a join vetting.qualifications q on q.id = a.qualification_id
                  where a.id = attempt_id and (select app.staff_can('applications:read', null, q.field_id))));
create policy qualification_results__select__writer on vetting.qualification_results for select to writer_vetting using (true);
create policy qualification_results__insert__writer on vetting.qualification_results for insert to writer_vetting with check (true);
create policy qualification_results__select__system on vetting.qualification_results for select to app_system using (true);
create policy qualification_result_criteria__select__owner on vetting.qualification_result_criteria for select to authenticated
  using (exists (select 1 from vetting.qualification_results r where r.id = result_id and r.practitioner_id = (select app.practitioner_id())));
create policy qualification_result_criteria__select__staff on vetting.qualification_result_criteria for select to authenticated
  using (exists (select 1 from vetting.qualification_results r
                   join vetting.qualification_attempts a on a.id = r.attempt_id
                   join vetting.qualifications q on q.id = a.qualification_id
                  where r.id = result_id and (select app.staff_can('applications:read', null, q.field_id))));
create policy qualification_result_criteria__select__writer on vetting.qualification_result_criteria for select to writer_vetting using (true);
create policy qualification_result_criteria__insert__writer on vetting.qualification_result_criteria for insert to writer_vetting with check (true);
create policy qualification_result_criteria__select__system on vetting.qualification_result_criteria for select to app_system using (true);

-- screening_conversations: `recording_file_id` is not granted to `authenticated` (a recording is revealed only
-- through RevealScreeningRecording and platform.StreamDecryptedFile, 35 R-078). [decided in build] the transcript
-- id stays readable by the owner and screening:read staff: the transcript belongs to the practitioner's own export
-- (35 R-125), and a single column grant cannot differ between owner and staff policies.
grant select (id, attempt_id, format, status, scheduled_at, booking_ref, room_ref, interviewer_staff_id, question_set_version,
              current_question_no, accommodation_requested, flagged_reason, transcript_file_id, recording_delete_on,
              recording_deleted_at, created_at, created_by, updated_at, updated_by, lock_version)
  on vetting.screening_conversations to authenticated;
grant select on vetting.screening_conversations to app_system, writer_vetting;
grant insert, update on vetting.screening_conversations to writer_vetting;
grant select (id, recording_file_id, recording_delete_on, recording_deleted_at), update (recording_file_id, recording_deleted_at)
  on vetting.screening_conversations to app_retention;
create policy screening_conversations__select__owner on vetting.screening_conversations for select to authenticated
  using (exists (select 1 from vetting.qualification_attempts a where a.id = attempt_id and a.practitioner_id = (select app.practitioner_id())));
create policy screening_conversations__select__staff on vetting.screening_conversations for select to authenticated
  using ((select app.staff_can('screening:read')));
create policy screening_conversations__select__writer on vetting.screening_conversations for select to writer_vetting using (true);
create policy screening_conversations__insert__writer on vetting.screening_conversations for insert to writer_vetting with check (true);
create policy screening_conversations__update__writer on vetting.screening_conversations for update to writer_vetting using (true) with check (true);
create policy screening_conversations__select__system on vetting.screening_conversations for select to app_system using (true);
-- vetting.delete_screening_recordings: the recording reference is cleared only on or after its deletion date (C15).
create policy screening_conversations__select__retention on vetting.screening_conversations for select to app_retention
  using (recording_delete_on <= current_date);
create policy screening_conversations__update__retention on vetting.screening_conversations for update to app_retention
  using (recording_delete_on <= current_date) with check (recording_file_id is null and recording_deleted_at is not null);

-- vetting_decision_drafts: staff only.
grant select on vetting.vetting_decision_drafts to authenticated, app_system, writer_vetting;
grant insert, update on vetting.vetting_decision_drafts to writer_vetting;
create policy vetting_decision_drafts__select__staff on vetting.vetting_decision_drafts for select to authenticated
  using (exists (select 1 from vetting.applications a where a.id = application_id
                   and (select app.staff_can('applications:read', null, a.field_id))));
create policy vetting_decision_drafts__select__writer on vetting.vetting_decision_drafts for select to writer_vetting using (true);
create policy vetting_decision_drafts__insert__writer on vetting.vetting_decision_drafts for insert to writer_vetting with check (true);
create policy vetting_decision_drafts__update__writer on vetting.vetting_decision_drafts for update to writer_vetting using (true) with check (true);
create policy vetting_decision_drafts__select__system on vetting.vetting_decision_drafts for select to app_system using (true);

-- vetting_decisions: the owner reads through vetting.my_decisions_v, which is security invoker (35 R-007), so the base
-- table carries the owner predicate; [decided in build] the view, not a column grant, narrows the columns (D-40).
grant select on vetting.vetting_decisions to authenticated, app_system, writer_vetting;
grant insert on vetting.vetting_decisions to writer_vetting;
create policy vetting_decisions__select__owner on vetting.vetting_decisions for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy vetting_decisions__select__staff on vetting.vetting_decisions for select to authenticated
  using ((select app.staff_can('applications:read', null, field_id)));
create policy vetting_decisions__select__writer on vetting.vetting_decisions for select to writer_vetting using (true);
create policy vetting_decisions__insert__writer on vetting.vetting_decisions for insert to writer_vetting with check (true);
create policy vetting_decisions__select__system on vetting.vetting_decisions for select to app_system using (true);

-- ai_assist_summaries: staff ai_assist:read (field-scoped); `outcome_hint` is not granted to authenticated.
grant select (id, application_id, status, model, prompt_version, input_digest_sha256, claims, claims_schema_version,
              reviewer_opened_at, generated_at, created_at, created_by, updated_at, updated_by, lock_version)
  on vetting.ai_assist_summaries to authenticated;
grant select on vetting.ai_assist_summaries to app_system, writer_vetting;
grant insert, update on vetting.ai_assist_summaries to writer_vetting;
grant select, delete on vetting.ai_assist_summaries to app_retention;
create policy ai_assist_summaries__select__staff on vetting.ai_assist_summaries for select to authenticated
  using (exists (select 1 from vetting.applications a where a.id = application_id
                   and (select app.staff_can('ai_assist:read', null, a.field_id))));
create policy ai_assist_summaries__select__writer on vetting.ai_assist_summaries for select to writer_vetting using (true);
create policy ai_assist_summaries__insert__writer on vetting.ai_assist_summaries for insert to writer_vetting with check (true);
create policy ai_assist_summaries__update__writer on vetting.ai_assist_summaries for update to writer_vetting using (true) with check (true);
create policy ai_assist_summaries__select__system on vetting.ai_assist_summaries for select to app_system using (true);
create policy ai_assist_summaries__select__retention on vetting.ai_assist_summaries for select to app_retention using (true);
create policy ai_assist_summaries__delete__retention on vetting.ai_assist_summaries for delete to app_retention using (true);

-- case_notes: staff applications:read (field-scoped), soft-deleted notes hidden.
grant select on vetting.case_notes to authenticated, app_system, writer_vetting;
grant insert, update on vetting.case_notes to writer_vetting;
grant select, delete on vetting.case_notes to app_retention;
create policy case_notes__select__staff on vetting.case_notes for select to authenticated
  using (deleted_at is null and exists (select 1 from vetting.applications a where a.id = application_id
                                          and (select app.staff_can('applications:read', null, a.field_id))));
create policy case_notes__select__writer on vetting.case_notes for select to writer_vetting using (true);
create policy case_notes__insert__writer on vetting.case_notes for insert to writer_vetting with check (true);
create policy case_notes__update__writer on vetting.case_notes for update to writer_vetting using (true) with check (true);
create policy case_notes__select__system on vetting.case_notes for select to app_system using (true);
create policy case_notes__select__retention on vetting.case_notes for select to app_retention using (true);
create policy case_notes__delete__retention on vetting.case_notes for delete to app_retention using (true);

-- ---------------------------------------------------------------------------------------------------------
-- PII classification (00 §14) and ownership
-- ---------------------------------------------------------------------------------------------------------
select platform.tag_columns('vetting.application_intents', 'internal',
  '{"email_sha256":"pii:indirect","display_name":"pii:direct","linkedin_url":"pii:indirect","registry_url":"pii:indirect"}');
select platform.tag_columns('vetting.applications', 'internal', '{"practitioner_id":"pii:indirect","ref":"pii:indirect"}');
select platform.tag_columns('vetting.application_steps', 'internal');
select platform.tag_columns('vetting.application_events', 'internal', '{"facts":"pii:indirect"}');
select platform.tag_columns('vetting.qualification_attempts', 'internal', '{"practitioner_id":"pii:indirect","grader_id":"pii:indirect"}');
select platform.tag_columns('vetting.qualification_brief_grades', 'internal', '{"referee_id":"pii:indirect"}');
select platform.tag_columns('vetting.qualification_results', 'internal', '{"practitioner_id":"pii:indirect","decided_by":"pii:indirect"}');
select platform.tag_columns('vetting.qualification_result_criteria', 'internal');
select platform.tag_columns('vetting.screening_conversations', 'internal',
  '{"transcript_file_id":"pii:sensitive","recording_file_id":"pii:sensitive","booking_ref":"pii:indirect","room_ref":"pii:indirect","interviewer_staff_id":"pii:indirect"}');
select platform.tag_columns('vetting.vetting_decision_drafts', 'internal',
  '{"reasoning":"pii:indirect","what_would_change":"pii:indirect","requested_items":"pii:indirect","prepared_by":"pii:indirect","second_reviewer_id":"pii:indirect"}');
select platform.tag_columns('vetting.vetting_decisions', 'internal',
  '{"practitioner_id":"pii:indirect","decided_by":"pii:indirect","second_approver_id":"pii:indirect"}');
select platform.tag_columns('vetting.ai_assist_summaries', 'internal', '{"claims":"pii:indirect"}');
select platform.tag_columns('vetting.case_notes', 'internal', '{"body":"pii:indirect","author_id":"pii:indirect"}');

select platform.apply_schema_ownership('vetting');

revoke all on function vetting.applications_status_guard(), vetting.qualification_attempts_guard(),
  vetting.qualification_results_guard(), vetting.vetting_decisions_guard() from public;
