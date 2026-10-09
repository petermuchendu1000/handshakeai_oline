-- module: labs
-- class: expand
-- forward-fix: Standard versions, releases and approvals are never edited by a migration; a faulty guard is replaced with `create or replace` in a later expand migration.
--
-- 13 Lab Accounts & Engagements, part 2 of 4: Standards under Rule Lock (C3): Standards, versions (immutable from
-- in_review/scheduled for every role), clauses, clause comments, both-side approvals bound to the content hash,
-- releases (grace, two-person, Legal for safety_urgent, withdrawable only before effect), training modules (C1)
-- and workflow versions (C10). Sources: 13 §2.2, §3.8–§3.12, §4.6, §4.7, §4.11, §4.12, §6.2, §10.1 (L1–L6,
-- L22, L23); 31 §8.2 M6; 35 R-011, R-029, R-086.

-- ---------------------------------------------------------------------------------------------------------
-- labs.standards
-- ---------------------------------------------------------------------------------------------------------
create table labs.standards (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  title text not null,
  slug text not null,
  field_id uuid not null,
  live_version_id uuid,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_standards primary key (id),
  constraint uq_standards__lab_org_id_id unique (lab_org_id, id),
  constraint uq_standards__project_slug unique (project_id, slug),
  constraint fk_standards__project foreign key (lab_org_id, project_id) references labs.projects (lab_org_id, id),
  constraint ck_standards__title check (char_length(title) between 1 and 200),
  constraint ck_standards__slug check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 120),
  constraint ck_standards__status check (status in ('active','retired'))
);
comment on table labs.standards is 'Standard (the lab''s recipe) (13 §2.2, §3.8). class:mutable; scope:tenant; retention:operational';
create trigger standards__set_audit_columns before insert or update on labs.standards
  for each row execute function platform.set_audit_columns();

-- The slug is immutable once a version has been live (13 §2.2); the tenant and project never change.
create function labs.standards_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'LABS.STANDARD_IN_USE: Standards are never deleted' using errcode = 'restrict_violation';
  end if;
  if (new.lab_org_id, new.project_id) is distinct from (old.lab_org_id, old.project_id)
     or (old.live_version_id is not null and new.slug <> old.slug) then
    raise exception 'LABS.STANDARD_IMMUTABLE: tenant, project and (after first live) slug never change' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger standards__slug_immutable before update or delete on labs.standards
  for each row execute function labs.standards_guard();

-- ---------------------------------------------------------------------------------------------------------
-- labs.standard_versions (versioned document; Rule Lock L1)
-- ---------------------------------------------------------------------------------------------------------
create table labs.standard_versions (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  standard_id uuid not null,
  version_no int not null,
  version_label text not null,
  status text not null default 'draft',
  based_on_version_id uuid,
  scoring_scheme jsonb not null,
  scoring_scheme_schema_version int not null default 1,
  proposed_change_type text,
  change_summary text,
  content_sha256 char(64),
  submitted_at timestamptz,
  submitted_by uuid,
  author_actor_kind text not null,
  scheduled_at timestamptz,
  effective_at timestamptz,
  superseded_at timestamptz,
  superseded_by_version_id uuid,
  content_deleted_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_standard_versions primary key (id),
  constraint uq_standard_versions__lab_org_id_id unique (lab_org_id, id),
  constraint uq_standard_versions__standard_version_no unique (standard_id, version_no),
  constraint uq_standard_versions__standard_version_label unique (standard_id, version_label),
  constraint fk_standard_versions__standard foreign key (lab_org_id, standard_id) references labs.standards (lab_org_id, id),
  constraint fk_standard_versions__based_on foreign key (lab_org_id, based_on_version_id) references labs.standard_versions (lab_org_id, id),
  constraint fk_standard_versions__superseded_by foreign key (lab_org_id, superseded_by_version_id) references labs.standard_versions (lab_org_id, id),
  constraint ck_standard_versions__version_no check (version_no >= 1),
  constraint ck_standard_versions__version_label check (version_label ~ '^[0-9]+\.[0-9]+$'),
  constraint ck_standard_versions__status check (status in ('draft','in_review','scheduled','live','superseded','withdrawn')),
  constraint ck_standard_versions__scoring_scheme check (jsonb_typeof(scoring_scheme) = 'object'),
  constraint ck_standard_versions__proposed_change_type check (proposed_change_type in ('initial','clarification','criterion_change',
    'threshold_change','scope_change','safety_urgent')),
  constraint ck_standard_versions__change_summary check (change_summary is null or char_length(change_summary) <= 2000),
  -- The hash is set at submit and cleared on return to draft.
  constraint ck_standard_versions__content_sha256 check ((content_sha256 is null or content_sha256 ~ '^[0-9a-f]{64}$')
    and ((status = 'draft') = (content_sha256 is null))),
  constraint ck_standard_versions__submitted check (status = 'draft' or (submitted_at is not null)),
  constraint ck_standard_versions__author_actor_kind check (author_actor_kind in ('lab_member','staff','practitioner')),
  constraint ck_standard_versions__scheduled check (status in ('draft','in_review') or (scheduled_at is not null and effective_at is not null)),
  constraint ck_standard_versions__superseded check ((status = 'superseded') = (superseded_at is not null))
);
create unique index uq_standard_versions__one_live on labs.standard_versions (standard_id) where status = 'live';
create unique index uq_standard_versions__one_open on labs.standard_versions (standard_id) where status in ('draft','in_review');
create unique index uq_standard_versions__one_scheduled on labs.standard_versions (standard_id) where status = 'scheduled';
comment on table labs.standard_versions is 'Standard version (13 §2.2, §3.9). class:versioned_document (immutable from in_review: only status and the release dates move along 13 §3.9, trigger standard_versions__immutable_after_review; content_deleted_at by app_retention); scope:tenant content; retention:tenant_content';

