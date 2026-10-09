-- module: labs
-- class: expand
-- forward-fix: versioned and append-only rows are never edited by a migration; a faulty guard is replaced with `create or replace` in a later expand migration.
--
-- 13 Lab Accounts & Engagements, part 1 of 4: the tenant root, leads (M-43), projects with the phase machine and
-- pause overlay (L-04, A-07, D-03), scoping (L-02), and SOW lineages, versions, signatures and comments (L-03).
-- Sources: 13 §2.2, §3.1–§3.7, §4.1–§4.5, §6.2, §10.1 (L11, L13, L15); 00 §4, §8; 31 §8.2 M6, M8;
-- 35 R-021, R-104, R-126, R-129, R-136.
--
-- Tenant rules (00 §4): every tenant table carries `lab_org_id`, exposes `unique (lab_org_id, id)`, and children
-- reference parents with composite foreign keys. References to other modules are plain uuids (R-021); the kernel
-- tables `platform.files` and `platform.sla_clocks` may be referenced.

-- ---------------------------------------------------------------------------------------------------------
-- Shared trigger functions
-- ---------------------------------------------------------------------------------------------------------
create function labs.set_document_audit_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, pg_catalog.now());
    new.created_by := coalesce(new.created_by, app.uid());
    new.updated_at := new.created_at;
    new.updated_by := coalesce(new.updated_by, new.created_by);
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.updated_at := pg_catalog.now();
    new.updated_by := app.uid();
  end if;
  return new;
end;
$$;

-- Column freeze for "mutable only in these columns" tables: raises tg_argv[0] (error code) when a column other than
-- tg_argv[1..] or an audit column changes; DELETE always raises.
create function labs.forbid_column_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_allowed text[] := array['created_at','created_by','updated_at','updated_by','lock_version'];
  i int;
begin
  if tg_op = 'DELETE' then
    raise exception '%: rows of %.% are never deleted', tg_argv[0], tg_table_schema, tg_table_name using errcode = 'restrict_violation';
  end if;
  for i in 1 .. tg_nargs - 1 loop
    v_allowed := v_allowed || tg_argv[i];
  end loop;
  if (pg_catalog.to_jsonb(new) - v_allowed) is distinct from (pg_catalog.to_jsonb(old) - v_allowed) then
    raise exception '%: only % may change on %.%', tg_argv[0], pg_catalog.array_to_string(v_allowed[6:], ', '),
      tg_table_schema, tg_table_name using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- labs.leads (M-43; staff-only, pre-tenant)
