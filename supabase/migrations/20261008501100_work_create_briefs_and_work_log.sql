-- module: work
-- class: expand
-- forward-fix: ledgers (submissions, work_log_events, work_process_events, skips) are never edited by a migration; a faulty guard is replaced by a later expand migration with a new trigger function version.
--
-- Module 15, part 2 of 4: briefs, drafts, submissions and their erasable payloads, the Work log (sessions,
-- events, notes), process evidence, time corrections, skips, problem reports, training progress and the two
-- projections. Final shape per 15 §2.2, §3.3, §3.6–§3.9, §4.5, §6.2 with `35` R-010, R-038, R-039, R-040,
-- R-043, R-047, R-051, R-070, R-096, R-110, R-126.
--
-- SQL-level guarantees (15 §1.3, §10.1):
--   C3 / I2   briefs__pin_immutable: Standard, brief-type and configuration versions, estimate and rate
--             snapshot are set once at reservation (re-taken only when a returned brief is drawn again, §3.3).
--   C5 / I10  briefs__transition_guard: §3.3 only; `accepted` is terminal and reachable only from
--             submitted, in_review or rework_requested.
--   C5 / I8   work_sessions__time_never_decreases: no counted, added, credited, held or paused second is
--             ever removed and a closed session never reopens; work_log_events has no negative event
--             (seconds > 0, closed type list); a downward time correction is only the practitioner's own,
--             auto-accepted; nothing deletes a session or an event.
--   C9 / I12  work_log_events and work_process_events carry no content column; event types, causes and
--             process-event types are closed check lists (the published policy, GetWorkLogPolicy).
--   C1 / I9   briefs__closes_session (deferred): an open brief session exists only while the brief is
--             in_progress, so every terminal path closes the session in the same transaction.
--   I4        submissions are append-only, follow their brief's pins and revision order, and their
--             payload's answers hash to the row's answers_sha256 (RFC 8785, standing.jcs); every new
--             submission has its payload at commit; the current submission is the latest revision.
--   I5        one counting interval per practitioner (partial unique index) and only the lease-holding tab
--             starts counting (work_log_events__sequence).
--   I1        an item is issued to a practitioner at most once (uq_briefs__item_practitioner).
--   I16       a draft answer changes only with its revision counter (+1), never silently.

-- ---------------------------------------------------------------------------------------------------------
-- work.briefs
-- ---------------------------------------------------------------------------------------------------------
create table work.briefs (
  id uuid not null default app.uuid_v7(),
  ref text not null,
  lab_org_id uuid,
  item_id uuid not null,
  practitioner_id uuid not null,
  purpose text not null,
  role text not null default 'author',
  slot_no smallint not null default 1,
  engagement_id uuid,
  placement_id uuid,
  qualification_attempt_id uuid,
  calibration_round_id uuid,
  brief_type_version_id uuid not null,
  brief_config_version_id uuid not null,
  standard_version_id uuid not null,
  estimate_min_seconds int not null,
  estimate_max_seconds int not null,
  rate_minor bigint not null,
  rate_unit text not null,
  currency char(3) not null,
  cap_seconds int,
  protected_category text,
  status text not null default 'reserved',
  reserved_at timestamptz not null,
  reserved_until timestamptz not null,
  reservation_frozen_at timestamptz,
  last_activity_at timestamptz not null,
  first_opened_at timestamptz,
  first_submitted_at timestamptz,
  current_submission_id uuid,
  rework_round smallint not null default 0,
  challenge_state text not null default 'none',
  accepted_at timestamptz,
  returned_at timestamptz,
  return_cause text,
  voided_at timestamptz,
  void_cause text,
  is_late_offline boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_briefs primary key (id),
  constraint uq_briefs__ref unique (ref),
  constraint uq_briefs__tenant_id unique (lab_org_id, id),
  constraint uq_briefs__item_practitioner unique (item_id, practitioner_id),
  constraint fk_briefs__item_id foreign key (item_id) references work.items (id),
  constraint fk_briefs__tenant_item_id foreign key (lab_org_id, item_id) references work.items (lab_org_id, id),
  constraint fk_briefs__brief_type_version_id foreign key (brief_type_version_id) references work.brief_type_versions (id),
  constraint fk_briefs__brief_config_version_id foreign key (brief_config_version_id) references work.brief_config_versions (id),
  constraint ck_briefs__ref check (ref ~ '^BR-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_briefs__tenant_or_platform_set check (lab_org_id is not null or purpose in ('qualification','calibration')),
  constraint ck_briefs__purpose check (purpose in ('production','qualification','calibration','ceiling','realism','gold_check')),
  constraint ck_briefs__role check (role in ('author','ceiling_rater')),
  constraint ck_briefs__slot_no check (slot_no >= 1),
  constraint ck_briefs__placement check (purpose <> 'production' or placement_id is not null),
  constraint ck_briefs__qual check (purpose <> 'qualification' or qualification_attempt_id is not null),
  constraint ck_briefs__calib check (purpose <> 'calibration' or calibration_round_id is not null),
  constraint ck_briefs__estimate check (estimate_min_seconds > 0 and estimate_max_seconds >= estimate_min_seconds),
  constraint ck_briefs__rate check (rate_minor >= 0),
  constraint ck_briefs__rate_unit check (rate_unit in ('hour','brief','item','review','module')),
  constraint ck_briefs__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_briefs__cap_seconds check (cap_seconds is null or cap_seconds > 0),
  constraint ck_briefs__status check (status in ('reserved','in_progress','submitted','in_review','rework_requested','accepted',
                                                 'not_accepted','skipped','set_aside','returned','voided')),
  constraint ck_briefs__reservation check (reserved_until >= reserved_at),
  constraint ck_briefs__rework_round check (rework_round >= 0),
  constraint ck_briefs__challenge_state check (challenge_state in ('none','open','decided')),
  constraint ck_briefs__return_cause check (return_cause in ('reservation_expired','restriction','placement_ended','stepped_away',
                                                             'problem_resolved','project_ended')),
  constraint ck_briefs__void_cause check (void_cause in ('item_withdrawn','broken_content','duplicate','personal_data','ops_decision')),
  constraint ck_briefs__returned check (status <> 'returned' or (returned_at is not null and return_cause is not null)),
  constraint ck_briefs__voided check ((status = 'voided') = (voided_at is not null and void_cause is not null)),
  constraint ck_briefs__accepted check (status <> 'accepted' or accepted_at is not null),
  constraint ck_briefs__submitted check (status not in ('submitted','in_review','rework_requested','accepted','not_accepted')
                                         or (current_submission_id is not null and first_submitted_at is not null))
);
create index ix_briefs__practitioner_status on work.briefs (practitioner_id, status);
create index ix_briefs__expiry on work.briefs (reserved_until) where status in ('reserved','in_progress') and reservation_frozen_at is null;
create index ix_briefs__engagement_status on work.briefs (engagement_id, status);
comment on table work.briefs is 'One item issued to one practitioner, with immutable pins (15 §2.2). class:mutable (pinned columns immutable); scope:owner + staff (labs only through work.lab_submission_v); retention:provenance_metadata';
create trigger briefs__set_audit_columns before insert or update on work.briefs
  for each row execute function platform.set_audit_columns();

-- The purpose is one of the brief type's allowed purposes (35 R-010).
create function work.briefs_purpose_allowed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from work.brief_type_versions v join work.brief_types t on t.id = v.brief_type_id
                  where v.id = new.brief_type_version_id and new.purpose = any (t.allowed_purposes)) then
    raise exception 'WORK.PURPOSE_NOT_ALLOWED: % is not an allowed purpose of this brief type', new.purpose using errcode = 'P0001';
  end if;
  if not exists (select 1 from work.brief_config_versions c
                  where c.id = new.brief_config_version_id and c.brief_type_version_id = new.brief_type_version_id
                    and c.status = 'published') then
    raise exception 'WORK.CONFIG_NOT_PUBLISHED: a brief pins a published configuration of its type version' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger briefs__purpose_allowed before insert on work.briefs
  for each row execute function work.briefs_purpose_allowed();