alter table labs.standards add constraint fk_standards__live_version foreign key (lab_org_id, live_version_id)
  references labs.standard_versions (lab_org_id, id) deferrable initially deferred;

-- C3 Rule Lock (L1) for every role, including migrations and service paths: a draft is editable; from in_review
-- the content is frozen (approvals bind to its hash) and only these moves are allowed:
--   draft -> in_review (submit: sets the hash), in_review -> draft (changes requested: hash and submission cleared),
--   in_review -> scheduled (scheduled_at, effective_at), scheduled -> live (effective_at), scheduled -> withdrawn,
--   live -> superseded (superseded_at, superseded_by_version_id).
-- `content_deleted_at` is set once, by app_retention only, after retention. Versions are never deleted.
create function labs.standard_versions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_allowed text[] := array['status','updated_at','updated_by'];
begin
  if tg_op = 'DELETE' then
    raise exception 'LABS.STANDARD_VERSION_IMMUTABLE: Standard versions are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'LABS.STANDARD_VERSION_IMMUTABLE: a version starts as a draft' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if new.content_deleted_at is distinct from old.content_deleted_at then
    if app.calling_role() <> 'app_retention' or old.content_deleted_at is not null or old.status = 'draft' then
      raise exception 'LABS.STANDARD_VERSION_IMMUTABLE: content_deleted_at is set once by retention' using errcode = 'restrict_violation';
    end if;
    v_allowed := v_allowed || 'content_deleted_at'::text;
  end if;
  if old.status = 'draft' and new.status in ('draft','in_review') then
    return new;
  end if;
  if new.status = old.status then
    null;
  elsif (old.status, new.status) = ('in_review','draft') then
    v_allowed := v_allowed || array['content_sha256','submitted_at','submitted_by'];
  elsif (old.status, new.status) = ('in_review','scheduled') then
    v_allowed := v_allowed || array['scheduled_at','effective_at'];
  elsif (old.status, new.status) = ('scheduled','live') then
    v_allowed := v_allowed || array['effective_at'];
  elsif (old.status, new.status) = ('scheduled','withdrawn') then
    null;
  elsif (old.status, new.status) = ('live','superseded') then
    v_allowed := v_allowed || array['superseded_at','superseded_by_version_id'];
  else
    raise exception 'LABS.STANDARD_VERSION_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if (pg_catalog.to_jsonb(new) - v_allowed) is distinct from (pg_catalog.to_jsonb(old) - v_allowed) then
    raise exception 'LABS.STANDARD_VERSION_IMMUTABLE: version % is %', old.version_label, old.status
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger standard_versions__immutable_after_review before insert or update or delete on labs.standard_versions
  for each row execute function labs.standard_versions_guard();
create trigger standard_versions__set_audit_columns before insert or update on labs.standard_versions
  for each row execute function labs.set_document_audit_columns();