-- ---------------------------------------------------------------------------------------------------------
create table labs.leads (
  id uuid not null default app.uuid_v7(),
  ref text not null default app.new_ref('LD'),
  work_email text not null,
  email_domain text not null,
  full_name text not null,
  role_title text,
  organisation_name text not null,
  organisation_type text not null,
  needs text[] not null default '{}',
  field_ids uuid[] not null default '{}',
  timeline text,
  security_need text,
  notes text,
  prefill jsonb not null default '{}',
  consent_version_id uuid not null,
  status text not null default 'new',
  duplicate_of_lead_id uuid,
  disqualified_reason text,
  owner_staff_user_id uuid,
  booking_ref text,
  sla_clock_id uuid,
  converted_lab_org_id uuid,
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_leads primary key (id),
  constraint uq_leads__ref unique (ref),
  constraint fk_leads__duplicate_of_lead_id foreign key (duplicate_of_lead_id) references labs.leads (id),
  constraint fk_leads__sla_clock_id foreign key (sla_clock_id) references platform.sla_clocks (id),
  constraint ck_leads__ref check (ref ~ '^LD-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_leads__work_email check (work_email = lower(work_email) and char_length(work_email) between 3 and 320 and work_email ~ '^[^@\s]+@[^@\s]+$'),
  constraint ck_leads__email_domain check (email_domain = lower(email_domain) and char_length(email_domain) between 1 and 253),
  constraint ck_leads__full_name check (char_length(full_name) between 1 and 200),
  constraint ck_leads__role_title check (role_title is null or char_length(role_title) <= 200),
  constraint ck_leads__organisation_name check (char_length(organisation_name) between 1 and 200),
  constraint ck_leads__organisation_type check (organisation_type in ('frontier_lab','ai_product_company','enterprise_regulated','research_institution','other')),
  constraint ck_leads__needs check (needs <@ array['evaluations_rubrics','preference_sft','environments_verifiers','pilot','rubric_audit','not_sure']::text[]),
  constraint ck_leads__timeline check (timeline in ('now','within_month','within_quarter','exploring')),
  constraint ck_leads__security_need check (security_need in ('standard','client_environment','air_gapped_request')),
  constraint ck_leads__notes check (notes is null or char_length(notes) <= 5000),
  constraint ck_leads__prefill check (jsonb_typeof(prefill) = 'object'),
  constraint ck_leads__status check (status in ('new','contacted','qualified','converted','disqualified','duplicate')),
  constraint ck_leads__duplicate check ((status = 'duplicate') = (duplicate_of_lead_id is not null)),
  constraint ck_leads__disqualified_reason check (disqualified_reason in ('practitioner_misrouted','not_a_fit','no_response','spam')),
  constraint ck_leads__disqualified check ((status = 'disqualified') = (disqualified_reason is not null)),
  constraint ck_leads__converted check ((status = 'converted') = (converted_lab_org_id is not null)),
  constraint ck_leads__booking_ref check (booking_ref is null or char_length(booking_ref) <= 200)
);
create unique index uq_leads__open_email on labs.leads (lower(work_email)) where status in ('new','contacted','qualified');
create index ix_leads__status__submitted_at on labs.leads (status, submitted_at);
create index ix_leads__email_domain on labs.leads (email_domain);
comment on table labs.leads is 'M-43 lead (13 §2.2, §3.2). class:mutable; scope:staff only (pre-tenant); retention:lead_data';
create trigger leads__set_audit_columns before insert or update on labs.leads
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- labs.lab_orgs (tenant root; RLS uses `id`)
-- ---------------------------------------------------------------------------------------------------------
create table labs.lab_orgs (
  id uuid not null default app.uuid_v7(),
  name text not null,
  legal_name text,
  public_display_name text,
  sector_label text not null,
  sector_region char(2),
  client_name_disclosure text not null default 'withheld',
  disclosure_permission_file_id uuid,
  default_security_tier text not null default 'standard',
  data_region text not null,
  status text not null default 'onboarding',
  source_lead_id uuid,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_lab_orgs primary key (id),
  constraint fk_lab_orgs__source_lead_id foreign key (source_lead_id) references labs.leads (id),
  constraint fk_lab_orgs__disclosure_permission_file_id foreign key (disclosure_permission_file_id) references platform.files (id),
  constraint ck_lab_orgs__name check (char_length(name) between 1 and 200),
  constraint ck_lab_orgs__legal_name check (legal_name is null or char_length(legal_name) <= 300),
  constraint ck_lab_orgs__public_display_name check (public_display_name is null or char_length(public_display_name) <= 200),
  constraint ck_lab_orgs__sector_label check (sector_label in ('frontier_lab','ai_product_company','enterprise_legal','enterprise_health',
    'enterprise_finance','enterprise_other','research_institution','public_sector')),
  constraint ck_lab_orgs__sector_region check (sector_region is null or sector_region ~ '^[A-Z]{2}$'),
  constraint ck_lab_orgs__client_name_disclosure check (client_name_disclosure in ('withheld','after_contract','permitted')),
  -- C13, D-74: a client name reaches practitioners only with a stored written permission.
  constraint ck_lab_orgs__permission_file check (client_name_disclosure <> 'permitted'
    or (disclosure_permission_file_id is not null and public_display_name is not null)),
  constraint ck_lab_orgs__default_security_tier check (default_security_tier in ('standard','restricted','isolated')),
  constraint ck_lab_orgs__data_region check (data_region ~ '^[a-z0-9-]{2,40}$'),
  constraint ck_lab_orgs__status check (status in ('onboarding','active','suspended','closed')),
  constraint ck_lab_orgs__closed check ((status = 'closed') = (closed_at is not null))
);
create index ix_lab_orgs__status on labs.lab_orgs (status);
comment on table labs.lab_orgs is 'Tenant root (13 §2.2, §3.1). class:mutable; scope:tenant (its own id); retention:operational';
create trigger lab_orgs__set_audit_columns before insert or update on labs.lab_orgs
  for each row execute function platform.set_audit_columns();

alter table labs.leads add constraint fk_leads__converted_lab_org_id foreign key (converted_lab_org_id) references labs.lab_orgs (id);

-- ---------------------------------------------------------------------------------------------------------
-- labs.projects (phase machine §3.4, pause overlay §3.5)
-- ---------------------------------------------------------------------------------------------------------
create table labs.projects (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  name text not null,
  code_name text not null,
  origin text not null,
  phase text not null default 'scoping',
  phase_entered_at timestamptz not null default now(),
  is_paused boolean not null default false,
  paused_at timestamptz,
  pause_reason text,
  pause_expected_resume_on date,
  pause_decide_by_at timestamptz,
  security_tier text not null,
  data_region text not null,
  content_retention_days int not null,
  content_deleted_at timestamptz,
  time_zone text not null,
  planned_start_on date,
  planned_end_on date,
  delivery_lead_staff_user_id uuid,
  panel_spec_confirmed_at timestamptz,
  current_sow_id uuid,
  po_number text,
  archived_at timestamptz,
  archive_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_projects primary key (id),
  constraint uq_projects__lab_org_id_id unique (lab_org_id, id),
  constraint uq_projects__code_name unique (code_name),
  constraint fk_projects__lab_org_id foreign key (lab_org_id) references labs.lab_orgs (id),
  constraint ck_projects__name check (char_length(name) between 1 and 200),
  constraint ck_projects__code_name check (char_length(code_name) between 1 and 60),
  constraint ck_projects__origin check (origin in ('lab_portal','lead_conversion','internal')),
  constraint ck_projects__phase check (phase in ('scoping','contracting','panel_forming','pilot','production','winding_down','complete')),
  constraint ck_projects__pause_consistent check (is_paused = (paused_at is not null)),
  -- L15 (D-03): a pause always has a reason and a decide-by date, and is allowed only in these phases.
  constraint ck_projects__pause_decide_by check (not is_paused
    or (pause_reason is not null and pause_decide_by_at is not null and pause_decide_by_at > paused_at
        and phase in ('panel_forming','pilot','production'))),
  constraint ck_projects__pause_reason check (pause_reason in ('client_request','budget_review','data_issue','legal_hold','safety_review')),
  constraint ck_projects__security_tier check (security_tier in ('standard','restricted','isolated')),
  constraint ck_projects__data_region check (data_region ~ '^[a-z0-9-]{2,40}$'),
  constraint ck_projects__content_retention_days check (content_retention_days > 0),
  constraint ck_projects__time_zone check (time_zone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$' and char_length(time_zone) <= 64),
  constraint ck_projects__planned check (planned_end_on is null or planned_start_on is null or planned_end_on >= planned_start_on),
  constraint ck_projects__po_number check (po_number is null or char_length(po_number) <= 100),
  constraint ck_projects__archive_reason check (archive_reason in ('not_contracted','duplicate','lab_withdrew')),
  constraint ck_projects__archived check ((archived_at is null) = (archive_reason is null)
    and (archived_at is null or phase in ('scoping','contracting')))
);
create index ix_projects__lab_org_id__phase on labs.projects (lab_org_id, phase);
create index ix_projects__delivery_lead_staff_user_id on labs.projects (delivery_lead_staff_user_id);
create index ix_projects__pause_decide_by_at on labs.projects (pause_decide_by_at) where is_paused;
comment on table labs.projects is 'Project (13 §2.2, §3.4, §3.5). class:mutable; scope:tenant; retention:operational (content per tenant_content)';
create trigger projects__set_audit_columns before insert or update on labs.projects
  for each row execute function platform.set_audit_columns();

-- L13: phase changes follow 13 §3.4 only (mirror of the domain table); archived projects do not move; the tenant
-- never changes; projects are never deleted.
create function labs.projects_phase_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'LABS.PHASE_TRANSITION_INVALID: projects are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.phase <> 'scoping' or new.is_paused then
      raise exception 'LABS.PHASE_TRANSITION_INVALID: a project starts in scoping, not paused' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if new.lab_org_id <> old.lab_org_id then
    raise exception 'LABS.PHASE_TRANSITION_INVALID: a project never changes tenant' using errcode = 'restrict_violation';
  end if;
  if new.phase = old.phase then
    return new;
  end if;
  if old.archived_at is not null then
    raise exception 'LABS.PHASE_TRANSITION_INVALID: archived project' using errcode = 'P0001';
  end if;
  if (old.phase, new.phase) in (('scoping','contracting'), ('contracting','panel_forming'), ('panel_forming','pilot'),
                                ('panel_forming','production'), ('pilot','production'), ('pilot','winding_down'),
                                ('production','winding_down'), ('panel_forming','winding_down'), ('winding_down','complete')) then
    return new;
  end if;
  raise exception 'LABS.PHASE_TRANSITION_INVALID: % -> %', old.phase, new.phase using errcode = 'P0001';
end;
$$;
create trigger projects__phase_transition_guard before insert or update or delete on labs.projects
  for each row execute function labs.projects_phase_guard();

-- ---------------------------------------------------------------------------------------------------------
-- labs.project_scopes and labs.project_scope_steps (L-02)
-- ---------------------------------------------------------------------------------------------------------
create table labs.project_scopes (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  status text not null default 'draft',
  current_step text not null default 'objective',
  completion_bps int not null default 0,
  prefilled_from_lead_id uuid,
  dpa_accepted_version_id uuid,
  submitted_at timestamptz,
  submitted_by uuid,
  reviewer_staff_user_id uuid,
  returned_reason text,
  accepted_at timestamptz,
  sla_clock_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_project_scopes primary key (id),
  constraint uq_project_scopes__lab_org_id_id unique (lab_org_id, id),
  constraint uq_project_scopes__project_id unique (project_id),
  constraint fk_project_scopes__project foreign key (lab_org_id, project_id) references labs.projects (lab_org_id, id),
  constraint fk_project_scopes__prefilled_from_lead_id foreign key (prefilled_from_lead_id) references labs.leads (id),
  constraint fk_project_scopes__sla_clock_id foreign key (sla_clock_id) references platform.sla_clocks (id),
  constraint ck_project_scopes__status check (status in ('draft','submitted','in_review','returned','accepted','withdrawn')),
  constraint ck_project_scopes__current_step check (current_step in ('objective','brief_types','fields_credentials','volume_timeline',
    'quality_targets','security_tier','review')),
  constraint ck_project_scopes__completion_bps check (completion_bps between 0 and 10000),
  constraint ck_project_scopes__submitted check (status in ('draft','withdrawn') or submitted_at is not null),
  constraint ck_project_scopes__returned_reason check (returned_reason is null or char_length(returned_reason) <= 2000),
  constraint ck_project_scopes__returned check (status <> 'returned' or returned_reason is not null),
  constraint ck_project_scopes__accepted check ((status = 'accepted') = (accepted_at is not null))
);
comment on table labs.project_scopes is 'L-02 scoping wizard (13 §2.2, §3.3). class:mutable; scope:tenant; retention:tenant_content';
create trigger project_scopes__set_audit_columns before insert or update on labs.project_scopes
  for each row execute function platform.set_audit_columns();

create table labs.project_scope_steps (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  scope_id uuid not null,
  step_key text not null,
  answers jsonb not null default '{}',
  answers_schema_version int not null default 1,
  is_complete boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_project_scope_steps primary key (id),
  constraint uq_project_scope_steps__lab_org_id_id unique (lab_org_id, id),
  constraint uq_project_scope_steps__scope_step unique (scope_id, step_key),
  constraint fk_project_scope_steps__scope foreign key (lab_org_id, scope_id) references labs.project_scopes (lab_org_id, id),
  constraint ck_project_scope_steps__step_key check (step_key in ('objective','brief_types','fields_credentials','volume_timeline',
    'quality_targets','security_tier')),
  constraint ck_project_scope_steps__answers check (jsonb_typeof(answers) = 'object'),
  constraint ck_project_scope_steps__answers_schema_version check (answers_schema_version >= 1)
);
comment on table labs.project_scope_steps is 'One row per scoping step; per-step optimistic concurrency (13 §2.2). class:mutable; scope:tenant; retention:tenant_content';
create trigger project_scope_steps__set_audit_columns before insert or update on labs.project_scope_steps
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- labs.project_phase_changes (append-only history; L13)
-- ---------------------------------------------------------------------------------------------------------
create table labs.project_phase_changes (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  change_kind text not null,
  from_phase text,
  to_phase text,
  cause text not null,
  cause_event_id uuid,
  reason_code text,
  decision_record_id uuid,
  actor_kind text not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_project_phase_changes primary key (id),
  constraint uq_project_phase_changes__lab_org_id_id unique (lab_org_id, id),
  constraint fk_project_phase_changes__project foreign key (lab_org_id, project_id) references labs.projects (lab_org_id, id),
  constraint ck_project_phase_changes__change_kind check (change_kind in ('phase','pause','resume','archive')),
  constraint ck_project_phase_changes__from_phase check (from_phase in ('scoping','contracting','panel_forming','pilot','production','winding_down','complete')),
  constraint ck_project_phase_changes__to_phase check (to_phase in ('scoping','contracting','panel_forming','pilot','production','winding_down','complete')),
  constraint ck_project_phase_changes__shape check ((change_kind = 'phase' and from_phase is not null and to_phase is not null)
    or (change_kind in ('pause','resume','archive') and to_phase is null)),
  constraint ck_project_phase_changes__cause check (cause in ('command','sow_sent','sow_signed','pilot_decided')),
  constraint ck_project_phase_changes__reason_code check (reason_code is null or reason_code ~ '^[A-Z][A-Z0-9-]*/[a-z0-9_]+$'),
  -- L13: winding_down, complete, pause and resume carry a DR and its reason code.
  constraint ck_project_phase_changes__dr_required check (not (coalesce(to_phase in ('winding_down','complete'), false)
    or change_kind in ('pause','resume')) or (decision_record_id is not null and reason_code is not null)),
  constraint ck_project_phase_changes__actor_kind check (actor_kind in ('lab_member','staff','system'))
);
create index ix_project_phase_changes__project_id__recorded_at on labs.project_phase_changes (project_id, recorded_at);
comment on table labs.project_phase_changes is 'Append-only phase, pause, resume and archive history (13 §2.2). class:append_only; scope:tenant; retention:operational';
create trigger project_phase_changes__append_only before update or delete on labs.project_phase_changes
  for each row execute function platform.forbid_mutation();
create trigger project_phase_changes__no_truncate before truncate on labs.project_phase_changes
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- labs.sows (lineage)
-- ---------------------------------------------------------------------------------------------------------
create table labs.sows (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  kind text not null,
  amends_sow_id uuid,
  title text not null,
  status text not null default 'negotiating',
  signed_version_id uuid,
  signed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_sows primary key (id),
  constraint uq_sows__lab_org_id_id unique (lab_org_id, id),
  constraint fk_sows__project foreign key (lab_org_id, project_id) references labs.projects (lab_org_id, id),
  constraint fk_sows__amends foreign key (lab_org_id, amends_sow_id) references labs.sows (lab_org_id, id),
  constraint ck_sows__kind check (kind in ('initial','amendment')),
  constraint ck_sows__amends check ((kind = 'amendment') = (amends_sow_id is not null)),
  constraint ck_sows__title check (char_length(title) between 1 and 200),
  constraint ck_sows__status check (status in ('negotiating','signed','void')),
  constraint ck_sows__signed check ((status = 'signed') = (signed_version_id is not null and signed_at is not null))
);
create unique index uq_sows__project_initial on labs.sows (project_id) where kind = 'initial' and status <> 'void';
comment on table labs.sows is 'SOW lineage: initial or amendment (13 §2.2, §3.6). class:mutable; scope:tenant; retention:contract_records';
create trigger sows__set_audit_columns before insert or update on labs.sows
  for each row execute function platform.set_audit_columns();
create trigger sows__status_guard before update or delete on labs.sows
  for each row execute function labs.forbid_column_changes('LABS.SOW_IMMUTABLE', 'status', 'signed_version_id', 'signed_at', 'title');

alter table labs.projects add constraint fk_projects__current_sow foreign key (lab_org_id, current_sow_id)
  references labs.sows (lab_org_id, id) deferrable initially deferred;

-- ---------------------------------------------------------------------------------------------------------
-- labs.sow_versions (versioned document; immutable from `sent`, L11)
-- ---------------------------------------------------------------------------------------------------------
create table labs.sow_versions (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  sow_id uuid not null,
  version_no int not null,
  status text not null default 'draft',
  based_on_version_id uuid,
  body jsonb not null,
  body_schema_version int not null default 1,
  content_sha256 char(64),
  pdf_file_id uuid,
  pdf_sha256 char(64),
  currency char(3) not null,
  price_model text not null,
  unit_prices jsonb not null default '{}',
  price_total_minor bigint,
  price_range_min_minor bigint,
  price_range_max_minor bigint,
  pilot_price_minor bigint,
  minimum_commitment_minor bigint,
  billing_cadence text not null,
  payment_terms_days int not null,
  planned_items_count int,
  planned_start_on date,
  planned_end_on date,
  agreement_target_bps int,
  review_depth_bps int,
  acceptance_criteria jsonb not null default '{}',
  auto_accept_days int,
  delivery_schedule jsonb not null default '[]',
  security_tier text not null,
  content_retention_days int not null,
  breach_notice_hours int not null,
  practitioner_notice_days int not null,
  monitoring_policy text not null,
  has_protected_assignments boolean not null default false,
  lab_ending_notice_days int not null,
  wind_down_billing text not null default 'absorbed',
  wind_down_estimate_minor bigint,
  wind_down_estimate_as_of timestamptz,
  pay_share_disclosure text not null default 'not_shown',
  pay_share_bps int,
  pay_share_band_min_bps int,
  pay_share_band_max_bps int,
  rework_at_our_cost boolean not null default true,
  required_lab_signatures int not null default 1,
  sent_at timestamptz,
  sent_by uuid,
  signed_at timestamptz,
  withdrawn_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_sow_versions primary key (id),
  constraint uq_sow_versions__lab_org_id_id unique (lab_org_id, id),
  constraint uq_sow_versions__sow_version unique (sow_id, version_no),
  constraint fk_sow_versions__sow foreign key (lab_org_id, sow_id) references labs.sows (lab_org_id, id),
  constraint fk_sow_versions__based_on foreign key (lab_org_id, based_on_version_id) references labs.sow_versions (lab_org_id, id),
  constraint fk_sow_versions__pdf_file_id foreign key (pdf_file_id) references platform.files (id),
  constraint ck_sow_versions__version_no check (version_no >= 1),
  constraint ck_sow_versions__status check (status in ('draft','sent','changes_requested','signed','superseded','withdrawn')),
  constraint ck_sow_versions__body check (jsonb_typeof(body) = 'object'),
  constraint ck_sow_versions__hashes check ((content_sha256 is null or content_sha256 ~ '^[0-9a-f]{64}$')
    and (pdf_sha256 is null or pdf_sha256 ~ '^[0-9a-f]{64}$')),
  -- L11, L12 (C2): every non-draft version was sent with its hash and a computed wind-down estimate.
  constraint ck_sow_versions__sent check (status = 'draft'
    or (content_sha256 is not null and wind_down_estimate_minor is not null and sent_at is not null)),
  constraint ck_sow_versions__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_sow_versions__price_model check (price_model in ('per_item','per_hour','fixed_fee','mixed')),
  constraint ck_sow_versions__unit_prices check (jsonb_typeof(unit_prices) = 'object'),
  constraint ck_sow_versions__amounts check ((price_total_minor is null or price_total_minor >= 0)
    and (price_range_min_minor is null or price_range_min_minor >= 0)
    and (price_range_max_minor is null or price_range_min_minor is null or price_range_max_minor >= price_range_min_minor)
    and (pilot_price_minor is null or pilot_price_minor >= 0)
    and (minimum_commitment_minor is null or minimum_commitment_minor >= 0)
    and (wind_down_estimate_minor is null or wind_down_estimate_minor >= 0)),
  constraint ck_sow_versions__billing_cadence check (billing_cadence in ('monthly','milestone')),
  constraint ck_sow_versions__payment_terms_days check (payment_terms_days > 0),
  constraint ck_sow_versions__planned check ((planned_items_count is null or planned_items_count >= 0)
    and (planned_end_on is null or planned_start_on is null or planned_end_on >= planned_start_on)),
  constraint ck_sow_versions__agreement_target_bps check (agreement_target_bps is null or agreement_target_bps between 0 and 10000),
  constraint ck_sow_versions__review_depth_bps check (review_depth_bps is null or review_depth_bps between 1000 and 10000),
  constraint ck_sow_versions__acceptance_criteria check (jsonb_typeof(acceptance_criteria) = 'object'),
  constraint ck_sow_versions__auto_accept_days check (auto_accept_days is null or auto_accept_days > 0),
  constraint ck_sow_versions__delivery_schedule check (jsonb_typeof(delivery_schedule) in ('array','object')),
  constraint ck_sow_versions__security_tier check (security_tier in ('standard','restricted','isolated')),
  constraint ck_sow_versions__content_retention_days check (content_retention_days > 0),
  constraint ck_sow_versions__breach_notice_hours check (breach_notice_hours > 0),
  constraint ck_sow_versions__notice_days check (practitioner_notice_days >= 0 and lab_ending_notice_days >= 0),
  constraint ck_sow_versions__monitoring_policy check (monitoring_policy in ('output_only','proctored_disclosed')),
  constraint ck_sow_versions__wind_down_billing check (wind_down_billing in ('billed_at_cost','absorbed')),
  constraint ck_sow_versions__pay_share_disclosure check (pay_share_disclosure in ('value','band','ledger_only','not_shown')),
  constraint ck_sow_versions__pay_share check ((pay_share_disclosure <> 'value' or pay_share_bps is not null)
    and (pay_share_disclosure <> 'band' or (pay_share_band_min_bps is not null and pay_share_band_max_bps is not null))
    and (pay_share_bps is null or pay_share_bps between 0 and 10000)
    and (pay_share_band_min_bps is null or pay_share_band_max_bps is null
         or (pay_share_band_min_bps between 0 and pay_share_band_max_bps and pay_share_band_max_bps <= 10000))),
  constraint ck_sow_versions__required_lab_signatures check (required_lab_signatures >= 1),
  constraint ck_sow_versions__signed check ((status = 'signed') = (signed_at is not null)),
  constraint ck_sow_versions__withdrawn_reason check (withdrawn_reason is null or char_length(withdrawn_reason) <= 2000),
  constraint ck_sow_versions__withdrawn check (status <> 'withdrawn' or withdrawn_reason is not null)
);
create index ix_sow_versions__lab_org_id__status on labs.sow_versions (lab_org_id, status);
create unique index uq_sow_versions__one_open on labs.sow_versions (sow_id) where status in ('draft','sent','changes_requested');
comment on table labs.sow_versions is 'SOW version (13 §2.2, §3.7). class:versioned_document (mutable while draft; from sent only status along 13 §3.7 and the one-time pdf columns, trigger sow_versions__immutable_after_draft); scope:tenant (drafts staff-only); retention:contract_records';

alter table labs.sows add constraint fk_sows__signed_version foreign key (lab_org_id, signed_version_id)
  references labs.sow_versions (lab_org_id, id) deferrable initially deferred;

-- ---------------------------------------------------------------------------------------------------------
-- labs.sow_signature_texts (erasable companion, 00 §8.4; append-only, retention-deletable)
-- [decided in build] `id` is the primary key (MIG-PK) with `unique (lab_org_id, typed_name_sha256)`.
-- ---------------------------------------------------------------------------------------------------------
create table labs.sow_signature_texts (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  typed_name_sha256 char(64) not null,
  typed_name text not null,
  signer_title text,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_sow_signature_texts primary key (id),
  constraint uq_sow_signature_texts__lab_org_id_id unique (lab_org_id, id),
  constraint uq_sow_signature_texts__typed_name_sha256 unique (lab_org_id, typed_name_sha256),
  constraint fk_sow_signature_texts__lab_org_id foreign key (lab_org_id) references labs.lab_orgs (id),
  constraint ck_sow_signature_texts__typed_name_sha256 check (typed_name_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_sow_signature_texts__typed_name check (char_length(typed_name) between 1 and 200),
  constraint ck_sow_signature_texts__signer_title check (signer_title is null or char_length(signer_title) <= 200)
);
comment on table labs.sow_signature_texts is 'Signer name and title companion (13 §2.2, 00 §8.4, 35 R-126). class:append_only_erasable (update forbidden; delete by app_retention only); scope:tenant; retention:contract_records';
create trigger sow_signature_texts__append_only before update or delete on labs.sow_signature_texts
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger sow_signature_texts__no_truncate before truncate on labs.sow_signature_texts
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- labs.sow_signatures (append-only; signatures bind to the version hash, L11)
-- [decided in build] `typed_name_sha256` references the companion by hash, checked at insert, not by a foreign key:
-- a foreign key would block the erasure of the companion row that 00 §8.4 requires.
-- ---------------------------------------------------------------------------------------------------------
create table labs.sow_signatures (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  sow_version_id uuid not null,
  party text not null,
  signer_user_id uuid,
  signer_role text not null,
  typed_name_sha256 char(64) not null,
  method text not null,
  signed_content_sha256 char(64) not null,
  reauth_at timestamptz,
  envelope_ref text,
  certificate_file_id uuid,
  executed_copy_file_id uuid,
  verified_by_staff_user_id uuid,
  ip_region text,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_sow_signatures primary key (id),
  constraint uq_sow_signatures__lab_org_id_id unique (lab_org_id, id),
  constraint uq_sow_signatures__version_signer unique (sow_version_id, party, typed_name_sha256),
  constraint fk_sow_signatures__sow_version foreign key (lab_org_id, sow_version_id) references labs.sow_versions (lab_org_id, id),
  constraint fk_sow_signatures__certificate_file_id foreign key (certificate_file_id) references platform.files (id),
  constraint fk_sow_signatures__executed_copy_file_id foreign key (executed_copy_file_id) references platform.files (id),
  constraint ck_sow_signatures__party check (party in ('lab','pantheons')),
  constraint ck_sow_signatures__signer_role check (signer_role in ('lab_signer','lab_guest_signer','company_signatory')),
  constraint ck_sow_signatures__party_role check ((party = 'pantheons') = (signer_role = 'company_signatory')),
  constraint ck_sow_signatures__hashes check (typed_name_sha256 ~ '^[0-9a-f]{64}$' and signed_content_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_sow_signatures__method check (method in ('typed_in_app','documenso','lab_esign_upload')),
  constraint ck_sow_signatures__typed_in_app check (method <> 'typed_in_app' or (reauth_at is not null and signer_user_id is not null)),
  constraint ck_sow_signatures__documenso check (method <> 'documenso' or envelope_ref is not null),
  constraint ck_sow_signatures__esign_upload check (method <> 'lab_esign_upload'
    or (executed_copy_file_id is not null and verified_by_staff_user_id is not null)),
  constraint ck_sow_signatures__envelope_ref check (envelope_ref is null or char_length(envelope_ref) <= 200),
  constraint ck_sow_signatures__ip_region check (ip_region is null or char_length(ip_region) <= 64)
);
comment on table labs.sow_signatures is 'SOW signatures bound to the version hash (13 §2.2). class:append_only; scope:tenant; retention:contract_records';
create trigger sow_signatures__append_only before update or delete on labs.sow_signatures
  for each row execute function platform.forbid_mutation();
create trigger sow_signatures__no_truncate before truncate on labs.sow_signatures
  for each statement execute function platform.forbid_mutation();

-- L11: a signature is accepted only on a `sent` version, over exactly its content hash, with its name in the
-- companion; the company signatory signs last (LABS.COUNTERSIGN_BEFORE_LAB).
create function labs.sow_signatures_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_version labs.sow_versions;
begin
  select * into v_version from labs.sow_versions v where v.id = new.sow_version_id and v.lab_org_id = new.lab_org_id;
  if v_version.status is distinct from 'sent' then
    raise exception 'LABS.SOW_NOT_SENT: signatures are taken on a sent version' using errcode = 'P0001';
  end if;
  if new.signed_content_sha256 <> v_version.content_sha256 then
    raise exception 'LABS.SIGNATURE_HASH_MISMATCH: signed hash differs from the version hash' using errcode = 'P0001';
  end if;
  if not exists (select 1 from labs.sow_signature_texts t
                  where t.lab_org_id = new.lab_org_id and t.typed_name_sha256 = new.typed_name_sha256) then
    raise exception 'LABS.SIGNER_NOT_AUTHORISED: signer name companion missing' using errcode = 'P0001';
  end if;
  if new.party = 'pantheons'
     and (select count(*) from labs.sow_signatures s
           where s.sow_version_id = new.sow_version_id and s.party = 'lab'
             and s.signed_content_sha256 = v_version.content_sha256) < v_version.required_lab_signatures then
    raise exception 'LABS.COUNTERSIGN_BEFORE_LAB: the company signatory signs after every lab signature' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger sow_signatures__hash_matches_version before insert on labs.sow_signatures
  for each row execute function labs.sow_signatures_guard();

-- L11: draft is editable; from `sent` only `status` moves along 13 §3.7, with `signed_at` on signature,
-- `withdrawn_reason` on withdrawal and `pdf_file_id`/`pdf_sha256` set once. `signed` needs every lab signature and
-- the countersignature over the hash. Versions start as drafts and are never deleted.
create function labs.sow_versions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_allowed text[] := array['status','updated_at','updated_by'];
begin
  if tg_op = 'DELETE' then
    raise exception 'LABS.SOW_IMMUTABLE: SOW versions are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'LABS.SOW_IMMUTABLE: a version starts as a draft' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if old.status = 'draft' then
    if new.status not in ('draft','sent') then
      raise exception 'LABS.SOW_TRANSITION_INVALID: draft -> %', new.status using errcode = 'P0001';
    end if;
    return new;
  end if;
  if not (new.status = old.status
          or (old.status, new.status) in (('sent','changes_requested'), ('sent','signed'), ('sent','withdrawn'),
                                          ('sent','superseded'), ('changes_requested','superseded'),
                                          ('changes_requested','withdrawn'))) then
    raise exception 'LABS.SOW_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.pdf_file_id is null then v_allowed := v_allowed || 'pdf_file_id'::text; end if;
  if old.pdf_sha256 is null then v_allowed := v_allowed || 'pdf_sha256'::text; end if;
  if new.status = 'signed' and old.status <> 'signed' then v_allowed := v_allowed || 'signed_at'::text; end if;
  if new.status = 'withdrawn' and old.status <> 'withdrawn' then v_allowed := v_allowed || 'withdrawn_reason'::text; end if;
  if (pg_catalog.to_jsonb(new) - v_allowed) is distinct from (pg_catalog.to_jsonb(old) - v_allowed) then
    raise exception 'LABS.SOW_IMMUTABLE: version % is %', old.version_no, old.status using errcode = 'restrict_violation';
  end if;
  if new.status = 'signed' and old.status = 'sent' then
    if (select count(*) from labs.sow_signatures s
         where s.sow_version_id = new.id and s.party = 'lab' and s.signed_content_sha256 = new.content_sha256)
         < new.required_lab_signatures
       or not exists (select 1 from labs.sow_signatures s
                       where s.sow_version_id = new.id and s.party = 'pantheons' and s.signed_content_sha256 = new.content_sha256) then
      raise exception 'LABS.SOW_SIGNATURES_INCOMPLETE: % lab signature(s) and the countersignature are required', new.required_lab_signatures
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger sow_versions__immutable_after_draft before insert or update or delete on labs.sow_versions
  for each row execute function labs.sow_versions_guard();
create trigger sow_versions__set_audit_columns before insert or update on labs.sow_versions
  for each row execute function labs.set_document_audit_columns();
create trigger sow_versions__no_truncate before truncate on labs.sow_versions
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- labs.sow_comments (only the resolution columns change)
-- ---------------------------------------------------------------------------------------------------------
create table labs.sow_comments (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  sow_version_id uuid not null,
  clause_key text not null,
  parent_comment_id uuid,
  author_user_id uuid not null,
  author_actor_kind text not null,
  body text not null,
  is_change_request boolean not null default false,
  resolved_at timestamptz,
  resolved_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_sow_comments primary key (id),
  constraint uq_sow_comments__lab_org_id_id unique (lab_org_id, id),
  constraint fk_sow_comments__sow_version foreign key (lab_org_id, sow_version_id) references labs.sow_versions (lab_org_id, id),
  constraint fk_sow_comments__parent foreign key (lab_org_id, parent_comment_id) references labs.sow_comments (lab_org_id, id),
  constraint ck_sow_comments__clause_key check (clause_key ~ '^[a-z0-9][a-z0-9_.-]{0,80}$'),
  constraint ck_sow_comments__author_actor_kind check (author_actor_kind in ('lab_member','staff')),
  constraint ck_sow_comments__body check (char_length(body) between 1 and 5000),
  constraint ck_sow_comments__resolved check ((resolved_at is null) = (resolved_by is null))
);
create index ix_sow_comments__sow_version_id__clause_key on labs.sow_comments (sow_version_id, clause_key);
comment on table labs.sow_comments is 'Clause-anchored SOW comments (13 §2.2). class:mutable (only resolved_at, resolved_by change, trigger sow_comments__only_resolution_mutable); scope:tenant; retention:contract_records';
create trigger sow_comments__set_audit_columns before insert or update on labs.sow_comments
  for each row execute function platform.set_audit_columns();
create trigger sow_comments__only_resolution_mutable before update or delete on labs.sow_comments
  for each row execute function labs.forbid_column_changes('LABS.COMMENT_IMMUTABLE', 'resolved_at', 'resolved_by');

-- ---------------------------------------------------------------------------------------------------------
-- RLS (13 §6.2)
-- ---------------------------------------------------------------------------------------------------------
alter table labs.leads enable row level security;
alter table labs.leads force row level security;
alter table labs.lab_orgs enable row level security;
alter table labs.lab_orgs force row level security;
alter table labs.projects enable row level security;
alter table labs.projects force row level security;
alter table labs.project_scopes enable row level security;
alter table labs.project_scopes force row level security;
alter table labs.project_scope_steps enable row level security;
alter table labs.project_scope_steps force row level security;
alter table labs.project_phase_changes enable row level security;
alter table labs.project_phase_changes force row level security;
alter table labs.sows enable row level security;
alter table labs.sows force row level security;
alter table labs.sow_versions enable row level security;
alter table labs.sow_versions force row level security;
alter table labs.sow_signature_texts enable row level security;
alter table labs.sow_signature_texts force row level security;
alter table labs.sow_signatures enable row level security;
alter table labs.sow_signatures force row level security;
alter table labs.sow_comments enable row level security;
alter table labs.sow_comments force row level security;

revoke all on labs.leads, labs.lab_orgs, labs.projects, labs.project_scopes, labs.project_scope_steps, labs.project_phase_changes,
  labs.sows, labs.sow_versions, labs.sow_signature_texts, labs.sow_signatures, labs.sow_comments
  from public, anon, authenticated, app_system, app_retention;

-- leads: staff leads:read; app_retention deletes unconverted leads (lead_data).
grant select on labs.leads to authenticated, app_system, writer_labs;
grant insert, update on labs.leads to writer_labs;
grant select, delete on labs.leads to app_retention;
create policy leads__select__staff on labs.leads for select to authenticated using ((select app.staff_can('leads:read')));
create policy leads__select__writer on labs.leads for select to writer_labs using (true);
create policy leads__insert__writer on labs.leads for insert to writer_labs with check (true);
create policy leads__update__writer on labs.leads for update to writer_labs using (true) with check (true);
create policy leads__select__system on labs.leads for select to app_system using (true);
create policy leads__select__retention on labs.leads for select to app_retention using (status <> 'converted');
create policy leads__delete__retention on labs.leads for delete to app_retention using (status <> 'converted');

-- lab_orgs
grant select on labs.lab_orgs to authenticated, app_system, writer_labs, labs_owner;
grant insert, update on labs.lab_orgs to writer_labs;
create policy lab_orgs__select__tenant on labs.lab_orgs for select to authenticated
  using ((select app.has_lab_permission(id, 'org:read')));
create policy lab_orgs__select__staff on labs.lab_orgs for select to authenticated
  using ((select app.staff_can('projects:read', id)));
create policy lab_orgs__select__writer on labs.lab_orgs for select to writer_labs using (true);
create policy lab_orgs__insert__writer on labs.lab_orgs for insert to writer_labs with check (true);
create policy lab_orgs__update__writer on labs.lab_orgs for update to writer_labs using (true) with check (true);
create policy lab_orgs__select__system on labs.lab_orgs for select to app_system using (true);
-- labs.public_client_name (definer, owned by labs_owner) reads the permitted display name only.
create policy lab_orgs__select__kernel on labs.lab_orgs for select to labs_owner using (client_name_disclosure = 'permitted');

-- projects
grant select on labs.projects to authenticated, app_system, writer_labs;
grant insert, update on labs.projects to writer_labs;
create policy projects__select__tenant on labs.projects for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'projects:read', id)));
create policy projects__select__staff on labs.projects for select to authenticated
  using ((select app.staff_can('projects:read', lab_org_id)));
create policy projects__select__writer on labs.projects for select to writer_labs using (true);
create policy projects__insert__writer on labs.projects for insert to writer_labs with check (true);
create policy projects__update__writer on labs.projects for update to writer_labs using (true) with check (true);
create policy projects__select__system on labs.projects for select to app_system using (true);

-- project_scopes and steps
grant select on labs.project_scopes, labs.project_scope_steps to authenticated, app_system, writer_labs;
grant insert, update on labs.project_scopes, labs.project_scope_steps to writer_labs;
create policy project_scopes__select__tenant on labs.project_scopes for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'projects:read', project_id)));
create policy project_scopes__select__staff on labs.project_scopes for select to authenticated
  using ((select app.staff_can('projects:read', lab_org_id)));