-- C3 / X2 / I2: pins and snapshots are set once; a returned brief drawn again is new work and re-pins (§3.3).
create function work.briefs_pin_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.ref, new.lab_org_id, new.item_id, new.practitioner_id, new.purpose, new.role, new.slot_no, new.engagement_id,
      new.qualification_attempt_id, new.calibration_round_id, new.reserved_at)
     is distinct from
     (old.ref, old.lab_org_id, old.item_id, old.practitioner_id, old.purpose, old.role, old.slot_no, old.engagement_id,
      old.qualification_attempt_id, old.calibration_round_id, old.reserved_at)
     and not (old.status = 'returned' and new.status = 'reserved'
              and (new.ref, new.lab_org_id, new.item_id, new.practitioner_id, new.purpose, new.role, new.slot_no, new.engagement_id,
                   new.qualification_attempt_id, new.calibration_round_id)
                  is not distinct from
                  (old.ref, old.lab_org_id, old.item_id, old.practitioner_id, old.purpose, old.role, old.slot_no, old.engagement_id,
                   old.qualification_attempt_id, old.calibration_round_id)) then
    raise exception 'WORK.PIN_IMMUTABLE: brief identity never changes' using errcode = 'restrict_violation';
  end if;
  if (new.standard_version_id, new.brief_type_version_id, new.brief_config_version_id, new.estimate_min_seconds,
      new.estimate_max_seconds, new.rate_minor, new.rate_unit, new.currency, new.cap_seconds, new.protected_category,
      new.placement_id)
     is distinct from
     (old.standard_version_id, old.brief_type_version_id, old.brief_config_version_id, old.estimate_min_seconds,
      old.estimate_max_seconds, old.rate_minor, old.rate_unit, old.currency, old.cap_seconds, old.protected_category,
      old.placement_id)
     and not (old.status = 'returned' and new.status = 'reserved') then
    raise exception 'WORK.PIN_IMMUTABLE: Standard, brief type, configuration, estimate and rate snapshot are pinned at reservation'
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger briefs__pin_immutable before update on work.briefs
  for each row execute function work.briefs_pin_immutable();

-- §3.3 transition table (W §0.11). Work never judges quality: in_review, rework_requested, accepted and
-- not_accepted follow 16's events; `accepted` is terminal (C5).
create function work.briefs_transition_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status <> old.status and (old.status, new.status) not in
     (('reserved','in_progress'), ('reserved','returned'), ('reserved','voided'),
      ('in_progress','submitted'), ('in_progress','skipped'), ('in_progress','set_aside'), ('in_progress','returned'),
      ('in_progress','voided'),
      ('set_aside','voided'), ('set_aside','returned'), ('set_aside','in_progress'),
      ('returned','reserved'), ('returned','submitted'),
      ('submitted','in_review'), ('submitted','accepted'), ('submitted','not_accepted'), ('submitted','voided'),
      ('in_review','accepted'), ('in_review','rework_requested'), ('in_review','not_accepted'), ('in_review','voided'),
      ('rework_requested','in_progress'), ('rework_requested','accepted')) then
    raise exception 'WORK.INVALID_TRANSITION: brief % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status = 'returned' and new.status = 'submitted' and not new.is_late_offline then
    raise exception 'WORK.OFFLINE_SUBMISSION_IMPLAUSIBLE: a returned brief is submitted only as a flagged late offline submission'
      using errcode = 'P0001';
  end if;
  if new.rework_round < old.rework_round then
    raise exception 'WORK.INVALID_TRANSITION: the rework round never goes back' using errcode = 'P0001';
  end if;
  if new.current_submission_id is distinct from old.current_submission_id
     and new.current_submission_id is distinct from
         (select s.id from work.submissions s where s.brief_id = new.id order by s.revision_no desc limit 1) then
    raise exception 'WORK.SUBMISSION_NOT_CURRENT: the current submission is the latest revision' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger briefs__transition_guard before update on work.briefs
  for each row execute function work.briefs_transition_guard();

-- ---------------------------------------------------------------------------------------------------------
-- work.brief_drafts and work.brief_draft_answers (ephemeral)
-- ---------------------------------------------------------------------------------------------------------
create table work.brief_drafts (
  id uuid not null default app.uuid_v7(),
  brief_id uuid not null,
  lab_org_id uuid,
  practitioner_id uuid not null,
  draft_rev bigint not null default 0,
  lease_tab_id uuid,
  lease_claimed_at timestamptz,
  lease_seen_at timestamptz,
  ui_state jsonb not null default '{}',
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_brief_drafts primary key (id),
  constraint uq_brief_drafts__brief unique (brief_id),
  constraint fk_brief_drafts__brief_id foreign key (brief_id) references work.briefs (id),
  constraint fk_brief_drafts__tenant_brief_id foreign key (lab_org_id, brief_id) references work.briefs (lab_org_id, id),
  constraint ck_brief_drafts__draft_rev check (draft_rev >= 0),
  constraint ck_brief_drafts__lease check (lease_tab_id is null or lease_claimed_at is not null),
  -- {active_question_key, standards_panel_open} only; scroll position stays on the device (15 §2.2).
  constraint ck_brief_drafts__ui_state check (jsonb_typeof(ui_state) = 'object'
    and (ui_state - array['active_question_key','standards_panel_open']) = '{}'::jsonb)
);
create index ix_brief_drafts__expires on work.brief_drafts (expires_at) where expires_at is not null;
comment on table work.brief_drafts is 'Per-brief draft header: revision counter and single-writer tab lease (15 §2.2, §4.2). class:ephemeral; scope:owner; retention:ephemeral';
create trigger brief_drafts__set_audit_columns before insert or update on work.brief_drafts
  for each row execute function platform.set_audit_columns();

create table work.brief_draft_answers (
  id uuid not null default app.uuid_v7(),
  brief_draft_id uuid not null,
  brief_id uuid not null,
  question_key text not null,
  value jsonb not null,
  value_schema_version int not null,
  rev int not null default 0,
  last_client_op_id uuid,
  last_writer_tab_id uuid,
  client_saved_at timestamptz,
  saved_at timestamptz not null default now(),
  constraint pk_brief_draft_answers primary key (id),
  constraint fk_brief_draft_answers__brief_draft_id foreign key (brief_draft_id) references work.brief_drafts (id) on delete cascade,
  constraint fk_brief_draft_answers__brief_id foreign key (brief_id) references work.briefs (id),
  constraint uq_brief_draft_answers__question unique (brief_id, question_key),
  constraint ck_brief_draft_answers__question_key check (question_key ~ '^[a-z0-9_.-]{1,64}$'),
  constraint ck_bda__size check (pg_column_size(value) <= 262144),
  constraint ck_brief_draft_answers__value_schema_version check (value_schema_version >= 1),
  constraint ck_brief_draft_answers__rev check (rev >= 0)
);
comment on table work.brief_draft_answers is 'One autosaved answer per (brief, question) (15 §2.2, §4.2). class:ephemeral; scope:owner; retention:ephemeral';

-- I16: an answer changes only with rev + 1 (optimistic concurrency per answer), never silently.
create function work.brief_draft_answers_rev_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.brief_draft_id, new.brief_id, new.question_key) is distinct from (old.brief_draft_id, old.brief_id, old.question_key) then
    raise exception 'WORK.DRAFT_CONFLICT: an answer row never moves' using errcode = 'restrict_violation';
  end if;
  if new.value is distinct from old.value and new.rev <> old.rev + 1 then
    raise exception 'WORK.DRAFT_CONFLICT: an answer changes only with its revision counter' using errcode = 'P0001';
  end if;
  if new.rev < old.rev then
    raise exception 'WORK.DRAFT_CONFLICT: the answer revision never goes back' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger brief_draft_answers__rev_guard before update on work.brief_draft_answers
  for each row execute function work.brief_draft_answers_rev_guard();