create trigger standard_versions__no_truncate before truncate on labs.standard_versions
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- labs.standard_clauses (part of the versioned document)
-- ---------------------------------------------------------------------------------------------------------
create table labs.standard_clauses (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  standard_version_id uuid not null,
  clause_key text not null,
  number text not null,
  parent_clause_id uuid,
  kind text not null,
  title text not null,
  body jsonb not null,
  body_schema_version int not null default 1,
  applies_to_brief_types text[] not null default '{}',
  sort_order int not null,
  body_sha256 char(64) not null,
  change_marker text not null default 'added',
  draft_revision int not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_standard_clauses primary key (id),
  constraint uq_standard_clauses__lab_org_id_id unique (lab_org_id, id),
  constraint uq_standard_clauses__version_key unique (standard_version_id, clause_key),
  constraint uq_standard_clauses__version_number unique (standard_version_id, number),
  constraint fk_standard_clauses__standard_version foreign key (lab_org_id, standard_version_id) references labs.standard_versions (lab_org_id, id),
  constraint fk_standard_clauses__parent foreign key (lab_org_id, parent_clause_id) references labs.standard_clauses (lab_org_id, id),
  constraint ck_standard_clauses__clause_key check (clause_key ~ '^[a-z0-9][a-z0-9_.-]{0,80}$'),
  constraint ck_standard_clauses__number check (char_length(number) between 1 and 20),
  constraint ck_standard_clauses__kind check (kind in ('purpose','definition','criterion','scoring_scale','edge_case','example','prohibited')),
  constraint ck_standard_clauses__title check (char_length(title) between 1 and 300),
  constraint ck_standard_clauses__body check (jsonb_typeof(body) = 'object'),
  constraint ck_standard_clauses__body_sha256 check (body_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_standard_clauses__change_marker check (change_marker in ('unchanged','added','modified')),
  constraint ck_standard_clauses__draft_revision check (draft_revision >= 0)
);
create index ix_standard_clauses__standard_version_id__sort_order on labs.standard_clauses (standard_version_id, sort_order);
comment on table labs.standard_clauses is 'Clauses of a Standard version (13 §2.2). class:versioned_document (changes only while the version is a draft, trigger standard_clauses__parent_mutable); scope:tenant content, engaged practitioners; retention:tenant_content';
create trigger standard_clauses__set_audit_columns before insert or update on labs.standard_clauses
  for each row execute function labs.set_document_audit_columns();

-- L1: clauses change only while their version is a draft; after retention app_retention redacts body and title.
create function labs.standard_clauses_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
  v_deleted timestamptz;
begin
  select v.status, v.content_deleted_at into v_status, v_deleted from labs.standard_versions v
   where v.id = case when tg_op = 'DELETE' then old.standard_version_id else new.standard_version_id end;
  if tg_op = 'UPDATE' and new.standard_version_id <> old.standard_version_id then
    raise exception 'LABS.STANDARD_VERSION_IMMUTABLE: a clause never moves between versions' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'UPDATE' and app.calling_role() = 'app_retention' and v_deleted is not null
     and (pg_catalog.to_jsonb(new) - array['body','title','updated_at','updated_by'])
         is not distinct from (pg_catalog.to_jsonb(old) - array['body','title','updated_at','updated_by']) then
    return new;
  end if;
  if v_status is distinct from 'draft' then
    raise exception 'LABS.STANDARD_VERSION_IMMUTABLE: clauses change only in a draft version (version is %)', v_status
      using errcode = 'restrict_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
create trigger standard_clauses__parent_mutable before insert or update or delete on labs.standard_clauses
  for each row execute function labs.standard_clauses_guard();
create trigger standard_clauses__no_truncate before truncate on labs.standard_clauses
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- labs.standard_clause_comments (only the resolution columns change)
-- ---------------------------------------------------------------------------------------------------------
create table labs.standard_clause_comments (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  standard_id uuid not null,
  standard_version_id uuid not null,
  clause_key text,
  parent_comment_id uuid,
  kind text not null,
  source_lab_issue_id uuid,
  author_user_id uuid,
  author_actor_kind text not null,
  body text not null,
  resolved_at timestamptz,
  resolved_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_standard_clause_comments primary key (id),
  constraint uq_standard_clause_comments__lab_org_id_id unique (lab_org_id, id),
  constraint fk_standard_clause_comments__standard foreign key (lab_org_id, standard_id) references labs.standards (lab_org_id, id),
  constraint fk_standard_clause_comments__standard_version foreign key (lab_org_id, standard_version_id) references labs.standard_versions (lab_org_id, id),
  constraint fk_standard_clause_comments__parent foreign key (lab_org_id, parent_comment_id) references labs.standard_clause_comments (lab_org_id, id),
  constraint ck_standard_clause_comments__clause_key check (clause_key is null or clause_key ~ '^[a-z0-9][a-z0-9_.-]{0,80}$'),
  constraint ck_standard_clause_comments__kind check (kind in ('comment','suggestion','clarification_request')),
  constraint ck_standard_clause_comments__author check (author_actor_kind in ('lab_member','staff','practitioner','system')
    and ((author_actor_kind = 'system') = (author_user_id is null))),
  constraint ck_standard_clause_comments__body check (char_length(body) between 1 and 5000),
  constraint ck_standard_clause_comments__resolved check ((resolved_at is null) = (resolved_by is null))
);
create index ix_standard_clause_comments__version__clause_key on labs.standard_clause_comments (standard_version_id, clause_key);
create unique index uq_standard_clause_comments__source_lab_issue on labs.standard_clause_comments (source_lab_issue_id)
  where source_lab_issue_id is not null;
comment on table labs.standard_clause_comments is 'Clause comments, suggestions and clarification requests (13 §2.2). class:mutable (only resolution columns change); scope:tenant content; retention:tenant_content';
create trigger standard_clause_comments__set_audit_columns before insert or update on labs.standard_clause_comments
  for each row execute function platform.set_audit_columns();
create trigger standard_clause_comments__only_resolution_mutable before update or delete on labs.standard_clause_comments
  for each row execute function labs.forbid_column_changes('LABS.COMMENT_IMMUTABLE', 'resolved_at', 'resolved_by');

-- ---------------------------------------------------------------------------------------------------------
-- labs.standard_version_approvals (append-only; D-44; L4)
-- ---------------------------------------------------------------------------------------------------------
create table labs.standard_version_approvals (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  standard_version_id uuid not null,
  approver_user_id uuid not null,
  approver_side text not null,
  approver_role text not null,
  decision text not null,
  content_sha256 char(64) not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_standard_version_approvals primary key (id),
  constraint uq_standard_version_approvals__lab_org_id_id unique (lab_org_id, id),
  constraint uq_standard_version_approvals__once unique (standard_version_id, approver_user_id, content_sha256, decision),
  constraint fk_standard_version_approvals__standard_version foreign key (lab_org_id, standard_version_id) references labs.standard_versions (lab_org_id, id),
  constraint ck_standard_version_approvals__approver_side check (approver_side in ('lab','platform','legal')),
  constraint ck_standard_version_approvals__approver_role check (approver_role in ('lab_researcher','lab_admin','qa_lead','standards_author','legal_approver')),
  constraint ck_standard_version_approvals__side_role check ((approver_side = 'lab' and approver_role in ('lab_researcher','lab_admin'))
    or (approver_side = 'platform' and approver_role in ('qa_lead','standards_author'))
    or (approver_side = 'legal' and approver_role = 'legal_approver')),
  constraint ck_standard_version_approvals__decision check (decision in ('approved','changes_requested')),
  constraint ck_standard_version_approvals__content_sha256 check (content_sha256 ~ '^[0-9a-f]{64}$')
);
comment on table labs.standard_version_approvals is 'Both-side approvals bound to the content hash (13 §2.2, D-44). class:append_only; scope:tenant; retention:tenant_content (metadata kept)';
create trigger standard_version_approvals__append_only before update or delete on labs.standard_version_approvals
  for each row execute function platform.forbid_mutation();
create trigger standard_version_approvals__no_truncate before truncate on labs.standard_version_approvals
  for each statement execute function platform.forbid_mutation();

-- L4: an approval is recorded only for a version in review and only over its current hash (LABS.APPROVAL_HASH_STALE).
create function labs.standard_version_approvals_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_version labs.standard_versions;
begin
  select * into v_version from labs.standard_versions v where v.id = new.standard_version_id and v.lab_org_id = new.lab_org_id;
  if v_version.status is distinct from 'in_review' or v_version.content_sha256 is distinct from new.content_sha256 then
    raise exception 'LABS.APPROVAL_HASH_STALE: approvals bind to the current hash of a version in review' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger standard_version_approvals__hash_current before insert on labs.standard_version_approvals
  for each row execute function labs.standard_version_approvals_guard();

-- ---------------------------------------------------------------------------------------------------------
-- labs.training_modules (versioned document; C1, L23)
-- ---------------------------------------------------------------------------------------------------------
create table labs.training_modules (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  standard_version_id uuid not null,
  kind text not null,
  version_no int not null,
  title text not null,
  lessons jsonb not null,
  knowledge_check jsonb not null,
  content_schema_version int not null default 1,
  estimate_min_seconds int not null,
  estimate_max_seconds int not null,
  cap_seconds int not null,
  is_required boolean not null default true,
  status text not null default 'draft',
  content_sha256 char(64),
  published_at timestamptz,
  published_by uuid,
  retired_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_training_modules primary key (id),
  constraint uq_training_modules__lab_org_id_id unique (lab_org_id, id),
  constraint uq_training_modules__version unique (standard_version_id, kind, version_no),
  constraint fk_training_modules__standard_version foreign key (lab_org_id, standard_version_id) references labs.standard_versions (lab_org_id, id),
  constraint ck_training_modules__kind check (kind in ('onboarding','refresher')),
  constraint ck_training_modules__version_no check (version_no >= 1),
  constraint ck_training_modules__title check (char_length(title) between 1 and 200),
  constraint ck_training_modules__lessons check (jsonb_typeof(lessons) in ('array','object')),
  constraint ck_training_modules__knowledge_check check (jsonb_typeof(knowledge_check) in ('array','object')),
  -- C1: always a paid estimate range and an overrun cap; there is no unpaid option.
  constraint ck_training_modules__estimate check (estimate_min_seconds > 0 and estimate_max_seconds >= estimate_min_seconds
    and cap_seconds >= estimate_max_seconds),
  constraint ck_training_modules__status check (status in ('draft','published','retired')),
  constraint ck_training_modules__published check (status = 'draft'
    or (content_sha256 is not null and published_at is not null and published_by is not null)),
  constraint ck_training_modules__content_sha256 check (content_sha256 is null or content_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_training_modules__retired check ((status = 'retired') = (retired_at is not null))
);
comment on table labs.training_modules is 'Paid training module per Standard version (13 §2.2, §3.11). class:versioned_document (immutable from published); scope:tenant content, engaged practitioners; retention:tenant_content';

create function labs.training_modules_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_version_status text;
begin
  if tg_op = 'DELETE' then
    raise exception 'LABS.TRAINING_MODULE_IMMUTABLE: training modules are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'LABS.TRAINING_MODULE_IMMUTABLE: a module starts as a draft' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if old.status = 'draft' then
    if new.status = 'published' then
      select v.status into v_version_status from labs.standard_versions v where v.id = new.standard_version_id;
      if v_version_status in ('withdrawn','superseded') then
        raise exception 'LABS.TRAINING_MODULE_VERSION_CLOSED: the taught version is %', v_version_status using errcode = 'P0001';
      end if;
    elsif new.status <> 'draft' then
      raise exception 'LABS.TRAINING_MODULE_TRANSITION_INVALID: draft -> %', new.status using errcode = 'P0001';
    end if;
    return new;
  end if;
  if not (new.status = old.status or (old.status = 'published' and new.status = 'retired'))
     or (pg_catalog.to_jsonb(new) - array['status','retired_at','updated_at','updated_by'])
        is distinct from (pg_catalog.to_jsonb(old) - array['status','retired_at','updated_at','updated_by']) then
    raise exception 'LABS.TRAINING_MODULE_IMMUTABLE: module % is %', old.title, old.status using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger training_modules__immutable_after_publish before insert or update or delete on labs.training_modules
  for each row execute function labs.training_modules_guard();
create trigger training_modules__set_audit_columns before insert or update on labs.training_modules
  for each row execute function labs.set_document_audit_columns();
create trigger training_modules__no_truncate before truncate on labs.training_modules
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- labs.standard_releases (immutable after insert except status and withdrawal; C3 L2, L5, L6)
-- [decided in build] `ck_standard_releases__grace_minimum` is the database's last line for L2: effective_at is at
-- least `min_grace_days_applied` calendar days after publication (business-day grace is at least as long; the
-- domain applies the business-day rule from `C3.min_grace_days.<change_type>`).
-- ---------------------------------------------------------------------------------------------------------
create table labs.standard_releases (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  standard_id uuid not null,
  standard_version_id uuid not null,
  previous_version_id uuid,
  change_type text not null,
  reason_for_practitioners text not null,
  published_at timestamptz not null,
  effective_at timestamptz not null,
  grace_ends_at timestamptz not null,
  min_grace_parameter_key text not null,
  min_grace_days_applied int not null,
  grandfathering_rule text not null default 'pinned_version',
  requires_retraining boolean not null default false,
  refresher_training_module_id uuid,
  recalibration_requested boolean not null default false,
  gold_set_impact text not null default 'none',
  affected_engagement_ids uuid[] not null default '{}',
  in_flight_brief_count int not null default 0,
  published_by_user_id uuid not null,
  second_approver_user_id uuid,
  legal_approver_user_id uuid,
  decision_record_id uuid not null,
  sla_clock_id uuid,
  status text not null default 'published',
  withdrawn_at timestamptz,
  withdrawal_reason text,
  withdrawal_decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_standard_releases primary key (id),
  constraint uq_standard_releases__lab_org_id_id unique (lab_org_id, id),
  constraint uq_standard_releases__standard_version_id unique (standard_version_id),
  constraint fk_standard_releases__standard foreign key (lab_org_id, standard_id) references labs.standards (lab_org_id, id),
  constraint fk_standard_releases__standard_version foreign key (lab_org_id, standard_version_id) references labs.standard_versions (lab_org_id, id),
  constraint fk_standard_releases__previous_version foreign key (lab_org_id, previous_version_id) references labs.standard_versions (lab_org_id, id),
  constraint fk_standard_releases__refresher foreign key (lab_org_id, refresher_training_module_id) references labs.training_modules (lab_org_id, id),
  constraint fk_standard_releases__sla_clock_id foreign key (sla_clock_id) references platform.sla_clocks (id),
  constraint ck_standard_releases__change_type check (change_type in ('initial','clarification','criterion_change','threshold_change',
    'scope_change','safety_urgent')),
  constraint ck_standard_releases__reason check (char_length(reason_for_practitioners) between 1 and 2000),
  constraint ck_standard_releases__dates check (effective_at >= published_at and grace_ends_at >= effective_at),
  constraint ck_standard_releases__min_grace_parameter_key check (min_grace_parameter_key ~ '^C3\.min_grace_days\.[a-z_]+$'),
  constraint ck_standard_releases__min_grace_days_applied check (min_grace_days_applied >= 0),
  constraint ck_standard_releases__grace_minimum check (effective_at >= published_at + make_interval(days => min_grace_days_applied)),
  constraint ck_standard_releases__grandfathering check (grandfathering_rule = 'pinned_version'),
  constraint ck_standard_releases__retraining check (not requires_retraining or refresher_training_module_id is not null),
  constraint ck_standard_releases__gold_set_impact check (gold_set_impact in ('none','update_required')),
  constraint ck_standard_releases__in_flight check (in_flight_brief_count >= 0),
  -- 13 §6.1 separation of duties: two people (one for an `initial` release with no practitioners); a third, Legal,
  -- distinct from both for safety_urgent.
  constraint ck_standard_releases__two_person check ((second_approver_user_id is null and change_type = 'initial')
    or (second_approver_user_id is not null and second_approver_user_id <> published_by_user_id)),
  constraint ck_standard_releases__legal check ((change_type <> 'safety_urgent' or legal_approver_user_id is not null)
    and (legal_approver_user_id is null or (legal_approver_user_id <> published_by_user_id
         and legal_approver_user_id is distinct from second_approver_user_id))),
  constraint ck_standard_releases__status check (status in ('published','effective','withdrawn')),
  constraint ck_standard_releases__withdrawal_reason check (withdrawal_reason is null or char_length(withdrawal_reason) <= 2000),
  constraint ck_standard_releases__withdrawn check ((status = 'withdrawn')
    = (withdrawn_at is not null and withdrawal_reason is not null and withdrawal_decision_record_id is not null))
);
create index ix_standard_releases__status__effective_at on labs.standard_releases (status, effective_at);
comment on table labs.standard_releases is 'Standard release under Rule Lock (13 §2.2, §3.10). class:versioned_document (immutable after insert except status and withdrawal, trigger standard_releases__status_only); scope:tenant, engaged practitioners (reason and dates); retention:operational';

-- L5 (C1): a retraining release cites a published refresher for the new version. L6: withdrawal only before
-- effect; effective and withdrawn are terminal. Releases are never deleted.
create function labs.standard_releases_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_module labs.training_modules;
begin
  if tg_op = 'DELETE' then
    raise exception 'LABS.RELEASE_IMMUTABLE: releases are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'published' then
      raise exception 'LABS.RELEASE_TRANSITION_INVALID: a release starts published' using errcode = 'P0001';
    end if;
    if new.requires_retraining then
      select * into v_module from labs.training_modules m
       where m.id = new.refresher_training_module_id and m.lab_org_id = new.lab_org_id;
      if v_module.status is distinct from 'published' or v_module.kind <> 'refresher'
         or v_module.standard_version_id <> new.standard_version_id then
        raise exception 'LABS.RETRAINING_MODULE_MISSING: a published refresher for the new version is required' using errcode = 'P0001';
      end if;
    end if;
    return new;
  end if;
  if new.status = old.status then
    null;
  elsif (old.status, new.status) = ('published','effective') then
    null;
  elsif (old.status, new.status) = ('published','withdrawn') then
    if pg_catalog.now() >= old.effective_at then
      raise exception 'LABS.RELEASE_ALREADY_EFFECTIVE: a release is withdrawable only before %', old.effective_at using errcode = 'P0001';
    end if;
  else
    raise exception 'LABS.RELEASE_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if (pg_catalog.to_jsonb(new) - array['status','withdrawn_at','withdrawal_reason','withdrawal_decision_record_id','updated_at','updated_by'])
     is distinct from
     (pg_catalog.to_jsonb(old) - array['status','withdrawn_at','withdrawal_reason','withdrawal_decision_record_id','updated_at','updated_by']) then
    raise exception 'LABS.RELEASE_IMMUTABLE: only status and withdrawal facts change' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger standard_releases__status_only before insert or update or delete on labs.standard_releases
  for each row execute function labs.standard_releases_guard();
create trigger standard_releases__set_audit_columns before insert or update on labs.standard_releases
  for each row execute function labs.set_document_audit_columns();
create trigger standard_releases__no_truncate before truncate on labs.standard_releases
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- labs.workflows and labs.workflow_versions (C10, L22)
-- ---------------------------------------------------------------------------------------------------------
create table labs.workflows (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  active_version_id uuid,
  is_platform_default boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_workflows primary key (id),
  constraint uq_workflows__lab_org_id_id unique (lab_org_id, id),
  constraint uq_workflows__project_id unique (project_id),
  constraint fk_workflows__project foreign key (lab_org_id, project_id) references labs.projects (lab_org_id, id)
);
comment on table labs.workflows is 'Review workflow per project (13 §2.2). class:mutable; scope:tenant; retention:operational';
create trigger workflows__set_audit_columns before insert or update on labs.workflows
  for each row execute function platform.set_audit_columns();

create table labs.workflow_versions (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  workflow_id uuid not null,
  version_no int not null,
  status text not null default 'draft',
  graph jsonb not null,
  graph_schema_version int not null default 1,
  sample_rate_bps int not null,
  rework_cap_rounds int not null,
  dual_authoring_bps int not null default 0,
  blind_first boolean not null default true,
  is_valid boolean not null,
  validation_errors jsonb not null default '[]',
  change_note text,
  content_sha256 char(64) not null,
  activated_at timestamptz,
  activated_by uuid,
  decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_workflow_versions primary key (id),
  constraint uq_workflow_versions__lab_org_id_id unique (lab_org_id, id),
  constraint uq_workflow_versions__workflow_version_no unique (workflow_id, version_no),
  constraint fk_workflow_versions__workflow foreign key (lab_org_id, workflow_id) references labs.workflows (lab_org_id, id),
  constraint ck_workflow_versions__version_no check (version_no >= 1),
  constraint ck_workflow_versions__status check (status in ('draft','active','superseded')),
  constraint ck_workflow_versions__graph check (jsonb_typeof(graph) = 'object'),
  constraint ck_workflow_versions__sample_rate_bps check (sample_rate_bps between 1000 and 10000),
  constraint ck_workflow_versions__rework_cap_rounds check (rework_cap_rounds >= 1),
  constraint ck_workflow_versions__dual_authoring_bps check (dual_authoring_bps between 0 and 10000),
  constraint ck_workflow_versions__validation_errors check (jsonb_typeof(validation_errors) = 'array'),
  constraint ck_workflow_versions__change_note check (change_note is null or char_length(change_note) <= 2000),
  constraint ck_workflow_versions__content_sha256 check (content_sha256 ~ '^[0-9a-f]{64}$'),
  -- L22: only a valid version is ever activated.
  constraint ck_workflow_versions__activated check (status = 'draft' or (is_valid and activated_at is not null and activated_by is not null))
);
create unique index uq_workflow_versions__one_active on labs.workflow_versions (workflow_id) where status = 'active';
comment on table labs.workflow_versions is 'Workflow version (13 §2.2, §3.12). class:versioned_document (mutable while draft; active -> superseded only); scope:tenant; retention:operational';

alter table labs.workflows add constraint fk_workflows__active_version foreign key (lab_org_id, active_version_id)
  references labs.workflow_versions (lab_org_id, id) deferrable initially deferred;

-- Draft editable; draft -> active (a DR is required when the project is in pilot or production, 13 §2.2);
-- active -> superseded; nothing else. The system seed may insert the default version directly as active.
create function labs.workflow_versions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_phase text;
begin
  if tg_op = 'DELETE' then
    raise exception 'LABS.WORKFLOW_IMMUTABLE: workflow versions are never deleted' using errcode = 'restrict_violation';
  end if;
  if new.status = 'active' and (tg_op = 'INSERT' or old.status = 'draft') then
    select p.phase into v_phase from labs.workflows w join labs.projects p on p.id = w.project_id and p.lab_org_id = w.lab_org_id
     where w.id = new.workflow_id;
    if v_phase in ('pilot','production') and new.decision_record_id is null then
      raise exception 'LABS.WORKFLOW_CHANGE_REQUIRES_DR: activation during % needs a decision record', v_phase using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'INSERT' then
    if new.status = 'superseded' then
      raise exception 'LABS.WORKFLOW_TRANSITION_INVALID: a version starts as draft or active' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if old.status = 'draft' then
    if new.status not in ('draft','active') then
      raise exception 'LABS.WORKFLOW_TRANSITION_INVALID: draft -> %', new.status using errcode = 'P0001';
    end if;
    return new;
  end if;
  if not (new.status = old.status or (old.status = 'active' and new.status = 'superseded'))
     or (pg_catalog.to_jsonb(new) - array['status','updated_at','updated_by'])
        is distinct from (pg_catalog.to_jsonb(old) - array['status','updated_at','updated_by']) then
    raise exception 'LABS.WORKFLOW_IMMUTABLE: version % is %', old.version_no, old.status using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger workflow_versions__immutable_after_activation before insert or update or delete on labs.workflow_versions
  for each row execute function labs.workflow_versions_guard();
create trigger workflow_versions__set_audit_columns before insert or update on labs.workflow_versions
  for each row execute function labs.set_document_audit_columns();
create trigger workflow_versions__no_truncate before truncate on labs.workflow_versions
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- RLS (13 §6.2): metadata to `projects:read`; content (versions, clauses, comments) to `standards:read`; staff
-- content through a staff `standards:read` grant ([decided in build] 13 says staff `content:read`, which 23 uses for
-- consents and legal acceptances; see the iam seed); engaged practitioners through app.can_read_standard (35 R-086).
-- ---------------------------------------------------------------------------------------------------------
alter table labs.standards enable row level security;
alter table labs.standards force row level security;
alter table labs.standard_versions enable row level security;
alter table labs.standard_versions force row level security;
alter table labs.standard_clauses enable row level security;
alter table labs.standard_clauses force row level security;
alter table labs.standard_clause_comments enable row level security;
alter table labs.standard_clause_comments force row level security;
alter table labs.standard_version_approvals enable row level security;
alter table labs.standard_version_approvals force row level security;
alter table labs.training_modules enable row level security;
alter table labs.training_modules force row level security;
alter table labs.standard_releases enable row level security;
alter table labs.standard_releases force row level security;
alter table labs.workflows enable row level security;
alter table labs.workflows force row level security;
alter table labs.workflow_versions enable row level security;
alter table labs.workflow_versions force row level security;

revoke all on labs.standards, labs.standard_versions, labs.standard_clauses, labs.standard_clause_comments,
  labs.standard_version_approvals, labs.training_modules, labs.standard_releases, labs.workflows, labs.workflow_versions
  from public, anon, authenticated, app_system, app_retention;

grant select on labs.standards, labs.standard_versions, labs.standard_clauses, labs.standard_clause_comments,
  labs.standard_version_approvals, labs.training_modules, labs.standard_releases, labs.workflows, labs.workflow_versions
  to authenticated, app_system, writer_labs;
grant insert, update on labs.standards, labs.standard_versions, labs.standard_clauses, labs.standard_clause_comments,
  labs.training_modules, labs.standard_releases, labs.workflows, labs.workflow_versions to writer_labs;
grant delete on labs.standard_clauses to writer_labs;
grant insert on labs.standard_version_approvals to writer_labs;
-- app.can_read_standard (owned by platform_owner) reads the Standard's tenant and project.
grant select on labs.standards to platform_owner;
-- Retention: content deletion date on versions and redaction of clause bodies (13 §7 schedule_content_deletion).
grant select (id, standard_version_id, lab_org_id), update (body, title, updated_at, updated_by) on labs.standard_clauses to app_retention;
grant select (id, lab_org_id, status, content_deleted_at), update (content_deleted_at, updated_at, updated_by) on labs.standard_versions to app_retention;

-- standards
create policy standards__select__tenant on labs.standards for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'projects:read', project_id)));
create policy standards__select__staff on labs.standards for select to authenticated
  using ((select app.staff_can('projects:read', lab_org_id)));
