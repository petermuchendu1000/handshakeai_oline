-- module: record
-- class: expand
-- forward-fix: tables are never dropped; append-only and frozen rows are never edited by a migration; a faulty guard is
-- replaced with `create or replace` in a later record migration.
--
-- 19 Practice Record & Levels: every table of 19 §2.2 (record.signing_keys removed by 35 R-079: verify codes reference the
-- kernel registry platform.signing_keys(key_ref), a kernel FK allowed by R-021/R-079), the reporting views of 19 §2.3
-- (34 §6.3), and the public resolvers record.verify_code, record.public_record and record.share_link (19 §6.2).
-- Overlays: R-014 (handle check mirrors 11), R-015 (codes case-insensitive), R-021 (no cross-module FKs), R-028 (levels per
-- field), R-068 (credentials read live from 11), R-077 (share-link token envelope), R-079, R-121 (retention categories),
-- R-132 (letters valid at issue after deletion, provisional); integration rounds 2-3 (no schema change; REC-3 states the
-- pay.rate_method.published ladder exception, which writes nothing here).
--
-- REC-3 (record.no_pay_on_record): no money, rate or currency column exists in this schema, and record_entries.facts is
-- checked by record.facts_have_no_pay_keys (keys matching amount|rate|pay|earn are rejected at any depth).
--
-- Decided in build (reported): no `record.is_signer_for` / `is_decider_for` helpers (35 R-086: no module defines RLS
-- helpers in its own schema); the policies compare signer_user_id / assigned_decider_user_id with app.uid() directly.

-- ---------------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------------
create function record.set_document_audit_columns()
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

-- Audit columns of mutable tables that carry only created_at / updated_at / lock_version (19 §2.2).
create function record.touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, pg_catalog.now());
    new.updated_at := new.created_at;
    new.lock_version := coalesce(new.lock_version, 0);
  else
    new.created_at := old.created_at;
    new.updated_at := pg_catalog.now();
    if new.lock_version is not distinct from old.lock_version then
      new.lock_version := old.lock_version + 1;
    end if;
  end if;
  return new;
end;
$$;