-- ---------------------------------------------------------------------------------------------------------
-- work.work_sessions
-- ---------------------------------------------------------------------------------------------------------
create table work.work_sessions (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  practitioner_id uuid not null,
  subject_type text not null,
  subject_id uuid not null,
  review_kind text,
  seq smallint not null default 1,
  brief_id uuid,
  engagement_id uuid,
  placement_id uuid,
  protected_category text,
  status text not null default 'open',
  meter_state text not null default 'running',
  lead_tab_id uuid,
  counting_since timestamptz,
  counting_since_mono_ms bigint,
  last_heartbeat_at timestamptz,
  uncounted_since timestamptz,
  logged_seconds int not null default 0,
  paused_seconds int not null default 0,
  held_seconds int not null default 0,
  added_seconds int not null default 0,
  outage_credit_seconds int not null default 0,
  cap_seconds int,
  estimate_min_seconds int,
  estimate_max_seconds int,
  last_event_seq bigint not null default 0,
  opened_at timestamptz not null,
  closed_at timestamptz,
  close_reason text,
  pay_cycle_cutoff_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_work_sessions primary key (id),
  constraint uq_work_sessions__tenant_id unique (lab_org_id, id),
  constraint uq_work_sessions__subject_seq unique (subject_type, subject_id, seq),
  constraint fk_work_sessions__brief_id foreign key (brief_id) references work.briefs (id),
  constraint fk_work_sessions__tenant_brief_id foreign key (lab_org_id, brief_id) references work.briefs (lab_org_id, id),
  constraint ck_work_sessions__subject_type check (subject_type in ('brief','review','training_module','calibration_round','screening_conversation')),
  constraint ck_work_sessions__review_kind check ((subject_type = 'review') = (review_kind is not null)
                                                  and (review_kind is null or review_kind in ('review','challenge','adjudication'))),
  constraint ck_work_sessions__brief check ((subject_type = 'brief') = (brief_id is not null)
                                            and (brief_id is null or brief_id = subject_id)),
  constraint ck_work_sessions__seq check (seq >= 1),
  constraint ck_work_sessions__status check (status in ('open','closed')),
  constraint ck_work_sessions__meter_state check (meter_state in ('running','paused','held','unfocused','suspended','stopped')),
  constraint ck_work_sessions__counting check (counting_since is null or (status = 'open' and meter_state = 'running')),
  constraint ck_work_sessions__seconds check (logged_seconds >= 0 and paused_seconds >= 0 and held_seconds >= 0
                                              and added_seconds >= 0 and outage_credit_seconds >= 0),
  constraint ck_work_sessions__cap check (cap_seconds is null or cap_seconds > 0),
  constraint ck_work_sessions__estimate check ((estimate_min_seconds is null and estimate_max_seconds is null)
                                               or (estimate_min_seconds > 0 and estimate_max_seconds >= estimate_min_seconds)),
  constraint ck_work_sessions__closed check ((status = 'closed') = (closed_at is not null and close_reason is not null)
                                             and (status = 'open' or meter_state = 'stopped')),
  constraint ck_work_sessions__close_reason check (close_reason in ('submitted','skipped','returned','voided','set_aside','completed',
                                                                   'abandoned','decided'))
);
create index ix_work_sessions__practitioner_open on work.work_sessions (practitioner_id) where status = 'open';
-- I5: at most one counting interval per practitioner at any instant.
create unique index uq_work_sessions__one_counting on work.work_sessions (practitioner_id) where counting_since is not null;
-- One open Referee session per (review_kind, subject) (35 R-038).
create unique index uq_work_sessions__one_open_review on work.work_sessions (review_kind, subject_id)
  where subject_type = 'review' and status = 'open';
create index ix_work_sessions__heartbeat on work.work_sessions (last_heartbeat_at) where counting_since is not null;
create index ix_work_sessions__brief on work.work_sessions (brief_id) where brief_id is not null;
comment on table work.work_sessions is 'Time container per subject; totals are a projection of work_log_events (15 §2.2, §4.5). class:mutable (time never decreases); scope:owner + staff with work_log:read, never lab (D-07); retention:work_log';
create trigger work_sessions__set_audit_columns before insert or update on work.work_sessions
  for each row execute function platform.set_audit_columns();

-- C5 (I8): no path removes time; a closed session never reopens and afterwards only receives outage
-- credit (D-35) and the pay-cycle cutoff 17 reports.
create function work.work_sessions_time_never_decreases()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_after_close text[] := array['outage_credit_seconds','last_event_seq','pay_cycle_cutoff_at','updated_at','updated_by','lock_version'];
begin
  if new.logged_seconds < old.logged_seconds or new.paused_seconds < old.paused_seconds or new.held_seconds < old.held_seconds
     or new.added_seconds < old.added_seconds or new.outage_credit_seconds < old.outage_credit_seconds
     or new.last_event_seq < old.last_event_seq then
    raise exception 'WORK.TIME_DECREMENT_FORBIDDEN: Work log time is never reduced (C5)' using errcode = 'restrict_violation';
  end if;
  if (new.lab_org_id, new.practitioner_id, new.subject_type, new.subject_id, new.review_kind, new.seq, new.brief_id,
      new.engagement_id, new.placement_id, new.opened_at)
     is distinct from
     (old.lab_org_id, old.practitioner_id, old.subject_type, old.subject_id, old.review_kind, old.seq, old.brief_id,
      old.engagement_id, old.placement_id, old.opened_at) then
    raise exception 'WORK.SESSION_IMMUTABLE: a session''s subject never changes' using errcode = 'restrict_violation';
  end if;
  if old.status = 'closed' and (pg_catalog.to_jsonb(new) - v_after_close) is distinct from (pg_catalog.to_jsonb(old) - v_after_close) then
    raise exception 'WORK.SESSION_CLOSED: a closed session only receives outage credit' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger work_sessions__time_never_decreases before update on work.work_sessions
  for each row execute function work.work_sessions_time_never_decreases();

-- C1 (I9): an open brief session exists only while its brief is in_progress, checked at commit, so every
-- terminal transition (submitted, skipped, returned, voided, set aside) closes it in the same transaction.
create function work.brief_session_consistency()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_brief_id uuid := case when tg_table_name = 'briefs' then new.id else (pg_catalog.to_jsonb(new) ->> 'brief_id')::uuid end;
begin
  if v_brief_id is not null
     and exists (select 1 from work.work_sessions s where s.brief_id = v_brief_id and s.status = 'open')
     and not exists (select 1 from work.briefs b where b.id = v_brief_id and b.status = 'in_progress') then
    raise exception 'WORK.SESSION_NOT_CLOSED: brief % left in_progress with its Work log session open (C1)', v_brief_id
      using errcode = 'P0001';
  end if;
  return null;
end;
$$;
create constraint trigger briefs__closes_session after insert or update on work.briefs
  deferrable initially deferred for each row execute function work.brief_session_consistency();
create constraint trigger work_sessions__brief_in_progress after insert or update on work.work_sessions
  deferrable initially deferred for each row execute function work.brief_session_consistency();

-- ---------------------------------------------------------------------------------------------------------
-- work.work_log_notes (erasable companion) and work.work_log_events (the Work log)
-- ---------------------------------------------------------------------------------------------------------
create table work.work_log_notes (
  id uuid not null default app.uuid_v7(),
  note_sha256 char(64) not null,
  salt bytea not null,
  practitioner_id uuid not null,
  note text not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_work_log_notes primary key (id),
  constraint uq_work_log_notes__note_sha256 unique (note_sha256),
  constraint ck_work_log_notes__note_sha256 check (note_sha256 ~ '^[0-9a-f]{64}$'),
  -- Salted, so identical short notes of different people never collide and an erased note is unrecoverable.
  constraint ck_work_log_notes__salt check (octet_length(salt) = 16),
  constraint ck_work_log_notes__hash check (note_sha256 = encode(sha256(salt || convert_to(note, 'UTF8')), 'hex')),
  constraint ck_work_log_notes__note check (char_length(note) between 1 and 280)
);
create index ix_work_log_notes__practitioner on work.work_log_notes (practitioner_id);
comment on table work.work_log_notes is 'Optional "Add time" and skip notes by hash (15 §2.2, 00 §8.4). class:append_only_erasable (update forbidden; whole-row delete by app_retention); scope:owner; retention:work_log';
create trigger work_log_notes__append_only before update or delete on work.work_log_notes
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger work_log_notes__no_truncate before truncate on work.work_log_notes
  for each statement execute function platform.forbid_mutation();

create table work.work_log_events (
  id uuid not null default app.uuid_v7(),
  session_id uuid not null,
  lab_org_id uuid,
  practitioner_id uuid not null,
  seq bigint not null,
  client_event_id uuid,
  type text not null,
  cause text,
  source text not null,
  tab_id uuid,
  occurred_at timestamptz not null,
  client_occurred_at timestamptz,
  client_mono_ms bigint,
  received_at timestamptz not null default now(),
  seconds int,
  refers_to_gap_from timestamptz,
  note_sha256 char(64),
  incident_ref text,
  decision_record_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_work_log_events primary key (id),
  constraint fk_work_log_events__session_id foreign key (session_id) references work.work_sessions (id),
  constraint uq_wle__session_seq unique (session_id, seq),
  constraint uq_wle__session_client_event unique (session_id, client_event_id),
  -- C9: the published event list (03 values; M-11 and E-49 render it from GetWorkLogPolicy).
  constraint ck_wle__type check (type in ('opened','focus_gained','focus_lost','paused','resumed','held_idle','time_added',
                                           'submitted','closed','outage_credit')),
  constraint ck_wle__cause check (cause in ('manual','tab_hidden','window_blur','idle','offline','heartbeat_timeout','lease_lost',
                                            'other_session_focused','session_expired','project_paused','protected_reveal_pending',
                                            'hold_gap','offline_gap','incident','system')),
  constraint ck_wle__source check (source in ('client','server','system')),
  constraint ck_wle__seq check (seq >= 1),
  -- C5: seconds only on additive events and always positive; no negative event exists.
  constraint ck_wle__seconds check ((type in ('time_added','outage_credit')) = (seconds is not null and seconds > 0)),
  constraint ck_wle__time_added check (type <> 'time_added' or refers_to_gap_from is not null),
  constraint ck_wle__outage_credit check (type <> 'outage_credit'
    or (incident_ref is not null and decision_record_id is not null and source = 'system')),
  constraint ck_wle__note_sha256 check (note_sha256 is null or (note_sha256 ~ '^[0-9a-f]{64}$' and type = 'time_added')),
  constraint ck_wle__incident_ref check (incident_ref is null or incident_ref ~ '^INC-[0-9A-HJKMNP-TV-Z]{6}$')
);
create unique index uq_wle__session_incident on work.work_log_events (session_id, incident_ref) where type = 'outage_credit';
create index ix_wle__practitioner_occurred on work.work_log_events (practitioner_id, occurred_at);
comment on table work.work_log_events is 'The Work log: state changes of the meter, never content (15 §2.2, §4.5, C9). class:append_only; scope:owner + staff with work_log:read, never lab; retention:work_log';
create trigger work_log_events__append_only before update or delete on work.work_log_events
  for each row execute function platform.forbid_mutation();