create policy project_scopes__select__writer on labs.project_scopes for select to writer_labs using (true);
create policy project_scopes__insert__writer on labs.project_scopes for insert to writer_labs with check (true);
create policy project_scopes__update__writer on labs.project_scopes for update to writer_labs using (true) with check (true);
create policy project_scopes__select__system on labs.project_scopes for select to app_system using (true);
create policy project_scope_steps__select__tenant on labs.project_scope_steps for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'projects:read',
           (select s.project_id from labs.project_scopes s where s.id = scope_id and s.lab_org_id = project_scope_steps.lab_org_id))));
create policy project_scope_steps__select__staff on labs.project_scope_steps for select to authenticated
  using ((select app.staff_can('projects:read', lab_org_id)));
create policy project_scope_steps__select__writer on labs.project_scope_steps for select to writer_labs using (true);
create policy project_scope_steps__insert__writer on labs.project_scope_steps for insert to writer_labs with check (true);
create policy project_scope_steps__update__writer on labs.project_scope_steps for update to writer_labs using (true) with check (true);
create policy project_scope_steps__select__system on labs.project_scope_steps for select to app_system using (true);

-- project_phase_changes: append-only
grant select on labs.project_phase_changes to authenticated, app_system, writer_labs;
grant insert on labs.project_phase_changes to writer_labs;
create policy project_phase_changes__select__tenant on labs.project_phase_changes for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'projects:read', project_id)));
create policy project_phase_changes__select__staff on labs.project_phase_changes for select to authenticated
  using ((select app.staff_can('projects:read', lab_org_id)));