-- REC-3: true when no object key at any depth matches amount|rate|pay|earn (P4: pay never on the Record).
create function record.facts_have_no_pay_keys(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select not exists (
    select 1
      from pg_catalog.jsonb_path_query(p, 'strict $.**') as v(x)
      cross join lateral pg_catalog.jsonb_object_keys(case when pg_catalog.jsonb_typeof(v.x) = 'object' then v.x else '{}'::jsonb end) as k
     where k ~* '(amount|rate|pay|earn)'
  )
$$;
comment on function record.facts_have_no_pay_keys(jsonb) is 'REC-3 (record.no_pay_on_record): no pay keys anywhere in Record facts.';

-- ---------------------------------------------------------------------------------------------------------
-- Levels: definitions, criteria versions, assignments (append-only), projections, promotions (C18, C10)
-- ---------------------------------------------------------------------------------------------------------
create table record.level_definitions (
  id uuid not null default app.uuid_v7(),
  level_code text not null,
  rank int not null,
  label_key text not null,
  capabilities text[] not null default '{}',
  constraint pk_level_definitions primary key (id),
  constraint uq_level_definitions__level_code unique (level_code),
  constraint uq_level_definitions__rank unique (rank),
  constraint ck_level_definitions__level_code check (level_code in ('practitioner','senior_practitioner','referee','standards_author','panel_lead')),
  constraint ck_level_definitions__rank check (rank between 1 and 5),
  constraint ck_level_definitions__capabilities check (capabilities <@ array['review_briefs','author_standards','sign_letters','decide_promotions']::text[])
);
comment on table record.level_definitions is 'The five ladder steps (19 §2.2). class:reference (seeded); scope:public; retention:reference. Capabilities are cumulative by rank (GetLevel returns the union)';

-- Seed (19 §2.2; D-57): capabilities as listed there; label keys are i18n keys.
insert into record.level_definitions (level_code, rank, label_key, capabilities) values
  ('practitioner', 1, 'record.level.practitioner', '{}'),
  ('senior_practitioner', 2, 'record.level.senior_practitioner', '{}'),
  ('referee', 3, 'record.level.referee', '{review_briefs,sign_letters}'),
  ('standards_author', 4, 'record.level.standards_author', '{author_standards}'),
  ('panel_lead', 5, 'record.level.panel_lead', '{sign_letters,decide_promotions}')
on conflict (level_code) do update set rank = excluded.rank, label_key = excluded.label_key, capabilities = excluded.capabilities;

create table record.level_criteria_versions (
  id uuid not null default app.uuid_v7(),
  level_code text not null,
  version_no int not null,
  status text not null default 'draft',
  decision_mode text not null,
  requires_calibration boolean not null default false,
  criteria jsonb not null,
  criteria_schema_version int not null default 1,
  decider_rule text,
  pay_rate_method_version_id uuid,
  pay_step_key text,
  effective_from timestamptz,
  published_dr_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_level_criteria_versions primary key (id),
  constraint fk_level_criteria_versions__level_code foreign key (level_code) references record.level_definitions (level_code),
  constraint uq_level_criteria_versions__level_code__version_no unique (level_code, version_no),
  constraint ck_level_criteria_versions__version_no check (version_no > 0),
  constraint ck_level_criteria_versions__status check (status in ('draft','published','superseded')),
  constraint ck_level_criteria_versions__decision_mode check (decision_mode in ('automatic','application')),
  -- D-57: automatic only for senior_practitioner; application levels name their decider.
  constraint ck_level_criteria_versions__mode_by_level check (
    (level_code = 'senior_practitioner' and decision_mode = 'automatic')
    or (level_code in ('referee','standards_author','panel_lead') and decision_mode = 'application')
    or level_code = 'practitioner'),
  constraint ck_level_criteria_versions__decider_rule check (decider_rule in ('panel_lead_in_field','qa_lead_in_field','panel_lead_or_qa_lead_in_field')),
  constraint ck_level_criteria_versions__decider_required check (decision_mode <> 'application' or decider_rule is not null),
  constraint ck_level_criteria_versions__criteria check (jsonb_typeof(criteria) = 'array'),
  -- REC-9: the amount is read from 17's published method; only the step reference is stored.
  constraint ck_level_criteria_versions__pay_step check ((pay_step_key is null) = (pay_rate_method_version_id is null)),
  constraint ck_level_criteria_versions__pay_step_key check (pay_step_key ~ '^[a-z][a-z0-9_.:-]{0,80}$'),
  constraint ck_level_criteria_versions__published check (status = 'draft' or (effective_from is not null and published_dr_id is not null))
);
create unique index uq_level_criteria_versions__one_published on record.level_criteria_versions (level_code) where status = 'published';
comment on table record.level_criteria_versions is 'Published level criteria, decision mode and pay-step reference (19 §2.2, §3.9). class:versioned_document (immutable once published except published -> superseded); scope:public when published; retention:record_core';
create trigger level_criteria_versions__set_audit_columns before insert or update on record.level_criteria_versions
  for each row execute function record.set_document_audit_columns();
create trigger level_criteria_versions__freeze before update or delete on record.level_criteria_versions
  for each row execute function platform.versioned_document_guard('published');

create table record.promotion_applications (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  field_id uuid not null,
  target_level_code text not null,
  criteria_version_id uuid not null,
  criteria_snapshot jsonb not null,
  status text not null default 'submitted',
  calibration_round_id uuid,
  assigned_decider_user_id uuid,
  sla_clock_id uuid,
  decision_due_on date,
  outcome text,
  decline_reasons jsonb,
  decided_dr_id uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_promotion_applications primary key (id),
  constraint fk_promotion_applications__target_level_code foreign key (target_level_code) references record.level_definitions (level_code),
  constraint fk_promotion_applications__criteria_version_id foreign key (criteria_version_id) references record.level_criteria_versions (id),
  constraint ck_promotion_applications__target check (target_level_code in ('referee','standards_author','panel_lead')),
  constraint ck_promotion_applications__criteria_snapshot check (jsonb_typeof(criteria_snapshot) = 'array'),
  constraint ck_promotion_applications__status check (status in ('submitted','calibration_pending','under_review','decided','withdrawn')),
  constraint ck_promotion_applications__outcome check (outcome in ('promoted','declined')),
  constraint ck_promotion_applications__decided check (
    (status = 'decided') = (outcome is not null)
    and (status <> 'decided' or (decided_dr_id is not null and decided_at is not null and assigned_decider_user_id is not null))),
  -- REC-11 (record.promotion_decline_has_reasons_and_route): a decline carries reasons per unmet criterion.
  constraint ck_promotion_applications__decline_reasons check (
    outcome is distinct from 'declined'
    or (decline_reasons is not null and jsonb_typeof(decline_reasons) = 'array' and jsonb_array_length(decline_reasons) >= 1)),
  constraint ck_promotion_applications__under_review check (status not in ('under_review') or assigned_decider_user_id is not null)
);
-- REC-13 (record.one_open_application).
create unique index uq_promotion_applications__open on record.promotion_applications (practitioner_id, field_id, target_level_code)
  where status not in ('decided','withdrawn');
create index ix_promotion_applications__assigned_decider_user_id__status on record.promotion_applications (assigned_decider_user_id, status);
comment on table record.promotion_applications is 'Application-based promotion (19 §2.2, §3.5; D-57). class:mutable; scope:owner+decider+staff; retention:record_core';
create trigger promotion_applications__set_audit_columns before insert or update on record.promotion_applications
  for each row execute function platform.set_audit_columns();

create table record.level_assignments (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  field_id uuid not null,
  level_code text not null,
  previous_level_code text,
  direction text not null,
  source text not null,
  criteria_version_id uuid,
  promotion_application_id uuid,
  dr_id uuid not null,
  authorised_by_dr_id uuid,
  remedy_id uuid,
  effective_at timestamptz not null default now(),
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_level_assignments primary key (id),
  constraint fk_level_assignments__level_code foreign key (level_code) references record.level_definitions (level_code),
  constraint fk_level_assignments__previous_level_code foreign key (previous_level_code) references record.level_definitions (level_code),
  constraint fk_level_assignments__criteria_version_id foreign key (criteria_version_id) references record.level_criteria_versions (id),
  constraint fk_level_assignments__promotion_application_id foreign key (promotion_application_id) references record.promotion_applications (id),
  constraint ck_level_assignments__direction check (direction in ('initial','promotion','demotion','restoration')),
  constraint ck_level_assignments__source check (source in ('panel_admission','criteria_automatic','promotion_decision','appeal_decision')),
  constraint ck_level_assignments__initial check ((direction = 'initial') = (previous_level_code is null)),
  constraint ck_level_assignments__criteria_version check (source not in ('criteria_automatic','promotion_decision') or criteria_version_id is not null),
  -- X13, C18: the only path down (and every restoration) is a published 18 appeal decision.
  constraint ck_level_assignments__appeal_authority check (
    (direction not in ('demotion','restoration') and source <> 'appeal_decision')
    or (source = 'appeal_decision' and authorised_by_dr_id is not null))
);
create index ix_level_assignments__practitioner_id__field_id__effective_at on record.level_assignments (practitioner_id, field_id, effective_at);
comment on table record.level_assignments is 'Append-only level history per practitioner and field; every row has a DR (19 §2.2, §3.11). class:append_only; scope:owner+staff; retention:record_core';
create trigger level_assignments__append_only before update or delete on record.level_assignments
  for each row execute function platform.forbid_mutation();
create trigger level_assignments__no_truncate before truncate on record.level_assignments
  for each statement execute function platform.forbid_mutation();

-- Rank arithmetic (19 §3.11): one rank up for a promotion, down only by an appeal decision, previous level = the
-- latest assignment in the field.
create function record.level_assignments_direction_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_rank int;
  v_prev_rank int;
  v_latest text;
begin
  select d.rank into v_rank from record.level_definitions d where d.level_code = new.level_code;
  select d.rank into v_prev_rank from record.level_definitions d where d.level_code = new.previous_level_code;
  select a.level_code into v_latest from record.level_assignments a
   where a.practitioner_id = new.practitioner_id and a.field_id = new.field_id
   order by a.effective_at desc, a.recorded_at desc, a.id desc limit 1;
  if new.previous_level_code is distinct from v_latest then
    raise exception 'RECORD.LEVEL_PREVIOUS_MISMATCH: previous level % is not the current level %', new.previous_level_code, v_latest
      using errcode = 'P0001';
  end if;
  if new.direction = 'demotion' and not (v_rank < v_prev_rank and new.source = 'appeal_decision') then
    raise exception 'RECORD.LEVEL_LOWERED_ONLY_VIA_APPEAL: a demotion needs a lower rank and an appeal decision' using errcode = 'P0001';
  end if;
  if new.direction in ('promotion','restoration') and not (v_rank > v_prev_rank) then
    raise exception 'RECORD.LEVEL_DIRECTION_INVALID: % must raise the rank', new.direction using errcode = 'P0001';
  end if;
  if new.direction = 'promotion' and new.source <> 'appeal_decision' and v_rank <> v_prev_rank + 1 then
    raise exception 'RECORD.LEVEL_DIRECTION_INVALID: promotions move one rank at a time' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger level_assignments__direction_check before insert on record.level_assignments
  for each row execute function record.level_assignments_direction_check();

create table record.current_levels (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  field_id uuid not null,
  level_code text not null,
  level_rank int not null,
  level_assignment_id uuid not null,
  since timestamptz not null,
  constraint pk_current_levels primary key (id),
  constraint uq_current_levels__practitioner_id__field_id unique (practitioner_id, field_id),
  constraint fk_current_levels__level_code foreign key (level_code) references record.level_definitions (level_code),
  constraint fk_current_levels__level_assignment_id foreign key (level_assignment_id) references record.level_assignments (id),
  constraint ck_current_levels__level_rank check (level_rank between 1 and 5)
);
comment on table record.current_levels is 'Projection of the latest assignment per practitioner and field (19 §2.2). class:projection; scope:owner+staff+system; retention:projection';

create table record.level_progress (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  field_id uuid not null,
  target_level_code text not null,
  criteria_version_id uuid not null,
  criteria_results jsonb not null,
  all_met boolean not null,
  evaluated_at timestamptz not null default now(),
  under_review_note text,
  constraint pk_level_progress primary key (id),
  constraint uq_level_progress__practitioner_id__field_id__target unique (practitioner_id, field_id, target_level_code),
  constraint fk_level_progress__target_level_code foreign key (target_level_code) references record.level_definitions (level_code),
  constraint fk_level_progress__criteria_version_id foreign key (criteria_version_id) references record.level_criteria_versions (id),
  constraint ck_level_progress__criteria_results check (jsonb_typeof(criteria_results) = 'array'),
  constraint ck_level_progress__under_review_note check (under_review_note in ('challenge_open','account_review_open'))
);
comment on table record.level_progress is 'Latest evaluation of the next level per practitioner and field (19 §2.2). class:projection; scope:owner+staff; retention:projection';

-- ---------------------------------------------------------------------------------------------------------
-- Record settings, descriptions (tenant), entries, visibilities, public handles
-- ---------------------------------------------------------------------------------------------------------
create table record.record_settings (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  record_ref text not null,
  default_visibility text not null default 'private',
  public_sections text[] not null default '{masthead}',
  show_hours boolean not null default false,
  show_review_summaries_publicly boolean not null default false,
  hidden_credential_ids uuid[] not null default '{}',
  pause_new_public_sharing boolean not null default false,
  pause_reason_account_review_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lock_version int not null default 0,
  constraint pk_record_settings primary key (id),
  constraint uq_record_settings__practitioner_id unique (practitioner_id),
  constraint uq_record_settings__record_ref unique (record_ref),
  constraint ck_record_settings__record_ref check (record_ref ~ '^RC-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_record_settings__default_visibility check (default_visibility in ('private','link','public')),
  constraint ck_record_settings__public_sections check (
    public_sections <@ array['masthead','credentials','levels','engagements','review_outcomes','reference_letters','qualifications']::text[]
    and 'masthead' = any (public_sections)),
  constraint ck_record_settings__pause check (not pause_new_public_sharing or pause_reason_account_review_id is not null)
);
comment on table record.record_settings is 'Per-practitioner Record defaults (19 §2.2). class:mutable; scope:owner+staff; retention:account_pii';
create trigger record_settings__touch before insert or update on record.record_settings for each row execute function record.touch();

create table record.record_descriptions (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  engagement_id uuid not null,
  version_no int not null,
  kind text not null,
  status text not null,
  title text not null,
  sector_label text not null,
  scope_note text,
  named_credit_allowed boolean not null default false,
  client_display_name text,
  proposed_by_user_id uuid,
  decided_by_user_id uuid,
  decided_at timestamptz,
  decision_dr_id uuid,
  decline_note text,
  approval_due_on date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_record_descriptions primary key (id),
  constraint uq_record_descriptions__lab_org_id__id unique (lab_org_id, id),
  constraint uq_record_descriptions__lab_org_id__engagement_id__version_no unique (lab_org_id, engagement_id, version_no),
  constraint ck_record_descriptions__version_no check (version_no > 0),
  constraint ck_record_descriptions__kind check (kind in ('sector_default','client_description')),
  constraint ck_record_descriptions__status check (status in ('proposed','approved','declined','lapsed','superseded')),
  constraint ck_record_descriptions__sector_default check (kind <> 'sector_default' or (status in ('approved','superseded') and not named_credit_allowed)),
  constraint ck_record_descriptions__title check (char_length(title) between 10 and 140),
  constraint ck_record_descriptions__sector_label check (char_length(sector_label) between 1 and 120),
  constraint ck_record_descriptions__scope_note check (char_length(scope_note) <= 400),
  constraint ck_record_descriptions__named_credit check (named_credit_allowed = (client_display_name is not null)),
  constraint ck_record_descriptions__client_display_name check (char_length(client_display_name) <= 200),
  constraint ck_record_descriptions__decline_note check (char_length(decline_note) between 1 and 500),
  constraint ck_record_descriptions__declined check (status <> 'declined' or (decline_note is not null and decision_dr_id is not null)),
  constraint ck_record_descriptions__client_approved check (
    kind <> 'client_description' or status not in ('approved','superseded') or (decision_dr_id is not null and decided_at is not null)),
  constraint ck_record_descriptions__proposed check (status <> 'proposed' or approval_due_on is not null)
);
-- REC-13 (record.one_effective_description): one effective (approved) and one open proposal per engagement.
create unique index uq_record_descriptions__one_effective on record.record_descriptions (lab_org_id, engagement_id) where status = 'approved';
create unique index uq_record_descriptions__one_proposed on record.record_descriptions (lab_org_id, engagement_id) where status = 'proposed';
create index ix_record_descriptions__engagement_id__status on record.record_descriptions (engagement_id, status);
create index ix_record_descriptions__lab_org_id__status on record.record_descriptions (lab_org_id, status);
comment on table record.record_descriptions is 'NDA-safe engagement descriptions and named-credit permission (19 §2.2, §3.2; C11, C13). class:versioned_document (immutable once approved, declined or lapsed; approved -> superseded only); scope:tenant+owner(bound)+staff; retention:record_core';
create trigger record_descriptions__set_audit_columns before insert or update on record.record_descriptions
  for each row execute function platform.set_audit_columns();

create function record.record_descriptions_freeze()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_exempt constant text[] := array['status','updated_at','updated_by','lock_version'];
begin
  if tg_op = 'DELETE' then
    raise exception 'RECORD.DESCRIPTION_FROZEN: descriptions are never deleted' using errcode = 'restrict_violation';
  end if;
  if old.status = 'proposed' then
    if new.status not in ('proposed','approved','declined','lapsed') then
      raise exception 'RECORD.DESCRIPTION_TRANSITION_INVALID: proposed -> %', new.status using errcode = 'P0001';
    end if;
    if (new.lab_org_id, new.engagement_id, new.version_no, new.kind) is distinct from (old.lab_org_id, old.engagement_id, old.version_no, old.kind) then
      raise exception 'RECORD.DESCRIPTION_FROZEN: identity columns never change' using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  if old.status = 'approved' and new.status = 'superseded'
     and (pg_catalog.to_jsonb(new) - v_exempt) = (pg_catalog.to_jsonb(old) - v_exempt) then
    return new;
  end if;
  raise exception 'RECORD.DESCRIPTION_FROZEN: a % description is immutable', old.status using errcode = 'restrict_violation';
end;
$$;
create trigger record_descriptions__freeze before update or delete on record.record_descriptions
  for each row execute function record.record_descriptions_freeze();

create table record.record_entries (
  id uuid not null default app.uuid_v7(),
  lineage_id uuid not null,
  version_no int not null default 1,
  practitioner_id uuid not null,
  entry_type text not null,
  status text not null,
  source_type text not null,
  source_id uuid not null,
  field_id uuid,
  engagement_id uuid,
  record_description_id uuid,
  description_state text,
  role text,
  started_on date,
  ended_on date,
  facts jsonb not null,
  facts_schema_version int not null default 1,
  supersedes_id uuid,
  superseded_by_id uuid,
  supersede_reason text,
  supersede_dr_id uuid,
  finalised_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_record_entries primary key (id),
  constraint uq_record_entries__lineage_id__version_no unique (lineage_id, version_no),
  constraint uq_record_entries__source unique (source_type, source_id, version_no),
  constraint fk_record_entries__record_description_id foreign key (record_description_id) references record.record_descriptions (id),
  constraint fk_record_entries__supersedes_id foreign key (supersedes_id) references record.record_entries (id),
  constraint fk_record_entries__superseded_by_id foreign key (superseded_by_id) references record.record_entries (id) deferrable initially deferred,
  constraint ck_record_entries__version_no check (version_no > 0),
  constraint ck_record_entries__lineage check ((version_no = 1) = (lineage_id = id) and (version_no = 1) = (supersedes_id is null)),
  constraint ck_record_entries__entry_type check (entry_type in ('engagement','qualification','level','reference_letter')),
  constraint ck_record_entries__status check (status in ('in_progress','final','superseded')),
  constraint ck_record_entries__in_progress check (status <> 'in_progress' or entry_type = 'engagement'),
  constraint ck_record_entries__source_type check (source_type in ('placement','qualification_result','level_assignment','reference_letter')),
  constraint ck_record_entries__source_matches check (
    (entry_type, source_type) in (('engagement','placement'),('qualification','qualification_result'),('level','level_assignment'),('reference_letter','reference_letter'))),
  constraint ck_record_entries__engagement check ((entry_type = 'engagement') = (engagement_id is not null)),
  constraint ck_record_entries__description_state check (description_state in ('pending_client','resolved')),
  constraint ck_record_entries__description_state_engagement check (entry_type = 'engagement' or description_state is null),
  constraint ck_record_entries__role check (role in ('practitioner','referee','standards_author','panel_lead')),
  constraint ck_record_entries__dates check (ended_on is null or started_on is null or ended_on >= started_on),
  constraint ck_record_entries__facts check (jsonb_typeof(facts) = 'object'),
  -- REC-3 (record.no_pay_on_record).
  constraint ck_record_entries__facts_no_pay check (record.facts_have_no_pay_keys(facts)),
  constraint ck_record_entries__final check (status = 'in_progress' or finalised_at is not null),
  constraint ck_record_entries__supersede_reason check (supersede_reason in ('challenge_outcome','description_approved','named_credit_changed','appeal_remedy','data_correction')),
  constraint ck_record_entries__superseding check (supersedes_id is null or (supersede_reason is not null and supersede_dr_id is not null)),
  constraint ck_record_entries__superseded check ((status = 'superseded') = (superseded_by_id is not null))
);
create index ix_record_entries__practitioner_id__status on record.record_entries (practitioner_id, status);
create index ix_record_entries__lineage_id__version_no on record.record_entries (lineage_id, version_no);
create index ix_record_entries__engagement_id on record.record_entries (engagement_id) where engagement_id is not null;
comment on table record.record_entries is 'One fact on the Practice Record (19 §2.2, §3.1; C11). class:versioned_document (mutable while in_progress; final rows only move to superseded); scope:owner+staff, public via visibility; retention:record_core. Written by system commands from upstream events only (REC-1)';
create trigger record_entries__set_audit_columns before insert or update on record.record_entries
  for each row execute function platform.set_audit_columns();

-- REC-2 (record.final_entry_immutable): a final entry never changes; it can only be superseded by a new version.
create function record.record_entries_freeze()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_exempt constant text[] := array['status','superseded_by_id','updated_at','updated_by','lock_version'];
begin
  if tg_op = 'DELETE' then
    raise exception 'RECORD.ENTRY_FROZEN: Record entries are never deleted' using errcode = 'restrict_violation';
  end if;
  if (new.id, new.lineage_id, new.version_no, new.practitioner_id, new.entry_type, new.source_type, new.source_id)
     is distinct from (old.id, old.lineage_id, old.version_no, old.practitioner_id, old.entry_type, old.source_type, old.source_id) then
    raise exception 'RECORD.ENTRY_FROZEN: identity columns never change' using errcode = 'restrict_violation';
  end if;
  if old.status = 'in_progress' then
    if new.status not in ('in_progress','final') then
      raise exception 'RECORD.ENTRY_TRANSITION_INVALID: in_progress -> %', new.status using errcode = 'P0001';
    end if;
    return new;
  end if;
  if old.status = 'final' and new.status in ('final','superseded')
     and (pg_catalog.to_jsonb(new) - v_exempt) = (pg_catalog.to_jsonb(old) - v_exempt)
     and (old.superseded_by_id is null) then
    return new;
  end if;
  raise exception 'RECORD.ENTRY_FROZEN: a % entry is immutable; corrections are new versions', old.status using errcode = 'restrict_violation';
end;
$$;
create trigger record_entries__freeze before update or delete on record.record_entries
  for each row execute function record.record_entries_freeze();

create table record.entry_visibilities (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  lineage_id uuid not null,
  visibility text not null default 'private',
  show_client_name boolean not null default false,
  show_outcome_reason boolean not null default false,
  show_hours boolean not null default false,
  updated_at timestamptz not null default now(),
  lock_version int not null default 0,
  constraint pk_entry_visibilities primary key (id),
  constraint uq_entry_visibilities__lineage_id unique (lineage_id),
  constraint ck_entry_visibilities__visibility check (visibility in ('private','link','public'))
);
create index ix_entry_visibilities__practitioner_id on record.entry_visibilities (practitioner_id);
comment on table record.entry_visibilities is 'Per-lineage visibility and display opt-ins (19 §2.2; C15 default private). class:mutable; scope:owner+staff; retention:record_core';

-- C13 (record.client_name_requires_permission_and_opt_in): the client name can be switched on only when the current
-- version of the lineage is bound to a description that allows named credit.
create function record.entry_visibilities_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  if tg_op = 'UPDATE' and new.lock_version is not distinct from old.lock_version then
    new.lock_version := old.lock_version + 1;
  end if;
  if new.show_client_name and not exists (
       select 1 from record.record_entries e
         join record.record_descriptions d on d.id = e.record_description_id
        where e.lineage_id = new.lineage_id and e.status in ('in_progress','final') and d.named_credit_allowed) then
    raise exception 'RECORD.NAMED_CREDIT_NOT_ALLOWED: the client has not allowed named credit for this engagement' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger entry_visibilities__guard before insert or update on record.entry_visibilities
  for each row execute function record.entry_visibilities_guard();

create table record.public_handles (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  handle text not null,
  status text not null default 'disabled',
  is_indexable boolean not null default false,
  previous_handles text[] not null default '{}',
  enabled_at timestamptz,
  disabled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lock_version int not null default 0,
  constraint pk_public_handles primary key (id),
  constraint uq_public_handles__practitioner_id unique (practitioner_id),
  -- Mirrors 11's ck_practitioners__handle (35 R-014).
  constraint ck_public_handles__handle check (handle ~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$'),
  constraint ck_public_handles__status check (status in ('enabled','disabled','released')),
  constraint ck_public_handles__enabled check (status <> 'enabled' or enabled_at is not null)
);
create unique index uq_public_handles__handle on record.public_handles (lower(handle));
comment on table record.public_handles is 'Publication state of /r/<handle> (19 §2.2, §3.4; C15 not indexed by default). class:mutable; scope:owner, public through record.public_record(); retention:record_core';
create trigger public_handles__touch before insert or update on record.public_handles for each row execute function record.touch();

-- ---------------------------------------------------------------------------------------------------------
-- Sharing: snapshots (append-only except render), links, items
-- ---------------------------------------------------------------------------------------------------------
create table record.record_snapshots (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  sections text[] not null,
  entry_ids uuid[] not null default '{}',
  letter_ids uuid[] not null default '{}',
  file_id uuid,
  render_status text not null default 'queued',
  is_mvp_basic boolean not null default false,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_record_snapshots primary key (id),
  constraint ck_record_snapshots__sections check (cardinality(sections) >= 1),
  constraint ck_record_snapshots__render_status check (render_status in ('queued','rendered','failed')),
  constraint ck_record_snapshots__rendered check (render_status <> 'rendered' or file_id is not null)
);
create index ix_record_snapshots__practitioner_id on record.record_snapshots (practitioner_id);
comment on table record.record_snapshots is 'Issued Record PDFs (19 §2.2, §3.10). class:insert_only_render (insert-only; render_status queued -> rendered|failed and file_id are the one guarded write); scope:owner; retention:record_documents';

create function record.record_snapshots_render_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'APPEND_ONLY_VIOLATION: DELETE on record.record_snapshots is not allowed' using errcode = 'restrict_violation';
  end if;
  if old.render_status = 'queued' and new.render_status in ('rendered','failed')
     and (pg_catalog.to_jsonb(new) - array['render_status','file_id']) = (pg_catalog.to_jsonb(old) - array['render_status','file_id'])
     and (old.file_id is null) then
    return new;
  end if;
  raise exception 'APPEND_ONLY_VIOLATION: a snapshot only moves queued -> rendered or failed' using errcode = 'restrict_violation';
end;
$$;
create trigger record_snapshots__render_status_only before update or delete on record.record_snapshots
  for each row execute function record.record_snapshots_render_only();
create trigger record_snapshots__no_truncate before truncate on record.record_snapshots
  for each statement execute function platform.forbid_mutation();

create table record.share_links (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  kind text not null,
  token_sha256 char(64) not null,
  token_ciphertext bytea not null,
  sections text[] not null default '{}',
  expires_at timestamptz,
  max_views int,
  view_count int not null default 0,
  last_viewed_at timestamptz,
  status text not null default 'active',
  revoked_at timestamptz,
  record_snapshot_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lock_version int not null default 0,
  constraint pk_share_links primary key (id),
  constraint uq_share_links__token_sha256 unique (token_sha256),
  constraint fk_share_links__record_snapshot_id foreign key (record_snapshot_id) references record.record_snapshots (id),
  constraint ck_share_links__kind check (kind in ('private_link','pdf_only')),
  constraint ck_share_links__pdf check ((kind = 'pdf_only') = (record_snapshot_id is not null)),
  constraint ck_share_links__token_sha256 check (token_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_share_links__max_views check (max_views > 0),
  constraint ck_share_links__view_count check (view_count >= 0 and (max_views is null or view_count <= max_views)),
  constraint ck_share_links__status check (status in ('active','revoked','expired')),
  constraint ck_share_links__revoked check ((status = 'revoked') = (revoked_at is not null))
);
create index ix_share_links__practitioner_id__status on record.share_links (practitioner_id, status);
create index ix_share_links__expires_at on record.share_links (expires_at) where status = 'active';
comment on table record.share_links is 'Private links and PDF-only shares (19 §2.2, §3.3). class:mutable (terminal revoked/expired; hard-deleted by app_retention after the ephemeral period); scope:owner, resolved through record.share_link(); retention:ephemeral';
create trigger share_links__touch before insert or update on record.share_links for each row execute function record.touch();

create function record.share_links_terminal()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status in ('revoked','expired') and (pg_catalog.to_jsonb(new) - array['updated_at','lock_version']) is distinct from (pg_catalog.to_jsonb(old) - array['updated_at','lock_version']) then
    raise exception 'RECORD.LINK_TERMINAL: a % link never changes', old.status using errcode = 'restrict_violation';
  end if;
  if (new.token_sha256, new.token_ciphertext, new.kind, new.practitioner_id) is distinct from (old.token_sha256, old.token_ciphertext, old.kind, old.practitioner_id) then
    raise exception 'RECORD.LINK_TERMINAL: token and scope are fixed at creation' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger share_links__terminal before update on record.share_links
  for each row execute function record.share_links_terminal();

create table record.share_link_items (
  id uuid not null default app.uuid_v7(),
  share_link_id uuid not null,
  item_type text not null,
  item_id uuid not null,
  show_client_name boolean not null default false,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_share_link_items primary key (id),
  constraint fk_share_link_items__share_link_id foreign key (share_link_id) references record.share_links (id),
  constraint uq_share_link_items__share_link_id__item_type__item_id unique (share_link_id, item_type, item_id),
  constraint ck_share_link_items__item_type check (item_type in ('record_entry_lineage','reference_letter'))
);
comment on table record.share_link_items is 'Items fixed in a share link (19 §2.2). class:append_only (retention-deletable with the parent link); scope:owner; retention:ephemeral';
create trigger share_link_items__append_only before update or delete on record.share_link_items
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger share_link_items__no_truncate before truncate on record.share_link_items
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- Reference letters (E-37)
-- ---------------------------------------------------------------------------------------------------------
create table record.reference_letter_requests (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  field_id uuid not null,
  purpose text not null,
  addressee_text_sha256 char(64),
  covered_lineage_ids uuid[] not null,
  emphasis_text_sha256 char(64),
  note_to_signer_sha256 char(64),
  signer_user_id uuid,
  signer_assigned_at timestamptz,
  reassignment_count int not null default 0,
  status text not null default 'unassigned',
  sign_by_on date,
  decline_reason_code text,
  decline_text_sha256 char(64),
  alternative_offered text,
  decided_dr_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lock_version int not null default 0,
  constraint pk_reference_letter_requests primary key (id),
  constraint ck_reference_letter_requests__purpose check (purpose in ('job_application','licensing_body','academic','general')),
  constraint ck_reference_letter_requests__hashes check (
    (addressee_text_sha256 is null or addressee_text_sha256 ~ '^[0-9a-f]{64}$')
    and (emphasis_text_sha256 is null or emphasis_text_sha256 ~ '^[0-9a-f]{64}$')
    and (note_to_signer_sha256 is null or note_to_signer_sha256 ~ '^[0-9a-f]{64}$')
    and (decline_text_sha256 is null or decline_text_sha256 ~ '^[0-9a-f]{64}$')),
  constraint ck_reference_letter_requests__covered check (cardinality(covered_lineage_ids) >= 1),
  constraint ck_reference_letter_requests__reassignment_count check (reassignment_count >= 0),
  constraint ck_reference_letter_requests__status check (status in ('unassigned','with_signer','drafting','signed','declined','withdrawn')),
  constraint ck_reference_letter_requests__signer check (status in ('unassigned','withdrawn') or signer_user_id is not null),
  constraint ck_reference_letter_requests__signer_assigned check ((signer_user_id is null) = (signer_assigned_at is null)),
  constraint ck_reference_letter_requests__decline_reason_code check (decline_reason_code in ('client_terms_limit_detail','insufficient_shared_work','conflict_of_interest','other')),
  constraint ck_reference_letter_requests__alternative_offered check (alternative_offered in ('sector_only_letter','other_signer')),
  -- E-37 "always with a reason, plus an alternative".
  constraint ck_reference_letter_requests__declined check (
    status <> 'declined' or (decline_reason_code is not null and decline_text_sha256 is not null and alternative_offered is not null and decided_dr_id is not null)),
  constraint ck_reference_letter_requests__signed check (status <> 'signed' or decided_dr_id is not null)
);
create index ix_reference_letter_requests__signer_user_id__status on record.reference_letter_requests (signer_user_id, status);
create index ix_reference_letter_requests__practitioner_id on record.reference_letter_requests (practitioner_id);
comment on table record.reference_letter_requests is 'Reference letter requests (19 §2.2, §3.7). class:mutable; scope:owner+signer+staff; retention:record_core';
create trigger reference_letter_requests__touch before insert or update on record.reference_letter_requests for each row execute function record.touch();

create table record.reference_letters (
  id uuid not null default app.uuid_v7(),
  request_id uuid not null,
  status text not null default 'draft',
  template_version text not null,
  draft_body text,
  claims jsonb not null default '[]',
  body_sha256 char(64),
  signer_user_id uuid,
  signer_role_label text,
  signature_typed_name_sha256 char(64),
  signed_at timestamptz,
  signed_dr_id uuid,
  pdf_file_id uuid,
  record_entry_lineage_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lock_version int not null default 0,
  constraint pk_reference_letters primary key (id),
  constraint fk_reference_letters__request_id foreign key (request_id) references record.reference_letter_requests (id),
  constraint uq_reference_letters__request_id unique (request_id),
  constraint ck_reference_letters__status check (status in ('draft','signed')),
  constraint ck_reference_letters__template_version check (char_length(template_version) between 1 and 40),
  constraint ck_reference_letters__draft_body check (char_length(draft_body) <= 20000),
  constraint ck_reference_letters__claims check (jsonb_typeof(claims) = 'array'),
  constraint ck_reference_letters__hashes check (
    (body_sha256 is null or body_sha256 ~ '^[0-9a-f]{64}$') and (signature_typed_name_sha256 is null or signature_typed_name_sha256 ~ '^[0-9a-f]{64}$')),
  constraint ck_reference_letters__signer_role_label check (char_length(signer_role_label) <= 200),
  constraint ck_reference_letters__signed check (
    status <> 'signed' or (body_sha256 is not null and signer_user_id is not null and signed_at is not null
                           and signed_dr_id is not null and draft_body is null and jsonb_array_length(claims) >= 1))
);
comment on table record.reference_letters is 'Letter documents drafted from Record facts, then signed and frozen (19 §2.2, §3.8). class:versioned_document (draft mutable by signer; signed immutable except the rendered PDF id); scope:owner+signer; retention:record_documents';
create trigger reference_letters__touch before insert or update on record.reference_letters for each row execute function record.touch();

create function record.reference_letters_freeze()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'signed' then
      raise exception 'RECORD.LETTER_FROZEN: a signed letter is never deleted' using errcode = 'restrict_violation';
    end if;
    return old;
  end if;
  if old.status = 'signed'
     and ((pg_catalog.to_jsonb(new) - array['pdf_file_id','record_entry_lineage_id','updated_at','lock_version'])
          is distinct from (pg_catalog.to_jsonb(old) - array['pdf_file_id','record_entry_lineage_id','updated_at','lock_version'])
          or (old.pdf_file_id is not null and new.pdf_file_id is distinct from old.pdf_file_id)
          or (old.record_entry_lineage_id is not null and new.record_entry_lineage_id is distinct from old.record_entry_lineage_id)) then
    raise exception 'RECORD.LETTER_FROZEN: a signed letter is never edited' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger reference_letters__freeze before update or delete on record.reference_letters
  for each row execute function record.reference_letters_freeze();

-- ---------------------------------------------------------------------------------------------------------
-- Verify codes (Ed25519 via 26's ArtifactSigner; key registry platform.signing_keys, 35 R-079)
-- ---------------------------------------------------------------------------------------------------------
create table record.verify_codes (
  id uuid not null default app.uuid_v7(),
  code char(9) not null,
  practitioner_id uuid not null,
  target_type text not null,
  target_id uuid not null,
  lineage_id uuid,
  status text not null default 'valid',
  revoked_reason text,
  superseded_by_id uuid,
  status_changed_at timestamptz,
  issued_at timestamptz not null default now(),
  signing_key_ref text not null,
  payload_schema_version int not null default 1,
  payload_sha256 char(64) not null,
  payload_text_sha256 char(64),
  signature bytea not null,
  fingerprint text not null,
  valid_at_issue_only boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lock_version int not null default 0,
  constraint pk_verify_codes primary key (id),
  constraint uq_verify_codes__code unique (code),
  constraint uq_verify_codes__target_type__target_id unique (target_type, target_id),
  constraint fk_verify_codes__signing_key_ref foreign key (signing_key_ref) references platform.signing_keys (key_ref),
  constraint fk_verify_codes__superseded_by_id foreign key (superseded_by_id) references record.verify_codes (id),
  constraint ck_verify_codes__code check (code ~ '^[0-9A-HJKMNP-TV-Z]{9}$'),
  constraint ck_verify_codes__target_type check (target_type in ('record_entry','reference_letter','record_snapshot')),
  constraint ck_verify_codes__lineage check ((target_type = 'record_entry') = (lineage_id is not null)),
  constraint ck_verify_codes__status check (status in ('valid','revoked','superseded')),
  constraint ck_verify_codes__revoked_reason check (revoked_reason in ('owner_withdrew','account_deleted','issued_in_error')),
  constraint ck_verify_codes__revoked check ((status = 'revoked') = (revoked_reason is not null)),
  constraint ck_verify_codes__superseded check ((status = 'superseded') = (superseded_by_id is not null)),
  constraint ck_verify_codes__changed check (status = 'valid' or status_changed_at is not null),
  constraint ck_verify_codes__payload_sha256 check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_verify_codes__payload_text_sha256 check (payload_text_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_verify_codes__signature check (octet_length(signature) = 64),
  constraint ck_verify_codes__fingerprint check (fingerprint ~ '^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){7}$'),
  constraint ck_verify_codes__valid_at_issue_only check (not valid_at_issue_only or target_type = 'reference_letter')
);
create index ix_verify_codes__practitioner_id on record.verify_codes (practitioner_id);
create index ix_verify_codes__lineage_id on record.verify_codes (lineage_id) where lineage_id is not null;
comment on table record.verify_codes is 'Verify codes with Ed25519 signatures (19 §2.2, §3.6). class:mutable (status only; terminal states; signature columns immutable); scope:owner+staff, public through record.verify_code(); retention:record_core';
comment on column record.verify_codes.signing_key_ref is 'internal: platform.signing_keys(key_ref) with purpose record (kernel FK, 35 R-021, R-079)';
create trigger verify_codes__touch before insert or update on record.verify_codes for each row execute function record.touch();

-- REC-16 (record.in_progress_not_shareable): a code is issued only for a final entry whose description is resolved, a
-- signed letter, or a rendered non-MVP snapshot (19 §3.6).
create function record.verify_codes_issue_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status <> 'valid' then
    raise exception 'RECORD.CODE_TARGET_NOT_ELIGIBLE: codes are issued valid' using errcode = 'P0001';
  end if;
  if new.target_type = 'record_entry' and not exists (
       select 1 from record.record_entries e
        where e.id = new.target_id and e.status = 'final' and e.lineage_id = new.lineage_id and e.practitioner_id = new.practitioner_id
          and (e.entry_type <> 'engagement' or e.description_state = 'resolved')) then
    raise exception 'RECORD.CODE_TARGET_NOT_ELIGIBLE: the entry is not final with a resolved description' using errcode = 'P0001';
  elsif new.target_type = 'reference_letter' and not exists (
       select 1 from record.reference_letters l join record.reference_letter_requests r on r.id = l.request_id
        where l.id = new.target_id and l.status = 'signed' and r.practitioner_id = new.practitioner_id) then
    raise exception 'RECORD.CODE_TARGET_NOT_ELIGIBLE: the letter is not signed' using errcode = 'P0001';
  elsif new.target_type = 'record_snapshot' and not exists (
       select 1 from record.record_snapshots s
        where s.id = new.target_id and s.render_status = 'rendered' and not s.is_mvp_basic and s.practitioner_id = new.practitioner_id) then
    raise exception 'RECORD.CODE_TARGET_NOT_ELIGIBLE: the snapshot is not a rendered full PDF' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger verify_codes__issue_guard before insert on record.verify_codes
  for each row execute function record.verify_codes_issue_guard();

-- Terminal states; signature columns immutable always (19 §2.2 verify_codes__terminal). The re-sign job
-- (record.resign_codes after a key compromise) issues a new code row and supersedes the old one.
create function record.verify_codes_terminal()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'RECORD.CODE_TERMINAL: verify codes are never deleted (codes are never reused)' using errcode = 'restrict_violation';
  end if;
  if (new.id, new.code, new.practitioner_id, new.target_type, new.target_id, new.lineage_id, new.issued_at, new.signing_key_ref,
      new.payload_schema_version, new.payload_sha256, new.payload_text_sha256, new.signature, new.fingerprint)
     is distinct from
     (old.id, old.code, old.practitioner_id, old.target_type, old.target_id, old.lineage_id, old.issued_at, old.signing_key_ref,
      old.payload_schema_version, old.payload_sha256, old.payload_text_sha256, old.signature, old.fingerprint) then
    raise exception 'RECORD.CODE_TERMINAL: signature columns never change' using errcode = 'restrict_violation';
  end if;
  if old.status <> 'valid' and (pg_catalog.to_jsonb(new) - array['updated_at','lock_version']) is distinct from (pg_catalog.to_jsonb(old) - array['updated_at','lock_version']) then
    raise exception 'RECORD.CODE_TERMINAL: a % code never changes', old.status using errcode = 'restrict_violation';
  end if;
  if old.valid_at_issue_only and not new.valid_at_issue_only then
    raise exception 'RECORD.CODE_TERMINAL: valid_at_issue_only is never cleared' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger verify_codes__terminal before update or delete on record.verify_codes
  for each row execute function record.verify_codes_terminal();

-- Erasable companion texts (letter bodies, addressees, notes, signed verify payloads), 00 §8.4.
create table record.record_texts (
  id uuid not null default app.uuid_v7(),
  text_sha256 char(64) not null,
  salt bytea not null,
  kind text not null,
  body text not null,
  practitioner_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_record_texts primary key (id),
  constraint uq_record_texts__text_sha256 unique (text_sha256),
  constraint ck_record_texts__text_sha256 check (text_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_record_texts__salt check (octet_length(salt) = 16),
  constraint ck_record_texts__hash check (text_sha256 = encode(sha256(salt || convert_to(body, 'UTF8')), 'hex')),
  constraint ck_record_texts__kind check (kind in ('letter_body','addressee','emphasis','note_to_signer','decline_text','verify_payload','typed_signature','promotion_reason')),
  constraint ck_record_texts__body check (char_length(body) <= 100000)
);
create index ix_record_texts__practitioner_id on record.record_texts (practitioner_id);
comment on table record.record_texts is 'Erasable companion texts referenced by hash (19 §2.2; 00 §8.4). class:append_only (retention-deletable by app_retention only); scope:owner+signer+staff via queries; retention:record_text';
create trigger record_texts__append_only before update or delete on record.record_texts
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger record_texts__no_truncate before truncate on record.record_texts
  for each statement execute function platform.forbid_mutation();

-- REC-17 (record.verify_lookup_stores_no_personal_data): counts only, no IP, referrer or user agent.
create table record.verify_lookup_counts (
  id uuid not null default app.uuid_v7(),
  verify_code_id uuid,
  lookup_on date not null,
  result text not null,
  lookup_count int not null default 0,
  constraint pk_verify_lookup_counts primary key (id),
  constraint fk_verify_lookup_counts__verify_code_id foreign key (verify_code_id) references record.verify_codes (id),
  constraint ck_verify_lookup_counts__result check (result in ('valid','revoked','superseded','unavailable','not_found','rate_limited')),
  constraint ck_verify_lookup_counts__lookup_count check (lookup_count >= 0),
  constraint ck_verify_lookup_counts__code check ((verify_code_id is null) = (result in ('not_found','rate_limited')))
);
create unique index uq_verify_lookup_counts__code_day_result on record.verify_lookup_counts
  (coalesce(verify_code_id, '00000000-0000-0000-0000-000000000000'::uuid), lookup_on, result);
comment on table record.verify_lookup_counts is 'Daily verify lookup counts per code and result (19 §2.2). class:projection (counter upserts); scope:owner+staff; retention:record_core';

-- ---------------------------------------------------------------------------------------------------------
-- Public resolvers (security definer; 19 §4.3, §4.4, §6.2)
-- ---------------------------------------------------------------------------------------------------------

-- VerifyCode: normalised lookup (00 §3.3, 35 R-015), counted by day and result, facts only as the state allows.
create function record.verify_code(p_code text)
returns table (state text, code text, target_type text, issued_at timestamptz, status_changed_at timestamptz,
               fingerprint text, signing_key_ref text, payload jsonb, current_code text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_norm text := pg_catalog.translate(pg_catalog.upper(pg_catalog.replace(pg_catalog.replace(coalesce(p_code, ''), '-', ''), ' ', '')), 'ILO', '110');
  c record.verify_codes;
  cur record.verify_codes;
  v_state text;
  v_payload jsonb;
  v_hops int := 0;
begin
  if v_norm !~ '^[0-9A-HJKMNP-TV-Z]{9}$' then
    return query select 'not_found'::text, null::text, null::text, null::timestamptz, null::timestamptz, null::text, null::text, null::jsonb, null::text;
    return;
  end if;
  select * into c from record.verify_codes v where v.code = v_norm;
  if not found then
    v_state := 'not_found';
  elsif c.status = 'revoked' then
    v_state := case when c.revoked_reason = 'account_deleted' then 'unavailable' else 'revoked' end;
  elsif c.status = 'superseded' then
    v_state := 'superseded';
  elsif c.valid_at_issue_only then
    v_state := 'unavailable';
  else
    v_state := 'valid';
  end if;

  insert into record.verify_lookup_counts as lc (verify_code_id, lookup_on, result, lookup_count)
  values (c.id, (pg_catalog.now() at time zone 'UTC')::date, v_state, 1)
  on conflict (coalesce(verify_code_id, '00000000-0000-0000-0000-000000000000'::uuid), lookup_on, result)
  do update set lookup_count = lc.lookup_count + 1;

  if v_state = 'not_found' then
    return query select v_state, null::text, null::text, null::timestamptz, null::timestamptz, null::text, null::text, null::jsonb, null::text;
    return;
  end if;
  if v_state = 'revoked' or (v_state = 'unavailable' and c.target_type <> 'reference_letter') then
    -- C15: no details for revoked or deleted records.
    return query select v_state, c.code::text, c.target_type, null::timestamptz, c.status_changed_at, null::text, null::text, null::jsonb, null::text;
    return;
  end if;
  if v_state = 'unavailable' then
    -- Letters after account deletion: "valid at issue", signer role only, no holder name (35 R-132, provisional).
    select pg_catalog.jsonb_build_object('signer_role_label', l.signer_role_label, 'signed_on', (l.signed_at at time zone 'UTC')::date)
      into v_payload from record.reference_letters l where l.id = c.target_id;
    return query select v_state, c.code::text, c.target_type, c.issued_at, c.status_changed_at, c.fingerprint, c.signing_key_ref, v_payload, null::text;
    return;
  end if;
  cur := c;
  while cur.status = 'superseded' and v_hops < 50 loop
    select * into cur from record.verify_codes v where v.id = cur.superseded_by_id;
    v_hops := v_hops + 1;
  end loop;
  select t.body::jsonb into v_payload from record.record_texts t where t.text_sha256 = cur.payload_text_sha256;
  if v_payload is null then
    return query select 'unavailable'::text, c.code::text, c.target_type, null::timestamptz, c.status_changed_at, null::text, null::text, null::jsonb, null::text;
    return;
  end if;
  return query select v_state, c.code::text, c.target_type, c.issued_at, c.status_changed_at, cur.fingerprint, cur.signing_key_ref,
                      v_payload, case when cur.id <> c.id and cur.status = 'valid' then cur.code::text end;
end;
$$;
comment on function record.verify_code(text) is 'VerifyCode (19 §4.4): valid, superseded, revoked, unavailable or not_found; counts lookups by day and result, never IP or referrer.';

-- ResolveShareLink: an active link shows its items at current versions and counts the view; anything else returns the
-- fixed withdrawn/expired pattern with no name, entry or count (REC-7, C15).
create function record.share_link(p_token text)
returns table (state text, kind text, sections text[], items jsonb)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l record.share_links;
  v_items jsonb;
begin
  select * into l from record.share_links s
   where s.token_sha256 = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
  if not found then
    return query select 'not_found'::text, null::text, null::text[], null::jsonb;
    return;
  end if;
  if l.status = 'active' and l.expires_at is not null and l.expires_at <= pg_catalog.now() then
    update record.share_links set status = 'expired' where id = l.id;
    l.status := 'expired';
  end if;
  if l.status <> 'active' then
    return query select case when l.status = 'revoked' then 'withdrawn' else 'expired' end, null::text, null::text[], null::jsonb;
    return;
  end if;
  update record.share_links
     set view_count = view_count + 1, last_viewed_at = pg_catalog.now(),
         status = case when max_views is not null and view_count + 1 >= max_views then 'expired' else status end
   where id = l.id;
  select coalesce(pg_catalog.jsonb_agg(x order by x ->> 'item_id'), '[]'::jsonb) into v_items from (
    select pg_catalog.jsonb_build_object('item_type', i.item_type, 'item_id', i.item_id, 'entry_type', e.entry_type,
             'version_no', e.version_no, 'started_on', e.started_on, 'ended_on', e.ended_on, 'role', e.role,
             'facts', e.facts - 'hours_logged',
             'client_display_name', case when i.show_client_name and d.named_credit_allowed and v.show_client_name then d.client_display_name end,
             'title', d.title, 'sector_label', d.sector_label) as x
      from record.share_link_items i
      join record.record_entries e on e.lineage_id = i.item_id and e.status = 'final'
      left join record.record_descriptions d on d.id = e.record_description_id
      left join record.entry_visibilities v on v.lineage_id = e.lineage_id
     where i.share_link_id = l.id and i.item_type = 'record_entry_lineage'
    union all
    select pg_catalog.jsonb_build_object('item_type', i.item_type, 'item_id', i.item_id, 'signer_role_label', lt.signer_role_label,
             'signed_on', (lt.signed_at at time zone 'UTC')::date)
      from record.share_link_items i
      join record.reference_letters lt on lt.id = i.item_id and lt.status = 'signed'
     where i.share_link_id = l.id and i.item_type = 'reference_letter') q;
  return query select 'active'::text, l.kind, l.sections, v_items;
end;
$$;
comment on function record.share_link(text) is 'ResolveShareLink (19 §5.2): items of an active link; revoked or expired links leak nothing (REC-7).';

-- GetPublicRecord: the public projection of /r/<handle> (public sections, public final entries; no pay, no hours unless
-- shown, client name only with permission and opt-in; robots flag).
create function record.public_record(p_handle text)
returns table (state text, handle text, is_indexable boolean, public_sections text[], entries jsonb, as_of timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  h record.public_handles;
  s record.record_settings;
  v_entries jsonb;
begin
  select * into h from record.public_handles p where lower(p.handle) = lower(coalesce(p_handle, ''));
  if not found then
    select * into h from record.public_handles p where lower(coalesce(p_handle, '')) = any (p.previous_handles) and p.status = 'enabled';
    if found then
      return query select 'redirect'::text, h.handle, false, null::text[], null::jsonb, null::timestamptz;
      return;
    end if;
    return query select 'not_found'::text, null::text, false, null::text[], null::jsonb, null::timestamptz;
    return;
  end if;
  if h.status = 'released' then
    return query select 'released'::text, null::text, false, null::text[], null::jsonb, null::timestamptz;
    return;
  end if;
  if h.status <> 'enabled' then
    return query select 'not_shared'::text, null::text, false, null::text[], null::jsonb, null::timestamptz;
    return;
  end if;
  select * into s from record.record_settings r where r.practitioner_id = h.practitioner_id;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'lineage_id', e.lineage_id, 'entry_type', e.entry_type, 'version_no', e.version_no, 'field_id', e.field_id,
           'started_on', e.started_on, 'ended_on', e.ended_on, 'role', e.role,
           'facts', case when coalesce(s.show_hours, false) and v.show_hours then e.facts else e.facts - 'hours_logged' end,
           'title', d.title, 'sector_label', d.sector_label,
           'client_display_name', case when d.named_credit_allowed and v.show_client_name then d.client_display_name end)
           order by e.started_on desc nulls last, e.lineage_id), '[]'::jsonb)
    into v_entries
    from record.record_entries e
    join record.entry_visibilities v on v.lineage_id = e.lineage_id and v.visibility = 'public'
    left join record.record_descriptions d on d.id = e.record_description_id
   where e.practitioner_id = h.practitioner_id and e.status = 'final'
     and case e.entry_type when 'engagement' then 'engagements' when 'qualification' then 'qualifications'
                           when 'level' then 'levels' else 'reference_letters' end = any (coalesce(s.public_sections, '{masthead}'));
  return query select 'enabled'::text, h.handle, h.is_indexable, coalesce(s.public_sections, '{masthead}'::text[]), v_entries, pg_catalog.now();
end;
$$;
comment on function record.public_record(text) is 'GetPublicRecord (19 §5.2): public projection of an enabled handle; noindex unless the owner opted in (REC-6).';

-- ---------------------------------------------------------------------------------------------------------
-- Reporting views (19 §2.3; 34 §6.3): invoker + barrier, app_system only
-- ---------------------------------------------------------------------------------------------------------
create view record.rv_levels with (security_invoker = true, security_barrier = true) as
  select a.id as level_assignment_id, a.practitioner_id, a.field_id, a.level_code, d.rank as level_rank, a.previous_level_code,
         a.direction, a.source, a.effective_at,
         lead(a.effective_at) over (partition by a.practitioner_id, a.field_id order by a.effective_at, a.recorded_at, a.id) as valid_to,
         a.recorded_at
    from record.level_assignments a
    join record.level_definitions d on d.level_code = a.level_code;

create view record.rv_promotions with (security_invoker = true, security_barrier = true) as
  select p.id as promotion_application_id, p.field_id, p.target_level_code, c.decision_mode, p.status, p.outcome,
         p.created_at as submitted_at, p.decided_at, p.decision_due_on, p.sla_clock_id,
         case when p.decided_at is null or p.decision_due_on is null then null
              else (p.decided_at at time zone 'UTC')::date <= p.decision_due_on end as decided_within_due,
         exists (select 1 from record.level_assignments a where a.promotion_application_id = p.id and a.source = 'appeal_decision') as later_reversed,
         p.updated_at as recorded_at
    from record.promotion_applications p
    join record.level_criteria_versions c on c.id = p.criteria_version_id;

create view record.rv_letters with (security_invoker = true, security_barrier = true) as
  select r.id as letter_request_id, r.field_id, r.purpose, r.status, r.created_at as requested_at, r.signer_assigned_at,
         l.signed_at, r.sign_by_on, r.decline_reason_code, r.reassignment_count, r.updated_at as recorded_at
    from record.reference_letter_requests r
    left join record.reference_letters l on l.request_id = r.id;

create view record.rv_sharing with (security_invoker = true, security_barrier = true) as
  select s.practitioner_id,
         count(*) filter (where l.status = 'active')::int as active_link_count,
         count(*) filter (where l.status = 'revoked')::int as revoked_link_count,
         coalesce(bool_or(h.status = 'enabled'), false) as has_public_handle,
         greatest(max(l.updated_at), max(h.updated_at), s.updated_at) as recorded_at
    from record.record_settings s
    left join record.share_links l on l.practitioner_id = s.practitioner_id
    left join record.public_handles h on h.practitioner_id = s.practitioner_id
   group by s.practitioner_id, s.updated_at;

create view record.rv_verifications with (security_invoker = true, security_barrier = true) as
  select c.lookup_on, c.result, sum(c.lookup_count)::bigint as lookup_count
    from record.verify_lookup_counts c
   group by c.lookup_on, c.result;

create view record.rv_descriptions with (security_invoker = true, security_barrier = true) as
  select d.engagement_id, d.lab_org_id,
         bool_or(d.kind = 'client_description' and d.status in ('approved','superseded')) as client_description_approved,
         bool_or(d.status = 'lapsed') as proposal_lapsed,
         bool_or(d.status = 'declined') as proposal_declined,
         bool_or(d.named_credit_allowed) as named_credit_allowed_ever,
         max(d.updated_at) as recorded_at
    from record.record_descriptions d
   group by d.engagement_id, d.lab_org_id;

-- ---------------------------------------------------------------------------------------------------------
-- RLS (19 §6.2): writes through writer_record only (no self-service policies)
-- ---------------------------------------------------------------------------------------------------------
do $rls$
declare
  v_table text;
begin
  foreach v_table in array array['level_definitions','level_criteria_versions','level_assignments','current_levels','level_progress',
    'promotion_applications','record_settings','record_descriptions','record_entries','entry_visibilities','public_handles',
    'share_links','share_link_items','record_snapshots','verify_codes','reference_letter_requests','reference_letters',
    'record_texts','verify_lookup_counts'] loop
    execute format('alter table record.%I enable row level security', v_table);
    execute format('alter table record.%I force row level security', v_table);
    execute format('revoke all on record.%I from public, anon, authenticated, app_system, app_retention', v_table);
    execute format('create policy %I on record.%I for select to app_system using (true)', v_table || '__select__system', v_table);
    execute format('create policy %I on record.%I for select to writer_record using (true)', v_table || '__select__writer', v_table);
    execute format('create policy %I on record.%I for insert to writer_record with check (true)', v_table || '__insert__writer', v_table);
    -- Definer resolvers (verify_code, share_link, public_record) run as record_owner under forced RLS.
    execute format('create policy %I on record.%I for select to record_owner using (true)', v_table || '__select__kernel', v_table);
    execute format('grant select on record.%I to app_system, writer_record', v_table);
    execute format('grant insert on record.%I to writer_record', v_table);
  end loop;
  -- Mutable, versioned and projection tables: writer updates (not the append-only ledgers).
  foreach v_table in array array['level_definitions','level_criteria_versions','current_levels','level_progress','promotion_applications',
    'record_settings','record_descriptions','record_entries','entry_visibilities','public_handles','share_links','record_snapshots',
    'verify_codes','reference_letter_requests','reference_letters','verify_lookup_counts'] loop
    execute format('create policy %I on record.%I for update to writer_record using (true) with check (true)', v_table || '__update__writer', v_table);
    execute format('grant update on record.%I to writer_record', v_table);
  end loop;
  -- Projections may be rebuilt (19 §6.2 "truncatable by rebuild").
  foreach v_table in array array['current_levels','level_progress','verify_lookup_counts'] loop
    execute format('create policy %I on record.%I for delete to writer_record using (true)', v_table || '__delete__writer', v_table);
    execute format('grant delete on record.%I to writer_record', v_table);
  end loop;
end
$rls$;

-- Owner reads (practitioner-private tables).
do $owner$
declare
  v_table text;
begin
  foreach v_table in array array['level_assignments','current_levels','level_progress','promotion_applications','record_settings',
    'record_entries','entry_visibilities','public_handles','share_links','record_snapshots','verify_codes','reference_letter_requests','record_texts'] loop
    execute format('create policy %I on record.%I for select to authenticated using (practitioner_id = (select app.practitioner_id())%s)',
                   v_table || '__select__owner', v_table,
                   case when v_table = 'record_texts' then ' and kind <> ''typed_signature''' else '' end);
    execute format('grant select on record.%I to authenticated', v_table);
  end loop;
end
$owner$;

create policy share_link_items__select__owner on record.share_link_items for select to authenticated
  using (exists (select 1 from record.share_links l where l.id = share_link_id and l.practitioner_id = (select app.practitioner_id())));
grant select on record.share_link_items to authenticated;

create policy level_definitions__select__public on record.level_definitions for select to anon, authenticated using (true);
grant select on record.level_definitions to anon, authenticated;
create policy level_criteria_versions__select__public on record.level_criteria_versions for select to anon, authenticated
  using (status in ('published','superseded'));
create policy level_criteria_versions__select__staff on record.level_criteria_versions for select to authenticated
  using ((select app.staff_can('levels:configure')));
grant select on record.level_criteria_versions to anon, authenticated;

create policy level_assignments__select__staff on record.level_assignments for select to authenticated
  using ((select app.staff_can('record:read', null, field_id)));
create policy current_levels__select__staff on record.current_levels for select to authenticated
  using ((select app.staff_can('record:read', null, field_id)));
create policy level_progress__select__staff on record.level_progress for select to authenticated
  using ((select app.staff_can('record:read', null, field_id)));
create policy promotion_applications__select__decider on record.promotion_applications for select to authenticated
  using (assigned_decider_user_id = (select app.uid()));
create policy promotion_applications__select__staff on record.promotion_applications for select to authenticated
  using ((select app.staff_can('levels:decide', null, field_id)));
create policy record_settings__select__staff on record.record_settings for select to authenticated
  using ((select app.staff_can('record:read')));
create policy entry_visibilities__select__staff on record.entry_visibilities for select to authenticated
  using ((select app.staff_can('record:read')));
create policy record_entries__select__staff on record.record_entries for select to authenticated
  using ((select app.staff_can('record:read', null, field_id)));
create policy verify_codes__select__staff on record.verify_codes for select to authenticated
  using ((select app.staff_can('record:read')));

-- Record descriptions: tenant (approvers and project readers), staff proposers, practitioners bound to an effective one.
create policy record_descriptions__select__tenant on record.record_descriptions for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'record_descriptions:approve'))
         or (select app.has_lab_permission(lab_org_id, 'projects:read')));
create policy record_descriptions__select__staff on record.record_descriptions for select to authenticated
  using ((select app.staff_can('record_descriptions:write', lab_org_id)));
create policy record_descriptions__select__owner_bound on record.record_descriptions for select to authenticated
  using (status in ('approved','superseded')
         and exists (select 1 from record.record_entries e
                      where e.record_description_id = record_descriptions.id and e.practitioner_id = (select app.practitioner_id())));
grant select on record.record_descriptions to authenticated;

-- Letters: owner, assigned signer, staff assigners.
create policy reference_letter_requests__select__signer on record.reference_letter_requests for select to authenticated
  using (signer_user_id = (select app.uid()));
create policy reference_letter_requests__select__staff on record.reference_letter_requests for select to authenticated
  using ((select app.staff_can('letters:write', null, field_id)));
create policy reference_letters__select__owner on record.reference_letters for select to authenticated
  using (exists (select 1 from record.reference_letter_requests r
                  where r.id = request_id and r.practitioner_id = (select app.practitioner_id())));
create policy reference_letters__select__signer on record.reference_letters for select to authenticated
  using (exists (select 1 from record.reference_letter_requests r
                  where r.id = request_id and r.signer_user_id = (select app.uid())));
grant select on record.reference_letters to authenticated;
create policy record_texts__select__signer on record.record_texts for select to authenticated
  using (kind in ('letter_body','addressee','emphasis','note_to_signer')
         and exists (select 1 from record.reference_letter_requests r
                      where r.practitioner_id = record_texts.practitioner_id and r.signer_user_id = (select app.uid())
                        and r.status in ('with_signer','drafting')));

create policy verify_lookup_counts__select__owner on record.verify_lookup_counts for select to authenticated
  using (exists (select 1 from record.verify_codes c where c.id = verify_code_id and c.practitioner_id = (select app.practitioner_id())));
create policy verify_lookup_counts__select__staff on record.verify_lookup_counts for select to authenticated
  using ((select app.staff_can('record:read')));
grant select on record.verify_lookup_counts to authenticated;

-- Resolvers write as record_owner (counter upsert; link view counts and expiry).
create policy verify_lookup_counts__insert__kernel on record.verify_lookup_counts for insert to record_owner with check (true);
create policy verify_lookup_counts__update__kernel on record.verify_lookup_counts for update to record_owner using (true) with check (true);
create policy share_links__update__kernel on record.share_links for update to record_owner using (true) with check (true);

-- Retention: record_texts (account deletion), expired or revoked share links and their items (ephemeral).
create policy record_texts__select__retention on record.record_texts for select to app_retention using (true);
create policy record_texts__delete__retention on record.record_texts for delete to app_retention using (true);
create policy share_links__select__retention on record.share_links for select to app_retention using (status in ('revoked','expired'));
create policy share_links__delete__retention on record.share_links for delete to app_retention using (status in ('revoked','expired'));
create policy share_link_items__select__retention on record.share_link_items for select to app_retention using (true);
create policy share_link_items__delete__retention on record.share_link_items for delete to app_retention using (true);
grant select, delete on record.record_texts, record.share_links, record.share_link_items to app_retention;

-- Views.
revoke all on record.rv_levels, record.rv_promotions, record.rv_letters, record.rv_sharing, record.rv_verifications,
  record.rv_descriptions from public, anon, authenticated;
grant select on record.rv_levels, record.rv_promotions, record.rv_letters, record.rv_sharing, record.rv_verifications,
  record.rv_descriptions to app_system;

-- ---------------------------------------------------------------------------------------------------------
-- Permissions introduced by 19 (19 §6.1). Verbs follow 00 §5.5 (decided in build: `record_descriptions:propose` ->
-- `record_descriptions:write`, `letters:assign` -> `letters:write`, because iam.permissions accepts only the 00 §5.5 verbs).
-- ---------------------------------------------------------------------------------------------------------
insert into iam.permissions (code, actor_kind, owner_module, description) values
  ('record:read',                  'staff',      'record', 'Read Practice Records, masked (field-scoped).'),
  ('record:write',                 'staff',      'record', 'Correct a Record entry by re-deriving facts (data_correction, two-person).'),
  ('record_descriptions:write',    'staff',      'record', 'Propose Record descriptions for a client engagement.'),
  ('levels:configure',             'staff',      'record', 'Draft and publish level criteria (two-person).'),
  ('levels:decide',                'staff',      'record', 'Decide promotion applications in scope.'),
  ('letters:write',                'staff',      'record', 'Assign and reassign reference-letter signers.'),
  ('record_descriptions:approve',  'lab_member', 'record', 'Approve, decline or withdraw Record descriptions and named credit.')
on conflict (code) do update
  set actor_kind = excluded.actor_kind, owner_module = excluded.owner_module, description = excluded.description;

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from (values
    ('qa_lead',               array['record:read','record:write','levels:decide','letters:write']),
    ('delivery_lead',         array['record:write','record_descriptions:write']),
    ('support_agent',         array['record:read']),
    ('data_owner',            array['levels:configure']),
    ('finance_approver',      array['levels:configure']),
    ('lab_admin',             array['record_descriptions:approve']),
    ('lab_signer',            array['record_descriptions:approve'])
  ) as m(role_code, permission_codes)
  join iam.roles r on r.code = m.role_code
  join iam.permissions p on p.code = any (m.permission_codes)
on conflict (role_id, permission_id) do nothing;

-- ---------------------------------------------------------------------------------------------------------
-- PII classification (00 §14)
-- ---------------------------------------------------------------------------------------------------------
select platform.tag_columns('record.level_definitions', 'public');
select platform.tag_columns('record.level_criteria_versions', 'public', '{"created_by":"internal","updated_by":"internal","published_dr_id":"internal"}');
select platform.tag_columns('record.level_assignments', 'internal');
select platform.tag_columns('record.current_levels', 'internal');
select platform.tag_columns('record.level_progress', 'internal');
select platform.tag_columns('record.promotion_applications', 'internal');
select platform.tag_columns('record.record_settings', 'internal');
select platform.tag_columns('record.record_descriptions', 'tenant:confidential',
  '{"id":"internal","lab_org_id":"internal","engagement_id":"internal","version_no":"internal","kind":"internal","status":"internal","proposed_by_user_id":"internal","decided_by_user_id":"internal","decided_at":"internal","decision_dr_id":"internal","approval_due_on":"internal","created_at":"internal","created_by":"internal","updated_at":"internal","updated_by":"internal","lock_version":"internal"}');
select platform.tag_columns('record.record_entries', 'internal', '{"facts":"pii:indirect"}');
select platform.tag_columns('record.entry_visibilities', 'internal');
select platform.tag_columns('record.public_handles', 'internal', '{"handle":"pii:indirect","previous_handles":"pii:indirect"}');
select platform.tag_columns('record.share_links', 'internal');
select platform.tag_columns('record.share_link_items', 'internal');
select platform.tag_columns('record.record_snapshots', 'internal');
select platform.tag_columns('record.verify_codes', 'internal');
select platform.tag_columns('record.reference_letter_requests', 'internal');
select platform.tag_columns('record.reference_letters', 'internal', '{"draft_body":"pii:direct","signer_role_label":"pii:indirect"}');
select platform.tag_columns('record.record_texts', 'internal', '{"body":"pii:direct"}');
select platform.tag_columns('record.verify_lookup_counts', 'internal');

select platform.apply_schema_ownership('record');

revoke all on function record.set_document_audit_columns(), record.touch(), record.level_assignments_direction_check(),
  record.record_descriptions_freeze(), record.record_entries_freeze(), record.entry_visibilities_guard(),
  record.record_snapshots_render_only(), record.share_links_terminal(), record.reference_letters_freeze(),
  record.verify_codes_issue_guard(), record.verify_codes_terminal() from public;
revoke all on function record.facts_have_no_pay_keys(jsonb) from public;
grant execute on function record.facts_have_no_pay_keys(jsonb) to writer_record, app_system, authenticated;
revoke all on function record.verify_code(text), record.share_link(text), record.public_record(text) from public;
grant execute on function record.verify_code(text), record.share_link(text), record.public_record(text) to anon, authenticated, app_system;