create trigger work_log_events__no_truncate before truncate on work.work_log_events
  for each statement execute function platform.forbid_mutation();

-- Serialised per session (15 §2.2 `append_work_log_event`): assigns seq, keeps the row consistent with its
-- session, admits only outage credit on a closed session, and lets only the lease-holding tab start counting
-- (I5, `WORK.LEASE_LOST`). Runs on every insert path, so the guarantees do not depend on the caller.
create function work.work_log_events_sequence()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_session work.work_sessions;
begin
  select * into v_session from work.work_sessions s where s.id = new.session_id for update;
  if v_session.id is null then
    raise exception 'WORK.SESSION_NOT_FOUND: %', new.session_id using errcode = 'P0002';
  end if;
  if new.practitioner_id <> v_session.practitioner_id or new.lab_org_id is distinct from v_session.lab_org_id then
    raise exception 'WORK.SESSION_MISMATCH: event practitioner and tenant are the session''s' using errcode = 'P0001';
  end if;
  if v_session.status = 'closed' and new.type <> 'outage_credit' then
    raise exception 'WORK.SESSION_CLOSED: only outage credit is added to a closed session' using errcode = 'P0001';
  end if;
  if new.source = 'client' and new.type in ('opened','focus_gained','resumed','time_added')
     and new.tab_id is distinct from v_session.lead_tab_id then
    raise exception 'WORK.LEASE_LOST: only the lease-holding tab counts time' using errcode = 'P0001';
  end if;
  if new.note_sha256 is not null and not exists (select 1 from work.work_log_notes n
                                                  where n.note_sha256 = new.note_sha256 and n.practitioner_id = new.practitioner_id) then
    raise exception 'WORK.NOTE_MISSING: the note text is stored before the event' using errcode = 'P0001';
  end if;
  new.seq := v_session.last_event_seq + 1;
  update work.work_sessions s set last_event_seq = new.seq where s.id = new.session_id;
  return new;
end;
$$;
create trigger work_log_events__sequence before insert on work.work_log_events
  for each row execute function work.work_log_events_sequence();

-- RecordWorkLogEvent entry point: idempotent per (session, client_event_id); returns the event id.
-- p_event keys: session_id, type, cause, source, tab_id, occurred_at, client_event_id, client_occurred_at,
-- client_mono_ms, seconds, refers_to_gap_from, note_sha256, incident_ref, decision_record_id.
create function work.append_work_log_event(p_event jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_session_id uuid := (p_event ->> 'session_id')::uuid;
  v_client_event_id uuid := (p_event ->> 'client_event_id')::uuid;
  v_id uuid;
begin
  if v_client_event_id is not null then
    select e.id into v_id from work.work_log_events e where e.session_id = v_session_id and e.client_event_id = v_client_event_id;
    if v_id is not null then
      return v_id;
    end if;
  end if;
  insert into work.work_log_events (session_id, lab_org_id, practitioner_id, seq, client_event_id, type, cause, source, tab_id,
                                    occurred_at, client_occurred_at, client_mono_ms, seconds, refers_to_gap_from, note_sha256,
                                    incident_ref, decision_record_id)
  select s.id, s.lab_org_id, s.practitioner_id, 0, v_client_event_id, p_event ->> 'type', p_event ->> 'cause',
         coalesce(p_event ->> 'source', 'client'), (p_event ->> 'tab_id')::uuid,
         coalesce((p_event ->> 'occurred_at')::timestamptz, pg_catalog.now()), (p_event ->> 'client_occurred_at')::timestamptz,
         (p_event ->> 'client_mono_ms')::bigint, (p_event ->> 'seconds')::int, (p_event ->> 'refers_to_gap_from')::timestamptz,
         p_event ->> 'note_sha256', p_event ->> 'incident_ref', (p_event ->> 'decision_record_id')::uuid
    from work.work_sessions s where s.id = v_session_id
  returning id into v_id;
  if v_id is null then
    raise exception 'WORK.SESSION_NOT_FOUND: %', v_session_id using errcode = 'P0002';
  end if;
  return v_id;
end;
$$;
comment on function work.append_work_log_event(jsonb) is 'RecordWorkLogEvent (15 §4.5): idempotent append; the sequence trigger serialises per session.';

-- ---------------------------------------------------------------------------------------------------------
-- work.submissions (append-only) and work.submission_payloads (erasable companion)
-- ---------------------------------------------------------------------------------------------------------
create table work.submissions (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  brief_id uuid not null,
  practitioner_id uuid not null,
  revision_no int not null,
  kind text not null,
  supersedes_submission_id uuid,
  rework_review_id uuid,
  brief_type_version_id uuid not null,
  brief_config_version_id uuid not null,
  standard_version_id uuid not null,
  answers_sha256 char(64) not null,
  answers_schema_version int not null,
  clause_citation_ids uuid[] not null default '{}',
  anchor_count int not null default 0,
  attestation_key text,
  attested_at timestamptz,
  validation_advice jsonb not null default '[]',
  client_submitted_at timestamptz,
  submitted_at timestamptz not null default now(),
  is_offline_queued boolean not null default false,
  idempotency_key uuid not null,
  logged_seconds_at_submit int not null,
  work_session_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_submissions primary key (id),
  constraint uq_submissions__tenant_id unique (lab_org_id, id),
  constraint uq_submissions__brief_revision unique (brief_id, revision_no),
  constraint uq_submissions__idem unique (idempotency_key),
  constraint fk_submissions__brief_id foreign key (brief_id) references work.briefs (id),
  constraint fk_submissions__tenant_brief_id foreign key (lab_org_id, brief_id) references work.briefs (lab_org_id, id),
  constraint fk_submissions__supersedes_submission_id foreign key (supersedes_submission_id) references work.submissions (id),
  constraint fk_submissions__work_session_id foreign key (work_session_id) references work.work_sessions (id),
  constraint ck_submissions__revision_no check (revision_no >= 1),
  constraint ck_submissions__kind check (kind in ('initial','rework')),
  constraint ck_submissions__kind_revision check ((kind = 'initial') = (revision_no = 1)
                                                  and (kind = 'initial') = (supersedes_submission_id is null)),
  constraint ck_submissions__answers_sha256 check (answers_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_submissions__answers_schema_version check (answers_schema_version >= 1),
  constraint ck_submissions__anchor_count check (anchor_count >= 0),
  -- C16: an accepted attestation names its template key and version and when it was given.
  constraint ck_submissions__attestation check ((attested_at is not null) = (attestation_key is not null)),
  constraint ck_submissions__attestation_key check (attestation_key is null or attestation_key ~ '^[a-z0-9_.]+@[0-9]+$'),
  constraint ck_submissions__validation_advice check (jsonb_typeof(validation_advice) = 'array'),
  constraint ck_submissions__logged_seconds check (logged_seconds_at_submit >= 0),
  constraint ck_submissions__offline check (not is_offline_queued or client_submitted_at is not null)
);
create index ix_submissions__lab_submitted on work.submissions (lab_org_id, submitted_at);
create index ix_submissions__practitioner on work.submissions (practitioner_id);
comment on table work.submissions is 'Immutable revisions of a brief''s verdict; answers in submission_payloads (15 §2.2). class:append_only; scope:owner, assigned Referee, staff content:read; labs through work.lab_submission_v; retention:brief_submission';
create trigger submissions__append_only before update or delete on work.submissions
  for each row execute function platform.forbid_mutation();
create trigger submissions__no_truncate before truncate on work.submissions
  for each statement execute function platform.forbid_mutation();

alter table work.briefs
  add constraint fk_briefs__current_submission_id foreign key (current_submission_id) references work.submissions (id)
    deferrable initially deferred;

-- I4: a submission is a self-describing copy of its brief's pins, in revision order, from the round's session.
create function work.submissions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_brief work.briefs;
  v_prev work.submissions;
begin
  select * into v_brief from work.briefs b where b.id = new.brief_id for update;
  if v_brief.status not in ('in_progress','returned') then
    raise exception 'WORK.BRIEF_NOT_OPEN: a % brief takes no submission', v_brief.status using errcode = 'P0001';
  end if;
  if (new.practitioner_id, new.lab_org_id, new.brief_type_version_id, new.brief_config_version_id, new.standard_version_id)
     is distinct from
     (v_brief.practitioner_id, v_brief.lab_org_id, v_brief.brief_type_version_id, v_brief.brief_config_version_id,
      v_brief.standard_version_id) then
    raise exception 'WORK.PIN_IMMUTABLE: a submission carries its brief''s practitioner, tenant and pinned versions' using errcode = 'P0001';
  end if;
  select * into v_prev from work.submissions s where s.brief_id = new.brief_id order by s.revision_no desc limit 1;
  if new.revision_no <> coalesce(v_prev.revision_no, 0) + 1 or new.supersedes_submission_id is distinct from v_prev.id then
    raise exception 'WORK.SUBMISSION_OUT_OF_ORDER: revision % after %', new.revision_no, coalesce(v_prev.revision_no, 0)
      using errcode = 'P0001';
  end if;
  if not exists (select 1 from work.work_sessions w where w.id = new.work_session_id and w.brief_id = new.brief_id) then
    raise exception 'WORK.SESSION_MISMATCH: the submission''s session belongs to another subject' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger submissions__guard before insert on work.submissions
  for each row execute function work.submissions_guard();

create table work.submission_payloads (
  id uuid not null default app.uuid_v7(),
  submission_id uuid not null,
  lab_org_id uuid,
  answers jsonb not null,
  answers_sha256 char(64) not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_submission_payloads primary key (id),
  constraint uq_submission_payloads__submission unique (submission_id),
  constraint fk_submission_payloads__submission_id foreign key (submission_id) references work.submissions (id),
  constraint fk_submission_payloads__tenant_submission_id foreign key (lab_org_id, submission_id) references work.submissions (lab_org_id, id),
  constraint ck_sp__size check (pg_column_size(answers) <= 1048576),
  constraint ck_submission_payloads__answers check (jsonb_typeof(answers) = 'object'),
  constraint ck_sp__hash check (answers_sha256 ~ '^[0-9a-f]{64}$')
);
comment on table work.submission_payloads is 'Answers of a submission, deletable at retention (15 §2.2, C15, 00 §8.4). class:append_only_erasable (update forbidden; whole-row delete by app_retention with a receipt); scope:owner, assigned Referee, staff content:read; retention:brief_submission';
create trigger submission_payloads__append_only before update or delete on work.submission_payloads
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger submission_payloads__no_truncate before truncate on work.submission_payloads
  for each statement execute function platform.forbid_mutation();

-- I4: the payload hash is the submission's and is the RFC 8785 hash of the answers (what was saw is what is kept).
create function work.submission_payloads_hash_matches()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from work.submissions s
                  where s.id = new.submission_id and s.answers_sha256 = new.answers_sha256
                    and s.lab_org_id is not distinct from new.lab_org_id) then
    raise exception 'WORK.PAYLOAD_HASH_MISMATCH: the payload hash is not the submission''s' using errcode = 'P0001';
  end if;
  if new.answers_sha256 <> standing.sha256_hex(standing.jcs(new.answers)) then
    raise exception 'WORK.PAYLOAD_HASH_MISMATCH: answers_sha256 is not the RFC 8785 hash of the answers' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger submission_payloads__hash_matches before insert on work.submission_payloads
  for each row execute function work.submission_payloads_hash_matches();

-- Every new submission has its payload at commit (the payload may later be erased at retention, C15).
create function work.submissions_payload_present()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from work.submission_payloads p where p.submission_id = new.id) then
    raise exception 'WORK.PAYLOAD_MISSING: submission % committed without its answers', new.id using errcode = 'P0001';
  end if;
  return null;