create policy standards__select__practitioner on labs.standards for select to authenticated
  using ((select app.can_read_standard(id)));
create policy standards__select__writer on labs.standards for select to writer_labs using (true);
create policy standards__insert__writer on labs.standards for insert to writer_labs with check (true);
create policy standards__update__writer on labs.standards for update to writer_labs using (true) with check (true);
create policy standards__select__system on labs.standards for select to app_system using (true);
create policy standards__select__kernel on labs.standards for select to platform_owner using (true);

-- standard_versions
create policy standard_versions__select__tenant_content on labs.standard_versions for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'standards:read',
           (select s.project_id from labs.standards s where s.id = standard_id and s.lab_org_id = standard_versions.lab_org_id))));
create policy standard_versions__select__staff_content on labs.standard_versions for select to authenticated
  using ((select app.staff_can('standards:read', lab_org_id)));
create policy standard_versions__select__practitioner on labs.standard_versions for select to authenticated
  using (status in ('scheduled','live','superseded') and (select app.can_read_standard(standard_id)));
create policy standard_versions__select__writer on labs.standard_versions for select to writer_labs using (true);
create policy standard_versions__insert__writer on labs.standard_versions for insert to writer_labs with check (true);
create policy standard_versions__update__writer on labs.standard_versions for update to writer_labs using (true) with check (true);
create policy standard_versions__select__system on labs.standard_versions for select to app_system using (true);
create policy standard_versions__select__retention on labs.standard_versions for select to app_retention using (status <> 'draft');
create policy standard_versions__update__retention on labs.standard_versions for update to app_retention
  using (status <> 'draft') with check (content_deleted_at is not null);