create policy project_phase_changes__select__writer on labs.project_phase_changes for select to writer_labs using (true);
create policy project_phase_changes__insert__writer on labs.project_phase_changes for insert to writer_labs with check (true);
create policy project_phase_changes__select__system on labs.project_phase_changes for select to app_system using (true);

-- sows, sow_versions (drafts staff-only), sow_comments
grant select on labs.sows, labs.sow_versions, labs.sow_comments to authenticated, app_system, writer_labs;
grant insert, update on labs.sows, labs.sow_versions, labs.sow_comments to writer_labs;
create policy sows__select__tenant on labs.sows for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'sow:read', project_id)));
create policy sows__select__staff on labs.sows for select to authenticated using ((select app.staff_can('sow:read', lab_org_id)));
create policy sows__select__writer on labs.sows for select to writer_labs using (true);
create policy sows__insert__writer on labs.sows for insert to writer_labs with check (true);
create policy sows__update__writer on labs.sows for update to writer_labs using (true) with check (true);
create policy sows__select__system on labs.sows for select to app_system using (true);
create policy sow_versions__select__tenant on labs.sow_versions for select to authenticated
  using (status <> 'draft' and (select app.has_lab_permission(lab_org_id, 'sow:read')));
create policy sow_versions__select__staff on labs.sow_versions for select to authenticated using ((select app.staff_can('sow:read', lab_org_id)));
create policy sow_versions__select__writer on labs.sow_versions for select to writer_labs using (true);
create policy sow_versions__insert__writer on labs.sow_versions for insert to writer_labs with check (true);
create policy sow_versions__update__writer on labs.sow_versions for update to writer_labs using (true) with check (true);
create policy sow_versions__select__system on labs.sow_versions for select to app_system using (true);
create policy sow_comments__select__tenant on labs.sow_comments for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'sow:read')));
create policy sow_comments__select__staff on labs.sow_comments for select to authenticated using ((select app.staff_can('sow:read', lab_org_id)));
create policy sow_comments__select__writer on labs.sow_comments for select to writer_labs using (true);
create policy sow_comments__insert__writer on labs.sow_comments for insert to writer_labs with check (true);
create policy sow_comments__update__writer on labs.sow_comments for update to writer_labs using (true) with check (true);
create policy sow_comments__select__system on labs.sow_comments for select to app_system using (true);