end;
$$;
create constraint trigger submissions__payload_present after insert on work.submissions
  deferrable initially deferred for each row execute function work.submissions_payload_present();

-- SubmitBrief / ResubmitBrief storage step (15 §4.6 step 3): idempotent per key; assigns revision_no, writes
-- the submission and its payload, appends `submitted` and closes the round's session. The command then moves
-- the brief, deletes the draft and emits events. Invoker rights: the guards above hold on every path.
-- p keys: brief_id, idempotency_key, answers, answers_sha256, answers_schema_version, work_session_id,
-- clause_citation_ids, anchor_count, attestation_key, attested_at, validation_advice, client_submitted_at,
-- is_offline_queued, rework_review_id, tab_id, client_event_id.
create function work.insert_submission(p jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
  v_brief work.briefs;
  v_session work.work_sessions;
  v_revision int;
  v_prev uuid;
begin
  select s.id into v_id from work.submissions s where s.idempotency_key = (p ->> 'idempotency_key')::uuid;
  if v_id is not null then
    return v_id;
  end if;
  select * into v_brief from work.briefs b where b.id = (p ->> 'brief_id')::uuid for update;
  if v_brief.id is null then
    raise exception 'WORK.NOT_FOUND: brief %', p ->> 'brief_id' using errcode = 'P0002';
  end if;
  select * into v_session from work.work_sessions w where w.id = (p ->> 'work_session_id')::uuid for update;
  select s.id, s.revision_no into v_prev, v_revision from work.submissions s
   where s.brief_id = v_brief.id order by s.revision_no desc limit 1;
  v_revision := coalesce(v_revision, 0) + 1;
  insert into work.submissions (lab_org_id, brief_id, practitioner_id, revision_no, kind, supersedes_submission_id, rework_review_id,
    brief_type_version_id, brief_config_version_id, standard_version_id, answers_sha256, answers_schema_version,
    clause_citation_ids, anchor_count, attestation_key, attested_at, validation_advice, client_submitted_at, is_offline_queued,
    idempotency_key, logged_seconds_at_submit, work_session_id)
  values (v_brief.lab_org_id, v_brief.id, v_brief.practitioner_id, v_revision,
    case when v_revision = 1 then 'initial' else 'rework' end, v_prev, (p ->> 'rework_review_id')::uuid,
    v_brief.brief_type_version_id, v_brief.brief_config_version_id, v_brief.standard_version_id, p ->> 'answers_sha256',
    coalesce((p ->> 'answers_schema_version')::int, 1),
    coalesce((select array_agg(e::uuid) from jsonb_array_elements_text(p -> 'clause_citation_ids') e), '{}'),
    coalesce((p ->> 'anchor_count')::int, 0), p ->> 'attestation_key', (p ->> 'attested_at')::timestamptz,
    coalesce(p -> 'validation_advice', '[]'::jsonb), (p ->> 'client_submitted_at')::timestamptz,
    coalesce((p ->> 'is_offline_queued')::boolean, false), (p ->> 'idempotency_key')::uuid,
    v_session.logged_seconds + v_session.added_seconds + v_session.outage_credit_seconds, v_session.id)
  returning id into v_id;
  insert into work.submission_payloads (submission_id, lab_org_id, answers, answers_sha256)
  values (v_id, v_brief.lab_org_id, p -> 'answers', p ->> 'answers_sha256');
  if v_session.status = 'open' then
    perform work.append_work_log_event(pg_catalog.jsonb_build_object(
      'session_id', v_session.id, 'type', 'submitted', 'source', 'server', 'tab_id', p ->> 'tab_id'));
    update work.work_sessions w
       set status = 'closed', meter_state = 'stopped', counting_since = null, counting_since_mono_ms = null,
           closed_at = pg_catalog.now(), close_reason = 'submitted'
     where w.id = v_session.id;
  end if;
  return v_id;
end;
$$;
comment on function work.insert_submission(jsonb) is 'Submission storage step of SubmitBrief (15 §4.6): revision order, payload with matching hash, session closed.';

-- ---------------------------------------------------------------------------------------------------------
-- work.work_process_events (append-only, content-free evidence for authenticity, C16)
-- ---------------------------------------------------------------------------------------------------------
create table work.work_process_events (
  id uuid not null default app.uuid_v7(),
  session_id uuid not null,
  brief_id uuid not null,
  lab_org_id uuid,
  practitioner_id uuid not null,
  type text not null,
  question_key text,
  char_count int,
  outcome text,
  critic_note_id text,
  occurred_at timestamptz not null,
  client_event_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_work_process_events primary key (id),
  constraint fk_work_process_events__session_id foreign key (session_id) references work.work_sessions (id),
  constraint fk_work_process_events__brief_id foreign key (brief_id) references work.briefs (id),
  constraint uq_work_process_events__session_client_event unique (session_id, client_event_id),
  constraint ck_work_process_events__type check (type in ('paste','reference_answer_opened','critic_enabled','critic_disabled',
                                                          'critic_note_shown','critic_note_dismissed','code_run')),
  constraint ck_work_process_events__question_key check (question_key is null or question_key ~ '^[a-z0-9_.-]{1,64}$'),
  -- Size only, never content (C9, D-06).
  constraint ck_work_process_events__char_count check (char_count is null or char_count >= 0),
  constraint ck_work_process_events__paste check (type <> 'paste' or char_count is not null),
  constraint ck_work_process_events__outcome check (outcome in ('pass','fail','error','timeout') and type = 'code_run'
                                                    or outcome is null and type <> 'code_run'),
  constraint ck_work_process_events__critic_note_id check ((type in ('critic_note_shown','critic_note_dismissed')) = (critic_note_id is not null)
                                                           and (critic_note_id is null or critic_note_id ~ '^[A-Za-z0-9_-]{1,64}$'))
);
create index ix_work_process_events__brief on work.work_process_events (brief_id);
comment on table work.work_process_events is 'Content-free process evidence: paste sizes (flag-gated), reference tab opened, critic and code-run events (15 §2.2, C16). class:append_only; scope:owner + staff with authenticity:read; retention:work_log';
create trigger work_process_events__append_only before update or delete on work.work_process_events
  for each row execute function platform.forbid_mutation();
create trigger work_process_events__no_truncate before truncate on work.work_process_events
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- work.time_corrections
-- ---------------------------------------------------------------------------------------------------------
create table work.time_corrections (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  session_id uuid not null,
  submission_id uuid not null,
  brief_id uuid not null,
  practitioner_id uuid not null,
  logged_seconds int not null,
  requested_seconds int not null,
  delta_seconds int not null,
  reason text not null,
  threshold_bps int not null,
  status text not null,
  decided_by uuid,
  decided_at timestamptz,
  decision_reason text,
  decision_record_id uuid,
  review_due_at timestamptz,
  cycle_cutoff_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_time_corrections primary key (id),
  constraint uq_time_corrections__tenant_id unique (lab_org_id, id),
  constraint fk_time_corrections__session_id foreign key (session_id) references work.work_sessions (id),
  constraint fk_time_corrections__submission_id foreign key (submission_id) references work.submissions (id),
  constraint fk_time_corrections__brief_id foreign key (brief_id) references work.briefs (id),
  constraint ck_time_corrections__logged check (logged_seconds >= 0),
  constraint ck_time_corrections__requested check (requested_seconds > 0),
  constraint ck_time_corrections__delta check (delta_seconds = requested_seconds - logged_seconds),
  constraint ck_time_corrections__reason check (char_length(reason) between 10 and 280),
  constraint ck_time_corrections__threshold_bps check (threshold_bps >= 0),
  constraint ck_time_corrections__status check (status in ('pending','auto_accepted','accepted','rejected','withdrawn')),
  -- C5: a downward correction is only the practitioner's own statement, auto-accepted; staff never lower time.
  constraint ck_time_corrections__downward_own check (delta_seconds >= 0 or status = 'auto_accepted'),
  constraint ck_time_corrections__decided check (status not in ('accepted','rejected') or (decided_by is not null and decided_at is not null)),
  constraint ck_time_corrections__rejected check (status <> 'rejected' or decision_reason is not null),
  constraint ck_time_corrections__decision_reason check (decision_reason is null or char_length(decision_reason) <= 1000),
  constraint ck_tcr__dr check (status not in ('accepted','rejected') or decision_record_id is not null),
  constraint ck_time_corrections__pending check (status <> 'pending' or review_due_at is not null)
);
create unique index uq_time_corrections__one_pending on work.time_corrections (session_id) where status = 'pending';
create index ix_time_corrections__pending on work.time_corrections (lab_org_id, review_due_at) where status = 'pending';
comment on table work.time_corrections is 'A practitioner''s correction of the time on one submission (15 §2.2, §4.9). class:mutable; scope:owner + staff; retention:work_log';
create trigger time_corrections__set_audit_columns before insert or update on work.time_corrections
  for each row execute function platform.set_audit_columns();

create function work.time_corrections_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status not in ('pending','auto_accepted') then
      raise exception 'WORK.INVALID_TRANSITION: a correction starts pending or auto-accepted' using errcode = 'P0001';
    end if;
    if new.cycle_cutoff_at is not null and pg_catalog.now() > new.cycle_cutoff_at then
      raise exception 'WORK.EDIT_WINDOW_CLOSED: the pay cycle closed; query the line instead' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.session_id, new.submission_id, new.brief_id, new.practitioner_id, new.logged_seconds, new.requested_seconds,
      new.delta_seconds, new.reason, new.threshold_bps, new.lab_org_id)
     is distinct from
     (old.session_id, old.submission_id, old.brief_id, old.practitioner_id, old.logged_seconds, old.requested_seconds,
      old.delta_seconds, old.reason, old.threshold_bps, old.lab_org_id) then
    raise exception 'WORK.CORRECTION_IMMUTABLE: the request never changes' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in
     (('pending','accepted'), ('pending','rejected'), ('pending','withdrawn')) then
    raise exception 'WORK.INVALID_TRANSITION: time correction % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger time_corrections__guard before insert or update on work.time_corrections
  for each row execute function work.time_corrections_guard();