-- standard_clauses (recipe protection, 13 §6.2 sketch)
create policy standard_clauses__select__tenant_content on labs.standard_clauses for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'standards:read',
           (select s.project_id from labs.standard_versions v
              join labs.standards s on s.id = v.standard_id and s.lab_org_id = v.lab_org_id
             where v.id = standard_version_id))));
create policy standard_clauses__select__staff_content on labs.standard_clauses for select to authenticated
  using ((select app.staff_can('standards:read', lab_org_id)));
create policy standard_clauses__select__practitioner on labs.standard_clauses for select to authenticated
  using (exists (select 1 from labs.standard_versions v
                  where v.id = standard_version_id and v.status in ('scheduled','live','superseded')
                    and (select app.can_read_standard(v.standard_id))));
create policy standard_clauses__select__standards_author on labs.standard_clauses for select to authenticated
  using (exists (select 1 from labs.standard_versions v
                  where v.id = standard_version_id and (select app.is_standards_author_for(v.standard_id))));
create policy standard_clauses__select__writer on labs.standard_clauses for select to writer_labs using (true);
create policy standard_clauses__insert__writer on labs.standard_clauses for insert to writer_labs with check (true);
create policy standard_clauses__update__writer on labs.standard_clauses for update to writer_labs using (true) with check (true);
create policy standard_clauses__delete__writer on labs.standard_clauses for delete to writer_labs using (true);
create policy standard_clauses__select__system on labs.standard_clauses for select to app_system using (true);
create policy standard_clauses__select__retention on labs.standard_clauses for select to app_retention
  using (exists (select 1 from labs.standard_versions v where v.id = standard_version_id and v.content_deleted_at is not null));