-- sow_signatures and texts (append-only; texts erasable by app_retention)
grant select on labs.sow_signatures, labs.sow_signature_texts to authenticated, app_system, writer_labs;
grant insert on labs.sow_signatures, labs.sow_signature_texts to writer_labs;
grant select, delete on labs.sow_signature_texts to app_retention;
create policy sow_signatures__select__tenant on labs.sow_signatures for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'sow:read')));
create policy sow_signatures__select__staff on labs.sow_signatures for select to authenticated using ((select app.staff_can('sow:read', lab_org_id)));
create policy sow_signatures__select__writer on labs.sow_signatures for select to writer_labs using (true);
create policy sow_signatures__insert__writer on labs.sow_signatures for insert to writer_labs with check (true);
create policy sow_signatures__select__system on labs.sow_signatures for select to app_system using (true);
create policy sow_signature_texts__select__tenant on labs.sow_signature_texts for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'sow:read')));
create policy sow_signature_texts__select__staff on labs.sow_signature_texts for select to authenticated using ((select app.staff_can('sow:read', lab_org_id)));
create policy sow_signature_texts__select__writer on labs.sow_signature_texts for select to writer_labs using (true);
create policy sow_signature_texts__insert__writer on labs.sow_signature_texts for insert to writer_labs with check (true);
create policy sow_signature_texts__select__system on labs.sow_signature_texts for select to app_system using (true);
create policy sow_signature_texts__select__retention on labs.sow_signature_texts for select to app_retention using (true);
create policy sow_signature_texts__delete__retention on labs.sow_signature_texts for delete to app_retention using (true);