-- ---------------------------------------------------------------------------------------------------------
-- work.problem_reports
-- ---------------------------------------------------------------------------------------------------------
create table work.problem_reports (
  id uuid not null default app.uuid_v7(),
  ref text not null,
  lab_org_id uuid,
  brief_id uuid not null,
  item_id uuid not null,
  reporter_practitioner_id uuid not null,
  reporter_role text not null,
  category text not null,
  route text not null,
  anchor jsonb,
  description text,
  clause_id uuid,
  attachment_file_id uuid,
  brief_handling text not null,
  consent_share_text_with_lab boolean not null default false,
  status text not null default 'sent',
  acknowledged_by uuid,
  acknowledged_at timestamptz,
  resolution text,
  resolution_note text,
  resolved_by uuid,
  resolved_at timestamptz,
  sla_clock_id uuid,
  client_reported_at timestamptz,
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_problem_reports primary key (id),
  constraint uq_problem_reports__ref unique (ref),
  constraint uq_problem_reports__tenant_id unique (lab_org_id, id),
  constraint uq_problem_reports__idempotency_key unique (idempotency_key),
  constraint fk_problem_reports__brief_id foreign key (brief_id) references work.briefs (id),
  constraint fk_problem_reports__item_id foreign key (item_id) references work.items (id),
  constraint ck_problem_reports__ref check (ref ~ '^RP-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_problem_reports__reporter_role check (reporter_role in ('author','referee')),
  constraint ck_problem_reports__category check (category in ('broken_content','identical_or_empty','unclear_standard',
    'outside_field_or_conflict','harmful_content','personal_data','technical','accessibility','other')),
  constraint ck_problem_reports__route check (route in ('delivery_lead','standards_author','welfare','support','security')),
  constraint ck_problem_reports__anchor check (anchor is null or jsonb_typeof(anchor) = 'object'),
  constraint ck_problem_reports__description check (description is null or char_length(description) <= 2000),
  constraint ck_problem_reports__description_required check (category not in ('other','unclear_standard') or description is not null),
  constraint ck_problem_reports__clause check (category <> 'unclear_standard' or clause_id is not null),
  constraint ck_problem_reports__brief_handling check (brief_handling in ('keep_working','set_aside','released','hidden_and_held')),
  constraint ck_problem_reports__status check (status in ('sent','acknowledged','resolved')),
  constraint ck_problem_reports__acknowledged check (status <> 'acknowledged' or (acknowledged_at is not null and acknowledged_by is not null)),
  constraint ck_problem_reports__resolution check (resolution in ('voided','returned_to_queue','fixed_continue','standard_clarified',
                                                                 'routed_to_support','no_action')),
  constraint ck_problem_reports__resolved check ((status = 'resolved') = (resolution is not null and resolved_at is not null and resolved_by is not null)),
  constraint ck_problem_reports__resolution_note check (resolution_note is null or char_length(resolution_note) <= 1000),
  constraint ck_problem_reports__note_required check (status <> 'resolved' or resolution = 'no_action' or resolution_note is not null)
);
create index ix_problem_reports__route_status on work.problem_reports (route, status, created_at);
create index ix_problem_reports__item on work.problem_reports (item_id);
create index ix_problem_reports__brief on work.problem_reports (brief_id);
comment on table work.problem_reports is 'W-08 reports that a brief is broken, unclear, harmful or wrong (15 §2.2, §4.8). class:mutable; scope:reporter + staff by route, labs categories and counts through queries; retention:operational';
create trigger problem_reports__set_audit_columns before insert or update on work.problem_reports
  for each row execute function platform.set_audit_columns();

create function work.problem_reports_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.ref, new.lab_org_id, new.brief_id, new.item_id, new.reporter_practitioner_id, new.category, new.idempotency_key)
     is distinct from (old.ref, old.lab_org_id, old.brief_id, old.item_id, old.reporter_practitioner_id, old.category, old.idempotency_key) then
    raise exception 'WORK.REPORT_IMMUTABLE: a report keeps its brief, reporter and category' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in
     (('sent','acknowledged'), ('sent','resolved'), ('acknowledged','resolved')) then
    raise exception 'WORK.INVALID_TRANSITION: problem report % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger problem_reports__guard before update on work.problem_reports
  for each row execute function work.problem_reports_guard();