create policy standard_clauses__update__retention on labs.standard_clauses for update to app_retention
  using (exists (select 1 from labs.standard_versions v where v.id = standard_version_id and v.content_deleted_at is not null))
  with check (true);

-- standard_clause_comments
create policy standard_clause_comments__select__tenant_content on labs.standard_clause_comments for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'standards:read',
           (select s.project_id from labs.standards s where s.id = standard_id and s.lab_org_id = standard_clause_comments.lab_org_id))));
create policy standard_clause_comments__select__staff_content on labs.standard_clause_comments for select to authenticated
  using ((select app.staff_can('standards:read', lab_org_id)));
create policy standard_clause_comments__select__standards_author on labs.standard_clause_comments for select to authenticated
  using ((select app.is_standards_author_for(standard_id)));
create policy standard_clause_comments__select__writer on labs.standard_clause_comments for select to writer_labs using (true);
create policy standard_clause_comments__insert__writer on labs.standard_clause_comments for insert to writer_labs with check (true);
create policy standard_clause_comments__update__writer on labs.standard_clause_comments for update to writer_labs using (true) with check (true);
create policy standard_clause_comments__select__system on labs.standard_clause_comments for select to app_system using (true);

-- standard_version_approvals (metadata)
create policy standard_version_approvals__select__tenant on labs.standard_version_approvals for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'projects:read',
           (select s.project_id from labs.standard_versions v
              join labs.standards s on s.id = v.standard_id and s.lab_org_id = v.lab_org_id
             where v.id = standard_version_id))));