-- ---------------------------------------------------------------------------------------------------------
-- PII classification (00 §14) and ownership
-- ---------------------------------------------------------------------------------------------------------
select platform.tag_columns('labs.leads', 'internal', '{"work_email":"pii:direct","full_name":"pii:direct","role_title":"pii:indirect",
  "notes":"pii:indirect","email_domain":"pii:indirect","organisation_name":"tenant:confidential","prefill":"pii:indirect"}');
select platform.tag_columns('labs.lab_orgs', 'tenant:confidential', '{"sector_label":"public","sector_region":"public","public_display_name":"public",
  "id":"internal","status":"internal","created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('labs.projects', 'tenant:confidential', '{"id":"internal","lab_org_id":"internal","created_by":"internal","updated_by":"internal","delivery_lead_staff_user_id":"internal"}');
select platform.tag_columns('labs.project_scopes', 'tenant:confidential', '{"id":"internal","lab_org_id":"internal"}');
select platform.tag_columns('labs.project_scope_steps', 'tenant:confidential', '{"id":"internal","lab_org_id":"internal"}');
select platform.tag_columns('labs.project_phase_changes', 'tenant:confidential', '{"id":"internal","lab_org_id":"internal"}');
select platform.tag_columns('labs.sows', 'tenant:confidential', '{"id":"internal","lab_org_id":"internal"}');
select platform.tag_columns('labs.sow_versions', 'tenant:confidential', '{"id":"internal","lab_org_id":"internal"}');
select platform.tag_columns('labs.sow_signature_texts', 'tenant:confidential', '{"typed_name":"pii:direct","signer_title":"pii:indirect"}');
select platform.tag_columns('labs.sow_signatures', 'tenant:confidential', '{"signer_user_id":"pii:indirect","verified_by_staff_user_id":"pii:indirect","ip_region":"pii:indirect"}');
select platform.tag_columns('labs.sow_comments', 'tenant:confidential', '{"body":"pii:indirect","author_user_id":"pii:indirect"}');

select platform.apply_schema_ownership('labs');

revoke all on function labs.set_document_audit_columns(), labs.forbid_column_changes(), labs.projects_phase_guard(),
  labs.sow_signatures_guard(), labs.sow_versions_guard() from public;