-- ---------------------------------------------------------------------------------------------------------
-- work.skips (append-only)
-- ---------------------------------------------------------------------------------------------------------
create table work.skips (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid,
  brief_id uuid not null,
  practitioner_id uuid not null,
  reason_code text not null,
  note_sha256 char(64),
  problem_report_id uuid,
  logged_seconds_at_skip int not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_skips primary key (id),
  constraint uq_skips__brief unique (brief_id),
  constraint fk_skips__brief_id foreign key (brief_id) references work.briefs (id),
  constraint fk_skips__tenant_brief_id foreign key (lab_org_id, brief_id) references work.briefs (lab_org_id, id),
  constraint fk_skips__problem_report_id foreign key (problem_report_id) references work.problem_reports (id),
  constraint ck_skips__reason_code check (reason_code in ('outside_field','conflict_of_interest','rather_not_review','something_broken','other')),
  constraint ck_skips__note_sha256 check (note_sha256 is null or note_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_skips__logged check (logged_seconds_at_skip >= 0)
);
comment on table work.skips is 'A brief left unanswered with a reason; never scored; time paid (15 §2.2). class:append_only; scope:owner + staff; retention:operational';
create trigger skips__append_only before update or delete on work.skips
  for each row execute function platform.forbid_mutation();
create trigger skips__no_truncate before truncate on work.skips
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- work.training_progress
-- ---------------------------------------------------------------------------------------------------------
create table work.training_progress (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  training_module_id uuid not null,
  standard_version_id uuid not null,
  engagement_id uuid not null,
  placement_id uuid,
  lab_org_id uuid not null,
  status text not null default 'in_progress',
  lessons jsonb not null default '{}',
  knowledge_check_answers jsonb not null default '{}',
  resume_point text,
  started_at timestamptz not null,
  completed_at timestamptz,
  current_session_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_training_progress primary key (id),
  constraint uq_training_progress__tenant_id unique (lab_org_id, id),
  constraint uq_training_progress__module unique (practitioner_id, training_module_id),
  constraint fk_training_progress__current_session_id foreign key (current_session_id) references work.work_sessions (id),
  constraint ck_training_progress__status check (status in ('in_progress','completed')),
  constraint ck_training_progress__completed check ((status = 'completed') = (completed_at is not null)),
  constraint ck_training_progress__json check (jsonb_typeof(lessons) = 'object' and jsonb_typeof(knowledge_check_answers) = 'object'),
  constraint ck_training_progress__resume_point check (resume_point is null or char_length(resume_point) <= 100)
);
comment on table work.training_progress is 'Progress through a paid Standards training module (15 §2.2, E-21). class:mutable; scope:owner + staff, labs aggregates only; retention:work_log';
create trigger training_progress__set_audit_columns before insert or update on work.training_progress
  for each row execute function platform.set_audit_columns();

create function work.training_progress_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.practitioner_id, new.training_module_id, new.standard_version_id, new.engagement_id, new.lab_org_id)
     is distinct from (old.practitioner_id, old.training_module_id, old.standard_version_id, old.engagement_id, old.lab_org_id) then
    raise exception 'WORK.TRAINING_IMMUTABLE: a progress row keeps its module and Standard version' using errcode = 'restrict_violation';
  end if;
  if old.status = 'completed' and (new.status <> 'completed' or new.lessons is distinct from old.lessons
                                   or new.knowledge_check_answers is distinct from old.knowledge_check_answers) then
    raise exception 'WORK.INVALID_TRANSITION: a completed module stays completed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger training_progress__guard before update on work.training_progress
  for each row execute function work.training_progress_guard();

-- ---------------------------------------------------------------------------------------------------------
-- Projections: work.work_eligibility and work.brief_queue_counts
-- ---------------------------------------------------------------------------------------------------------
create table work.work_eligibility (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  engagement_id uuid not null,
  lab_org_id uuid not null,
  placement_id uuid,
  placement_status text not null,
  ready_at timestamptz,
  ends_on date,
  locked_rate_minor bigint,
  rate_unit text,
  currency char(3),
  new_briefs_blocked boolean not null default false,
  in_flight_blocked boolean not null default false,
  restriction_ids uuid[] not null default '{}',
  protected_opted_in boolean not null default false,
  protected_cap_reached_until timestamptz,
  project_paused boolean not null default false,
  protective_lock_active boolean not null default false,
  source_event_id uuid not null,
  updated_at timestamptz not null default now(),
  constraint pk_work_eligibility primary key (id),
  constraint uq_work_eligibility__pair unique (practitioner_id, engagement_id),
  constraint uq_work_eligibility__tenant_id unique (lab_org_id, id),
  constraint ck_work_eligibility__placement_status check (placement_status in ('active','ended','none')),
  constraint ck_work_eligibility__rate check (locked_rate_minor is null or locked_rate_minor > 0),
  constraint ck_work_eligibility__rate_unit check (rate_unit in ('hour','brief','item','review','module')),
  constraint ck_work_eligibility__currency check (currency is null or currency ~ '^[A-Z]{3}$')
);
comment on table work.work_eligibility is 'May this practitioner reserve on this engagement now? Built from 14, 18, 25 and 13 events (15 §2.2, R-040, R-043, R-096). class:projection; scope:owner; retention:projection';

create table work.brief_queue_counts (
  id uuid not null default app.uuid_v7(),
  engagement_id uuid not null,
  lab_org_id uuid not null,
  brief_type_id uuid not null,
  ready_count int not null,
  in_progress_count int not null,
  as_of timestamptz not null,
  constraint pk_brief_queue_counts primary key (id),
  constraint uq_brief_queue_counts__engagement_type unique (engagement_id, brief_type_id),
  constraint uq_brief_queue_counts__tenant_id unique (lab_org_id, id),
  constraint fk_brief_queue_counts__brief_type_id foreign key (brief_type_id) references work.brief_types (id),
  constraint ck_brief_queue_counts__counts check (ready_count >= 0 and in_progress_count >= 0)
);
comment on table work.brief_queue_counts is 'Available work per engagement and brief type, shown with as-of (15 §2.2). class:projection; scope:placed practitioners + staff; retention:projection';

-- The practitioner may read a configuration pinned by one of their briefs (15 §6.2).
create policy brief_config_versions__select__practitioner on work.brief_config_versions for select to authenticated
  using (exists (select 1 from work.briefs b where b.brief_config_version_id = brief_config_versions.id
                  and b.practitioner_id = (select app.practitioner_id())));

-- =========================================================================================================
-- Row-level security (15 §6.2)
-- =========================================================================================================
do $rls$
declare
  v_table text;