create policy standard_version_approvals__select__staff on labs.standard_version_approvals for select to authenticated
  using ((select app.staff_can('projects:read', lab_org_id)));
create policy standard_version_approvals__select__writer on labs.standard_version_approvals for select to writer_labs using (true);
create policy standard_version_approvals__insert__writer on labs.standard_version_approvals for insert to writer_labs with check (true);
create policy standard_version_approvals__select__system on labs.standard_version_approvals for select to app_system using (true);

-- training_modules: engaged practitioners (published only) and staff content readers.
create policy training_modules__select__practitioner on labs.training_modules for select to authenticated
  using (status = 'published' and exists (select 1 from labs.standard_versions v where v.id = standard_version_id
                                            and (select app.can_read_standard(v.standard_id))));
create policy training_modules__select__staff on labs.training_modules for select to authenticated
  using ((select app.staff_can('standards:read', lab_org_id)));
create policy training_modules__select__writer on labs.training_modules for select to writer_labs using (true);
create policy training_modules__insert__writer on labs.training_modules for insert to writer_labs with check (true);
create policy training_modules__update__writer on labs.training_modules for update to writer_labs using (true) with check (true);
create policy training_modules__select__system on labs.training_modules for select to app_system using (true);

-- standard_releases
create policy standard_releases__select__tenant on labs.standard_releases for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'projects:read',
           (select s.project_id from labs.standards s where s.id = standard_id and s.lab_org_id = standard_releases.lab_org_id))));