begin
  foreach v_table in array array['briefs','brief_drafts','brief_draft_answers','work_sessions','work_log_notes','work_log_events',
    'submissions','submission_payloads','work_process_events','time_corrections','problem_reports','skips','training_progress',
    'work_eligibility','brief_queue_counts'] loop
    execute format('alter table work.%I enable row level security', v_table);
    execute format('alter table work.%I force row level security', v_table);
    execute format('revoke all on work.%I from public, anon, authenticated', v_table);
    execute format('grant select on work.%I to app_system', v_table);
    execute format('create policy %I on work.%I for select to app_system using (true)', v_table || '__select__system', v_table);
    execute format('grant select, insert on work.%I to writer_work', v_table);
    execute format('create policy %I on work.%I for select to writer_work using (true)', v_table || '__select__writer', v_table);
    execute format('create policy %I on work.%I for insert to writer_work with check (true)', v_table || '__insert__writer', v_table);
  end loop;
  -- Mutable tables; the ledgers (events, submissions, payloads, notes, process events, skips) are insert-only.
  foreach v_table in array array['briefs','brief_drafts','brief_draft_answers','work_sessions','time_corrections','problem_reports',
    'training_progress','work_eligibility','brief_queue_counts'] loop
    execute format('grant update on work.%I to writer_work', v_table);
    execute format('create policy %I on work.%I for update to writer_work using (true) with check (true)', v_table || '__update__writer', v_table);
  end loop;
  -- Drafts are deleted at submission commit; projections are rebuilt (15 §2.2).
  foreach v_table in array array['brief_drafts','brief_draft_answers','work_eligibility','brief_queue_counts'] loop
    execute format('grant delete on work.%I to writer_work', v_table);
    execute format('create policy %I on work.%I for delete to writer_work using (true)', v_table || '__delete__writer', v_table);
  end loop;
  -- Retention executor (15 §6.2): payloads, drafts, answers, notes.
  foreach v_table in array array['submission_payloads','brief_drafts','brief_draft_answers','work_log_notes'] loop
    execute format('grant select, delete on work.%I to app_retention', v_table);
    execute format('create policy %I on work.%I for select to app_retention using (true)', v_table || '__select__retention', v_table);
    execute format('create policy %I on work.%I for delete to app_retention using (true)', v_table || '__delete__retention', v_table);
  end loop;
end
$rls$;

-- briefs: own and staff; no lab policy (labs read through work.lab_submission_v only).
grant select on work.briefs to authenticated;
create policy briefs__select__owner on work.briefs for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy briefs__select__staff on work.briefs for select to authenticated
  using ((select app.staff_can('work:read', lab_org_id)));

-- drafts: the practitioner's working notes; no staff policy (15 §6.2).
grant select on work.brief_drafts, work.brief_draft_answers to authenticated;
create policy brief_drafts__select__owner on work.brief_drafts for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy brief_draft_answers__select__owner on work.brief_draft_answers for select to authenticated
  using (exists (select 1 from work.brief_drafts d where d.id = brief_draft_id and d.practitioner_id = (select app.practitioner_id())));

-- submissions and payloads: own, assigned Referee, staff with content:read in scope.
grant select on work.submissions, work.submission_payloads to authenticated;
create policy submissions__select__owner on work.submissions for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy submissions__select__referee on work.submissions for select to authenticated
  using ((select app.can_review_submission(id)));
create policy submissions__select__staff on work.submissions for select to authenticated
  using ((select app.staff_can('content:read', lab_org_id)));
create policy submission_payloads__select__owner on work.submission_payloads for select to authenticated
  using (exists (select 1 from work.submissions s where s.id = submission_id and s.practitioner_id = (select app.practitioner_id())));
create policy submission_payloads__select__referee on work.submission_payloads for select to authenticated
  using ((select app.can_review_submission(submission_id)));
create policy submission_payloads__select__staff on work.submission_payloads for select to authenticated
  using ((select app.staff_can('content:read', lab_org_id)));

-- Work log: own; staff with work_log:read in scope; never a lab role (D-07).
grant select on work.work_sessions, work.work_log_events, work.work_log_notes, work.work_process_events to authenticated;
create policy work_sessions__select__owner on work.work_sessions for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy work_sessions__select__staff on work.work_sessions for select to authenticated
  using ((select app.staff_can('work_log:read', lab_org_id)));
create policy work_log_events__select__owner on work.work_log_events for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy work_log_events__select__staff on work.work_log_events for select to authenticated
  using ((select app.staff_can('work_log:read', lab_org_id)));
create policy work_log_notes__select__owner on work.work_log_notes for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy work_process_events__select__owner on work.work_process_events for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy work_process_events__select__staff on work.work_process_events for select to authenticated
  using ((select app.staff_can('authenticity:read', lab_org_id)));

-- corrections, skips, reports, training
grant select on work.time_corrections, work.skips, work.problem_reports, work.training_progress to authenticated;
create policy time_corrections__select__owner on work.time_corrections for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy time_corrections__select__staff on work.time_corrections for select to authenticated
  using ((select app.staff_can('time_corrections:decide', lab_org_id)) or (select app.staff_can('work_log:read', lab_org_id)));
create policy skips__select__owner on work.skips for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy skips__select__staff on work.skips for select to authenticated
  using ((select app.staff_can('work:read', lab_org_id)));
create policy problem_reports__select__owner on work.problem_reports for select to authenticated
  using (reporter_practitioner_id = (select app.practitioner_id()));
create policy problem_reports__select__route_staff on work.problem_reports for select to authenticated
  using ((select app.staff_can('problem_reports:read', lab_org_id)));
create policy training_progress__select__owner on work.training_progress for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy training_progress__select__staff on work.training_progress for select to authenticated
  using ((select app.staff_can('work:read', lab_org_id)));

-- projections
grant select on work.work_eligibility, work.brief_queue_counts to authenticated;
create policy work_eligibility__select__owner on work.work_eligibility for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy brief_queue_counts__select__placed on work.brief_queue_counts for select to authenticated
  using (exists (select 1 from work.work_eligibility e where e.engagement_id = brief_queue_counts.engagement_id
                  and e.practitioner_id = (select app.practitioner_id()) and e.placement_status = 'active'));
create policy brief_queue_counts__select__staff on work.brief_queue_counts for select to authenticated
  using ((select app.staff_can('work:read', lab_org_id)));

-- =========================================================================================================
-- Classification (00 §14)
-- =========================================================================================================
select platform.tag_columns('work.briefs', 'tenant:confidential', '{"practitioner_id":"pii:indirect","created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('work.brief_drafts', 'pii:indirect', '{"id":"internal","lab_org_id":"tenant:confidential","brief_id":"internal"}');
select platform.tag_columns('work.brief_draft_answers', 'pii:indirect', '{"id":"internal","brief_draft_id":"internal","brief_id":"internal","value":"tenant:confidential"}');
select platform.tag_columns('work.work_sessions', 'pii:indirect', '{"id":"internal","lab_org_id":"tenant:confidential"}');
select platform.tag_columns('work.work_log_notes', 'pii:indirect', '{"id":"internal","salt":"internal"}');
select platform.tag_columns('work.work_log_events', 'pii:indirect', '{"id":"internal","lab_org_id":"tenant:confidential","session_id":"internal"}');
select platform.tag_columns('work.submissions', 'tenant:confidential', '{"practitioner_id":"pii:indirect","recorded_by":"pii:indirect"}');
select platform.tag_columns('work.submission_payloads', 'tenant:confidential', '{"answers":"tenant:confidential"}');
select platform.tag_columns('work.work_process_events', 'pii:indirect', '{"id":"internal","lab_org_id":"tenant:confidential"}');
select platform.tag_columns('work.time_corrections', 'pii:indirect', '{"id":"internal","lab_org_id":"tenant:confidential","decided_by":"internal"}');
select platform.tag_columns('work.problem_reports', 'internal',
  '{"reporter_practitioner_id":"pii:indirect","description":"pii:indirect","anchor":"tenant:confidential","lab_org_id":"tenant:confidential"}');
select platform.tag_columns('work.skips', 'pii:indirect', '{"id":"internal","lab_org_id":"tenant:confidential"}');
select platform.tag_columns('work.training_progress', 'pii:indirect', '{"id":"internal","lab_org_id":"tenant:confidential"}');
select platform.tag_columns('work.work_eligibility', 'pii:indirect', '{"id":"internal","lab_org_id":"tenant:confidential"}');
select platform.tag_columns('work.brief_queue_counts', 'tenant:confidential');

select platform.apply_schema_ownership('work');

revoke all on function work.briefs_purpose_allowed() from public;
revoke all on function work.briefs_pin_immutable() from public;
revoke all on function work.briefs_transition_guard() from public;
revoke all on function work.brief_draft_answers_rev_guard() from public;
revoke all on function work.work_sessions_time_never_decreases() from public;
revoke all on function work.brief_session_consistency() from public;
revoke all on function work.work_log_events_sequence() from public;
revoke all on function work.submissions_guard() from public;
revoke all on function work.submission_payloads_hash_matches() from public;
revoke all on function work.submissions_payload_present() from public;
revoke all on function work.time_corrections_guard() from public;
revoke all on function work.problem_reports_guard() from public;
revoke all on function work.training_progress_guard() from public;
revoke all on function work.append_work_log_event(jsonb) from public;
revoke all on function work.insert_submission(jsonb) from public;
grant execute on function work.append_work_log_event(jsonb), work.insert_submission(jsonb) to writer_work;