create policy standard_releases__select__staff on labs.standard_releases for select to authenticated
  using ((select app.staff_can('projects:read', lab_org_id)));
create policy standard_releases__select__practitioner on labs.standard_releases for select to authenticated
  using ((select app.can_read_standard(standard_id)));
create policy standard_releases__select__writer on labs.standard_releases for select to writer_labs using (true);
create policy standard_releases__insert__writer on labs.standard_releases for insert to writer_labs with check (true);
create policy standard_releases__update__writer on labs.standard_releases for update to writer_labs using (true) with check (true);
create policy standard_releases__select__system on labs.standard_releases for select to app_system using (true);

-- workflows and versions
create policy workflows__select__tenant on labs.workflows for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'projects:read', project_id)));
create policy workflows__select__staff on labs.workflows for select to authenticated
  using ((select app.staff_can('projects:read', lab_org_id)));
create policy workflows__select__writer on labs.workflows for select to writer_labs using (true);
create policy workflows__insert__writer on labs.workflows for insert to writer_labs with check (true);
create policy workflows__update__writer on labs.workflows for update to writer_labs using (true) with check (true);
create policy workflows__select__system on labs.workflows for select to app_system using (true);
create policy workflow_versions__select__tenant on labs.workflow_versions for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'projects:read',
           (select w.project_id from labs.workflows w where w.id = workflow_id and w.lab_org_id = workflow_versions.lab_org_id))));
create policy workflow_versions__select__staff on labs.workflow_versions for select to authenticated
  using ((select app.staff_can('projects:read', lab_org_id)));
create policy workflow_versions__select__writer on labs.workflow_versions for select to writer_labs using (true);
create policy workflow_versions__insert__writer on labs.workflow_versions for insert to writer_labs with check (true);
create policy workflow_versions__update__writer on labs.workflow_versions for update to writer_labs using (true) with check (true);
create policy workflow_versions__select__system on labs.workflow_versions for select to app_system using (true);

-- ---------------------------------------------------------------------------------------------------------
-- PII classification (00 §14) and ownership
-- ---------------------------------------------------------------------------------------------------------
select platform.tag_columns('labs.standards', 'tenant:confidential', '{"id":"internal","lab_org_id":"internal","title":"internal"}');
select platform.tag_columns('labs.standard_versions', 'tenant:confidential', '{"id":"internal","lab_org_id":"internal"}');
select platform.tag_columns('labs.standard_clauses', 'tenant:confidential', '{"id":"internal","lab_org_id":"internal"}');
select platform.tag_columns('labs.standard_clause_comments', 'tenant:confidential', '{"author_user_id":"pii:indirect","body":"pii:indirect"}');
select platform.tag_columns('labs.standard_version_approvals', 'tenant:confidential', '{"approver_user_id":"pii:indirect"}');
select platform.tag_columns('labs.training_modules', 'tenant:confidential', '{"id":"internal","lab_org_id":"internal"}');
select platform.tag_columns('labs.standard_releases', 'tenant:confidential', '{"published_by_user_id":"pii:indirect",
  "second_approver_user_id":"pii:indirect","legal_approver_user_id":"pii:indirect"}');
select platform.tag_columns('labs.workflows', 'tenant:confidential', '{"id":"internal","lab_org_id":"internal"}');
select platform.tag_columns('labs.workflow_versions', 'tenant:confidential', '{"activated_by":"pii:indirect"}');

select platform.apply_schema_ownership('labs');

revoke all on function labs.standards_guard(), labs.standard_versions_guard(), labs.standard_clauses_guard(),
  labs.standard_version_approvals_guard(), labs.training_modules_guard(), labs.standard_releases_guard(),
  labs.workflow_versions_guard() from public;
