-- module: ops
-- class: expand
-- forward-fix: approved parameters and effective versions are never edited; a change is a new version row written by a command (25 §3.10, §3.11).
--
-- M2, module 25 (Commitment Register part): ops.commitments, commitment_versions, commitment_parameters and
-- enforcement_controls (25 §2.2.20–§2.2.24, §3.9–§3.11, §6.2; 00 §12.3), the effective-dated parameter read
-- `ops.get_commitment_parameter` (getParameter, fail closed), and the 22 commitments C1–C22 as reference rows.
--
-- Not created here (later in 25's build): enforcement_test_results, commitment_signoffs, commitment_status_events,
-- commitment_claims, case_texts (commitment_parameters.rationale_sha256 references case_texts by value until then).

-- ---------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------

-- Commitment code C1..C22.
create function ops.is_commitment_code(p text) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p ~ '^C([1-9]|1[0-9]|2[0-2])$'
$$;

-- Value of a commitment parameter validated by its type (25 §2.2.24 "validated by value_type").
create function ops.parameter_value_valid(p_value jsonb, p_value_type text, p_allowed jsonb)
returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select case
    when p_value_type in ('integer','business_days','calendar_days','hours','minutes','seconds','bps') then
      jsonb_typeof(p_value) = 'number' and (p_value::text)::numeric >= 0 and (p_value::text)::numeric = trunc((p_value::text)::numeric)
    when p_value_type = 'money' then
      jsonb_typeof(p_value) = 'object' and coalesce(p_value ->> 'amount_minor', '') ~ '^[0-9]+$'
      and coalesce(p_value ->> 'currency', '') ~ '^[A-Z]{3}$'
    when p_value_type = 'enum' then
      jsonb_typeof(p_value) = 'string' and p_allowed is not null and jsonb_typeof(p_allowed) = 'array' and p_allowed @> jsonb_build_array(p_value)
    when p_value_type = 'list' then
      jsonb_typeof(p_value) = 'array' and (p_allowed is null or (jsonb_typeof(p_allowed) = 'array' and p_allowed @> p_value))
    when p_value_type = 'text' then
      jsonb_typeof(p_value) = 'string'
    else false end
$$;

-- ---------------------------------------------------------------------------------------
-- ops.commitments (one row per C1–C22, the A-27 register)
-- ---------------------------------------------------------------------------------------
create table ops.commitments (
  id uuid not null default app.uuid_v7(),
  code text not null,
  name_key text not null,
  phase text not null,
  owner_staff_id uuid,
  owner_function text not null,
  claimability text not null default 'not_claimable',
  current_version_id uuid,
  requires_two_person_controls boolean not null default false,
  fallback_copy_key text not null,
  last_breach_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_commitments primary key (id),
  constraint uq_commitments__code unique (code),
  constraint ck_commitments__code check (ops.is_commitment_code(code)),
  constraint ck_commitments__phase check (phase in ('mvp','v1','v2')),
  constraint ck_commitments__owner_function check (owner_function in ('ops','legal','finance','research','exec')),
  constraint ck_commitments__claimability check (claimability in ('not_claimable','claimable','claimed','revoked'))
);
comment on table ops.commitments is 'class:mutable; scope:staff (public summary view in v1, D-64); retention:permanent. Only claimed switches copy gates live (35 R-116)';
comment on column ops.commitments.owner_staff_id is 'pii:indirect';
create trigger commitments__set_audit_columns before insert or update on ops.commitments
  for each row execute function platform.set_audit_columns();

create table ops.commitment_versions (
  id uuid not null default app.uuid_v7(),
  commitment_id uuid not null,
  version_no int not null,
  status text not null default 'draft',
  operational_definition_key text not null,
  policy_document_version_id uuid,
  policy_sha256 char(64) not null,
  metric_keys text[] not null default '{}',
  parameter_keys text[] not null default '{}',
  enforcing_pages text[] not null default '{}',
  effective_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_commitment_versions primary key (id),
  constraint fk_commitment_versions__commitment_id foreign key (commitment_id) references ops.commitments (id),
  constraint uq_commitment_versions__commitment_id_version_no unique (commitment_id, version_no),
  constraint ck_commitment_versions__version_no check (version_no > 0),
  constraint ck_commitment_versions__status check (status in ('draft','in_signoff','effective','superseded')),
  constraint ck_commitment_versions__policy_sha256 check (policy_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_commitment_versions__metric_keys check (array_to_string(metric_keys, ',') ~ '^(LG-[A-Z0-9-]+(,LG-[A-Z0-9-]+)*)?$'),
  constraint ck_commitment_versions__parameter_keys check (array_to_string(parameter_keys, ',') ~ '^(C([1-9]|1[0-9]|2[0-2])\.[a-z0-9_.]+(,C([1-9]|1[0-9]|2[0-2])\.[a-z0-9_.]+)*)?$'),
  constraint ck_commitment_versions__enforcing_pages check (array_to_string(enforcing_pages, ',') ~ '^(A-[0-9]{2}(,A-[0-9]{2})*)?$'),
  constraint ck_commitment_versions__submitted check (status = 'draft' or cardinality(metric_keys) >= 1),
  constraint ck_commitment_versions__effective_at check (status not in ('effective','superseded') or effective_at is not null)
);
create unique index uq_commitment_versions__one_effective on ops.commitment_versions (commitment_id) where status = 'effective';
comment on table ops.commitment_versions is 'class:versioned_document (immutable after draft, trigger commitment_versions__immutable_after_draft); scope:staff; retention:permanent';

alter table ops.commitments
  add constraint fk_commitments__current_version_id foreign key (current_version_id) references ops.commitment_versions (id);

create table ops.enforcement_controls (
  id uuid not null default app.uuid_v7(),
  commitment_id uuid not null,
  control_key text not null,
  description_key text not null,
  enforcing_module text not null,
  command_name text,
  test_name text not null,
  probe_kind text not null,
  two_person_rule_key text,
  is_required_for_claim boolean not null default true,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_enforcement_controls primary key (id),
  constraint fk_enforcement_controls__commitment_id foreign key (commitment_id) references ops.commitments (id),
  constraint uq_enforcement_controls__control_key unique (control_key),
  constraint uq_enforcement_controls__test_name unique (test_name),
  constraint ck_enforcement_controls__control_key check (control_key ~ '^C([1-9]|1[0-9]|2[0-2])\.[a-z0-9_.]+$'),
  constraint ck_enforcement_controls__enforcing_module check (enforcing_module in
    ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform')),
  -- Canonical test IDs only (ADR-0027, 33 §7.2, 35 R-146).
  constraint ck_enforcement_controls__test_name check (test_name ~ '^(iam|profile|vetting|labs|staffing|work|quality|pay|standing|record|ledger|delivery|comms|content|support|ops|platform|sec|e2e)(\.[a-z0-9_]+)+$'),
  constraint ck_enforcement_controls__probe_kind check (probe_kind in ('ci_only','prod_probe','both')),
  constraint ck_enforcement_controls__status check (status in ('active','retired'))
);
create index ix_enforcement_controls__commitment_id on ops.enforcement_controls (commitment_id);
comment on table ops.enforcement_controls is 'class:reference (changes audited); scope:staff; retention:permanent';
create trigger enforcement_controls__set_audit_columns before insert or update on ops.enforcement_controls
  for each row execute function platform.set_audit_columns();

create table ops.commitment_parameters (
  id uuid not null default app.uuid_v7(),
  param_key text not null,
  commitment_id uuid not null,
  version_no int not null,
  value jsonb not null,
  value_type text not null,
  unit_key text,
  allowed_values jsonb,
  is_weakening boolean not null,
  effective_from timestamptz not null,
  status text not null default 'proposed',
  rationale_sha256 char(64) not null,
  proposed_by uuid not null,
  proposed_at timestamptz not null default now(),
  approved_by uuid,
  approved_at timestamptz,
  dr_id uuid,
  decision_ref text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_commitment_parameters primary key (id),
  constraint fk_commitment_parameters__commitment_id foreign key (commitment_id) references ops.commitments (id),
  constraint uq_commitment_parameters__param_key_version_no unique (param_key, version_no),
  constraint ck_commitment_parameters__param_key check (param_key ~ '^C([1-9]|1[0-9]|2[0-2])\.[a-z0-9_.]+$'),
  constraint ck_commitment_parameters__version_no check (version_no > 0),
  constraint ck_commitment_parameters__value_type check (value_type in ('integer','business_days','calendar_days','hours','minutes',
    'seconds','bps','money','enum','list','text')),
  constraint ck_commitment_parameters__value check (ops.parameter_value_valid(value, value_type, allowed_values)),
  constraint ck_commitment_parameters__status check (status in ('proposed','approved','rejected','withdrawn')),
  constraint ck_commitment_parameters__rationale_sha256 check (rationale_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_commitment_parameters__two_person check (approved_by is null or approved_by <> proposed_by),
  constraint ck_commitment_parameters__approved check (status <> 'approved'
    or (approved_by is not null and approved_at is not null and dr_id is not null and effective_from >= approved_at)),
  constraint ck_commitment_parameters__decision_ref check (decision_ref is null or decision_ref ~ '^D-[0-9]{2,3}$')
);
create index ix_commitment_parameters__param_key_effective_from_desc on ops.commitment_parameters (param_key, effective_from desc)
  where status = 'approved';
comment on table ops.commitment_parameters is 'class:versioned_document (immutable once approved, trigger commitment_parameters__immutable_after_approval); scope:staff, effective values readable through ops.get_commitment_parameter; retention:permanent. rationale_sha256 keys ops.case_texts (later in 25''s build)';
comment on column ops.commitment_parameters.proposed_by is 'pii:indirect';
comment on column ops.commitment_parameters.approved_by is 'pii:indirect';

-- ---------------------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------------------

-- Audit columns of versioned documents (00 §6: version_no + status, never lock_version).
create function ops.set_document_audit_columns()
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

-- Claimability moves only along 25 §3.9; claimable or claimed needs a named owner and an effective version
-- (the gate's first conditions, enforced in the database as well as in RecomputeClaimability).
create function ops.commitments_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'OPS.COMMITMENT_IMMUTABLE: commitments are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'UPDATE' and new.code <> old.code then
    raise exception 'OPS.COMMITMENT_IMMUTABLE: a commitment code never changes' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' and new.claimability <> 'not_claimable' then
    raise exception 'OPS.NOT_CLAIMABLE: a commitment starts not_claimable' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and new.claimability <> old.claimability and (old.claimability, new.claimability) not in (
       ('not_claimable','claimable'), ('claimable','claimed'), ('claimed','claimable'), ('claimable','revoked'),
       ('claimed','revoked'), ('claimable','not_claimable'), ('revoked','claimable')) then
    raise exception 'OPS.CLAIMABILITY_TRANSITION_INVALID: % -> %', old.claimability, new.claimability using errcode = 'P0001';
  end if;
  if new.claimability in ('claimable','claimed')
     and (new.owner_staff_id is null
          or not exists (select 1 from ops.commitment_versions v
                          where v.id = new.current_version_id and v.commitment_id = new.id and v.status = 'effective')) then
    raise exception 'OPS.NOT_CLAIMABLE: % needs a named owner and an effective version', new.code using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger commitments__guard before insert or update or delete on ops.commitments
  for each row execute function ops.commitments_guard();
create trigger commitments__no_truncate before truncate on ops.commitments
  for each statement execute function platform.forbid_mutation();

-- Versions: editable only as drafts; afterwards only status moves along 25 §3.10 and effective_at is set
-- once on becoming effective.
create function ops.commitment_versions_immutable_after_draft()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'OPS.VERSION_IMMUTABLE: commitment versions are never deleted' using errcode = 'restrict_violation';
  end if;
  if old.status = 'draft' then
    if new.status not in ('draft','in_signoff') then
      raise exception 'OPS.VERSION_TRANSITION_INVALID: draft -> %', new.status using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.id, new.commitment_id, new.version_no, new.operational_definition_key, new.policy_document_version_id,
      new.policy_sha256, new.metric_keys, new.parameter_keys, new.enforcing_pages)
     is distinct from
     (old.id, old.commitment_id, old.version_no, old.operational_definition_key, old.policy_document_version_id,
      old.policy_sha256, old.metric_keys, old.parameter_keys, old.enforcing_pages) then
    raise exception 'OPS.VERSION_IMMUTABLE: version % is %', old.version_no, old.status using errcode = 'restrict_violation';
  end if;
  if (old.status, new.status) not in (('in_signoff','in_signoff'), ('in_signoff','draft'), ('in_signoff','effective'),
                                      ('effective','effective'), ('effective','superseded'), ('superseded','superseded')) then
    raise exception 'OPS.VERSION_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status <> 'in_signoff' and new.effective_at is distinct from old.effective_at then
    raise exception 'OPS.VERSION_IMMUTABLE: effective_at is set once' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger commitment_versions__immutable_after_draft before update or delete on ops.commitment_versions
  for each row execute function ops.commitment_versions_immutable_after_draft();
create trigger commitment_versions__set_audit_columns before insert or update on ops.commitment_versions
  for each row execute function ops.set_document_audit_columns();
create trigger commitment_versions__no_truncate before truncate on ops.commitment_versions
  for each statement execute function platform.forbid_mutation();

-- Parameters (25 §3.11, OTS-12): proposed -> approved | rejected | withdrawn; nothing else ever changes, and an
-- approved, rejected or withdrawn row never changes again. The key's prefix names its commitment.
create function ops.commitment_parameters_immutable_after_approval()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'OPS.PARAMETER_IMMUTABLE: parameter versions are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'proposed' then
      raise exception 'OPS.PARAMETER_TRANSITION_INVALID: a parameter version starts proposed' using errcode = 'P0001';
    end if;
    if not exists (select 1 from ops.commitments c where c.id = new.commitment_id
                    and c.code = pg_catalog.split_part(new.param_key, '.', 1)) then
      raise exception 'OPS.PARAMETER_COMMITMENT_MISMATCH: % does not belong to the commitment', new.param_key using errcode = 'P0001';
    end if;
    return new;
  end if;
  if old.status <> 'proposed' then
    raise exception 'OPS.PARAMETER_IMMUTABLE: % v% is %; a change is a new version', old.param_key, old.version_no, old.status
      using errcode = 'restrict_violation';
  end if;
  if new.status not in ('approved','rejected','withdrawn')
     or (new.id, new.param_key, new.commitment_id, new.version_no, new.value, new.value_type, new.unit_key, new.allowed_values,
         new.is_weakening, new.effective_from, new.rationale_sha256, new.proposed_by, new.proposed_at, new.decision_ref)
        is distinct from
        (old.id, old.param_key, old.commitment_id, old.version_no, old.value, old.value_type, old.unit_key, old.allowed_values,
         old.is_weakening, old.effective_from, old.rationale_sha256, old.proposed_by, old.proposed_at, old.decision_ref) then
    raise exception 'OPS.PARAMETER_TRANSITION_INVALID: only the decision on a proposed version may be recorded' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger commitment_parameters__immutable_after_approval before insert or update or delete on ops.commitment_parameters
  for each row execute function ops.commitment_parameters_immutable_after_approval();
create trigger commitment_parameters__set_audit_columns before insert or update on ops.commitment_parameters
  for each row execute function ops.set_document_audit_columns();
create trigger commitment_parameters__no_truncate before truncate on ops.commitment_parameters
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- getParameter (00 §12.3, 25 §3.11): the approved version with the greatest effective_from <= at;
-- none raises OPS.PARAMETER_NOT_SET, which every consuming command treats as a fail-closed precondition.
-- ---------------------------------------------------------------------------------------
create function ops.get_commitment_parameter(p_param_key text, p_at timestamptz default now())
returns table (parameter_id uuid, param_key text, version_no int, value jsonb, value_type text, unit_key text,
               effective_from timestamptz, approved_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_found boolean := false;
begin
  return query
    select p.id, p.param_key, p.version_no, p.value, p.value_type, p.unit_key, p.effective_from, p.approved_at
      from ops.commitment_parameters p
     where p.param_key = p_param_key
       and p.status = 'approved'
       and p.effective_from <= coalesce(p_at, pg_catalog.now())
     order by p.effective_from desc, p.version_no desc
     limit 1;
  get diagnostics v_found = row_count;
  if not v_found then
    raise exception 'OPS.PARAMETER_NOT_SET: % has no approved value effective at %', p_param_key, coalesce(p_at, pg_catalog.now())
      using errcode = 'P0001';
  end if;
end;
$$;
comment on function ops.get_commitment_parameter(text, timestamptz) is 'getParameter for commitment parameters (00 §12.3): effective-dated, approved versions only, fails closed with OPS.PARAMETER_NOT_SET.';

-- ---------------------------------------------------------------------------------------
-- RLS (25 §6.2)
-- ---------------------------------------------------------------------------------------
alter table ops.commitments enable row level security;
alter table ops.commitments force row level security;
alter table ops.commitment_versions enable row level security;
alter table ops.commitment_versions force row level security;
alter table ops.enforcement_controls enable row level security;
alter table ops.enforcement_controls force row level security;
alter table ops.commitment_parameters enable row level security;
alter table ops.commitment_parameters force row level security;

create policy commitments__select__staff on ops.commitments
  for select to authenticated using ((select app.staff_can('commitments:read')));
create policy commitments__select__system on ops.commitments
  for select to app_system using (true);
create policy commitments__select__writer on ops.commitments
  for select to writer_ops using (true);
create policy commitments__insert__writer on ops.commitments
  for insert to writer_ops with check (true);
create policy commitments__update__writer on ops.commitments
  for update to writer_ops using (true) with check (true);
create policy commitments__select__kernel on ops.commitments
  for select to ops_owner using (true);

create policy commitment_versions__select__staff on ops.commitment_versions
  for select to authenticated using ((select app.staff_can('commitments:read')));
create policy commitment_versions__select__system on ops.commitment_versions
  for select to app_system using (true);
create policy commitment_versions__select__writer on ops.commitment_versions
  for select to writer_ops using (true);
create policy commitment_versions__insert__writer on ops.commitment_versions
  for insert to writer_ops with check (true);
create policy commitment_versions__update__writer on ops.commitment_versions
  for update to writer_ops using (true) with check (true);
create policy commitment_versions__select__kernel on ops.commitment_versions
  for select to ops_owner using (true);

create policy enforcement_controls__select__staff on ops.enforcement_controls
  for select to authenticated using ((select app.staff_can('commitments:read')));
create policy enforcement_controls__select__system on ops.enforcement_controls
  for select to app_system using (true);
create policy enforcement_controls__select__writer on ops.enforcement_controls
  for select to writer_ops using (true);
create policy enforcement_controls__insert__writer on ops.enforcement_controls
  for insert to writer_ops with check (true);
create policy enforcement_controls__update__writer on ops.enforcement_controls
  for update to writer_ops using (true) with check (true);

create policy commitment_parameters__select__staff on ops.commitment_parameters
  for select to authenticated using ((select app.staff_can('commitments:read')));
create policy commitment_parameters__select__system on ops.commitment_parameters
  for select to app_system using (true);
create policy commitment_parameters__select__writer on ops.commitment_parameters
  for select to writer_ops using (true);
create policy commitment_parameters__insert__writer on ops.commitment_parameters
  for insert to writer_ops with check (true);
create policy commitment_parameters__update__writer on ops.commitment_parameters
  for update to writer_ops using (true) with check (true);
create policy commitment_parameters__select__kernel on ops.commitment_parameters
  for select to ops_owner using (true);

revoke all on ops.commitments, ops.commitment_versions, ops.enforcement_controls, ops.commitment_parameters
  from public, anon, authenticated, app_system, app_retention;
grant select on ops.commitments, ops.commitment_versions, ops.enforcement_controls, ops.commitment_parameters
  to authenticated, app_system, writer_ops;
grant insert, update on ops.commitments, ops.commitment_versions, ops.enforcement_controls, ops.commitment_parameters
  to writer_ops;

-- ---------------------------------------------------------------------------------------
-- Reference data: the 22 commitments of the playbook (§3.4), all not_claimable (SP4: every commitment renders
-- pre-live until A-27 marks it claimed, 35 R-116). name_key holds the playbook name verbatim; version 1 is a
-- draft whose policy_sha256 is the SHA-256 of the playbook's operational definition (Markdown cell, verbatim),
-- to be replaced by the written policy before sign-off. No owner is named (claimability blocked while null).
-- phase: C1–C5 and the launch candidates are mvp; C6, C11, C14, C17, C18, C21, C22 v1 and C12 v2 (90 §8.6,
-- §10.2, §10.3). owner_function and fallback_copy_key are build defaults recorded in the M2 report.
-- ---------------------------------------------------------------------------------------
with src (code, name, phase, owner_function, two_person, definition) as (values
  ('C1', $n$Whole-Time Pay$n$, 'mvp', 'finance', false,
   $def$Every assessment, qualification task, onboarding module and calibration round we require is paid at a stated rate. If it takes longer than our estimate, we pay the actual time, up to a published cap. No unpaid "trial" briefs.$def$),
  ('C2', $n$Notice and Wind-Down Pay$n$, 'mvp', 'finance', false,
   $def$No engagement ends without N days' notice, or wind-down pay equal to the expected hours in that period. Recommendation: at least 7 days for engagements longer than 4 weeks.$def$),
  ('C3', $n$Rate Lock and Rule Lock$n$, 'mvp', 'finance', false,
   $def$No rate reduction during an engagement. Quality thresholds and guidelines do not change mid-engagement without notice, a reason and a grace period. A new engagement that pays less is labelled as paying less.$def$),
  ('C4', $n$Reasons and Review$n$, 'mvp', 'ops', true,
   $def$Every removal or restriction comes in writing with the specific reason and the evidence behind it. The practitioner can request review, and a qualified human who was not involved in the original decision decides within N business days.$def$),
  ('C5', $n$Paid in Full, On Time$n$, 'mvp', 'finance', true,
   $def$Accepted work is never clawed back. Accounts are never closed before pay owed has been paid. Disputed pay is held aside and released if a review succeeds. Proven fraud is the only exception, and it requires a human finding. Payment runs on a published schedule, with compensation for late payment.$def$),
  ('C6', $n$The Open Ledger$n$, 'v1', 'research', false,
   $def$Published quarterly, audited from year two: <br>• one defined network count (active = paid in the last 30 days); <br>• share of active practitioners offered work; <br>• median hours; <br>• median realised hourly pay, including all required unpaid time (target: none); <br>• time to first engagement; <br>• on-time payment rate; <br>• removals, appeals and appeal outcomes; <br>• notice-period compliance; <br>• project-level inter-rater agreement.$def$),
  ('C7', $n$Work-First Intake$n$, 'mvp', 'ops', false,
   $def$We do not admit more practitioners to a panel than forecast demand supports. We publish expected wait times.$def$),
  ('C8', $n$Human-Decided Screening$n$, 'mvp', 'ops', false,
   $def$AI tools may assist screening. A human makes or reviews every accept/decline decision, and candidates receive a reason or a score band.$def$),
  ('C9', $n$Output, Not Keystrokes$n$, 'mvp', 'ops', false,
   $def$A published monitoring policy. No screen recording, audio capture or keystroke logging for routine work. Where a client requires proctoring, it is disclosed before the practitioner applies, scoped to the task, and switched off afterwards.$def$),
  ('C10', $n$Peer Review$n$, 'mvp', 'ops', false,
   $def$Reviewers are qualified in the field they review. Every review can be challenged with a written response, which a second qualified reviewer reads.$def$),
  ('C11', $n$Practice Record$n$, 'v1', 'ops', false,
   $def$A verified, portable record of engagements, levels and review outcomes, written at the level of detail NDAs allow. Reference letters on request. Opt-in named credit where clients permit it.$def$),
  ('C12', $n$Open Floor$n$, 'v2', 'ops', false,
   $def$Practitioner community spaces with published moderation rules. Criticism stays up unless it breaks legal, safety, confidentiality or harassment rules, and staff respond publicly.$def$),
  ('C13', $n$Client Clarity$n$, 'mvp', 'legal', false,
   $def$The client sector and type (for example, "frontier lab", "enterprise legal") are stated at the start. The client's name is shared as soon as contracts allow.$def$),
  ('C14', $n$Protected Assignments$n$, 'v1', 'ops', false,
   $def$Harmful or sensitive material is opt-in, paid at a premium, capped in exposure and supported by paid counselling. Practitioners can step away without penalty.$def$),
  ('C15', $n$Your Data Stays Yours$n$, 'mvp', 'legal', false,
   $def$Screening recordings and assessments are never sold, licensed or used to train models. They are deleted on a published schedule. We collect the minimum PII, and we notify practitioners of any breach within a published window.$def$),
  ('C16', $n$The Referee Standard (labs)$n$, 'mvp', 'legal', false,
   $def$<br>• No lab or hyperscaler equity control, and no exclusive ownership. <br>• Data segregated per client and never resold without consent. <br>• Security programme targeting SOC 2 Type II, with supply-chain controls. <br>• Credential checks against primary records. <br>• Inter-rater agreement and gold-set accuracy reported per project. <br>• Blind ablations offered to buyers. <br>• Published authenticity (no-AI-substitution) controls.$def$),
  ('C17', $n$Pay-Setting Method$n$, 'v1', 'finance', false,
   $def$A published method for any location-based pay differences, or global parity for identical work. Recommendation: parity for safety and expert briefs. The cost must be modelled first.$def$),
  ('C18', $n$Levels with Pay$n$, 'v1', 'finance', false,
   $def$A published ladder: Practitioner → Senior Practitioner → Referee → Standards Author → Panel Lead. Each step comes with a pay step, and levels are not withdrawn except through C4.$def$),
  ('C19', $n$Plain Contract$n$, 'mvp', 'legal', false,
   $def$The full practitioner agreement is published before application, in plain English. It contains no perpetual likeness licence, and it passes no corporate data-protection liability to individuals.$def$),
  ('C20', $n$Classification Review$n$, 'mvp', 'legal', false,
   $def$A worker-classification legal opinion for each jurisdiction where we engage practitioners. Product controls (monitoring, scheduling, metrics) are designed to match the chosen model.$def$),
  ('C21', $n$Open Door for Press$n$, 'v1', 'legal', false,
   $def$Opt-in practitioner access for journalists, with no staff present and no review of quotes.$def$),
  ('C22', $n$Independent Outcomes Study$n$, 'v1', 'research', false,
   $def$A commissioned, pre-registered study with a university labour economist on practitioners' career and earnings outcomes. It will be published whatever it finds.$def$)
), ins as (
  insert into ops.commitments (code, name_key, phase, owner_function, claimability, requires_two_person_controls, fallback_copy_key)
  select code, name, phase, owner_function, 'not_claimable', two_person, 'commitment.' || code || '.fallback'
    from src
  on conflict (code) do update set
    name_key = excluded.name_key,
    phase = excluded.phase,
    requires_two_person_controls = excluded.requires_two_person_controls
  returning id, code
)
insert into ops.commitment_versions (commitment_id, version_no, status, operational_definition_key, policy_sha256)
select ins.id, 1, 'draft', 'commitment.' || src.code || '.operational_definition',
       encode(sha256(convert_to(src.definition, 'UTF8')), 'hex')
  from ins join src on src.code = ins.code
on conflict (commitment_id, version_no) do nothing;

select platform.apply_schema_ownership('ops');

revoke all on function ops.is_commitment_code(text) from public;
revoke all on function ops.parameter_value_valid(jsonb, text, jsonb) from public;
grant execute on function ops.is_commitment_code(text), ops.parameter_value_valid(jsonb, text, jsonb) to writer_ops, authenticated, app_system;
revoke all on function ops.set_document_audit_columns() from public;
revoke all on function ops.commitments_guard() from public;
revoke all on function ops.commitment_versions_immutable_after_draft() from public;
revoke all on function ops.commitment_parameters_immutable_after_approval() from public;
revoke all on function ops.get_commitment_parameter(text, timestamptz) from public;
-- Every module (through the query registry, as authenticated or app_system, never as a writer role) and the
-- server-rendered public pages read commitment parameters (00 §12.3, 25 §2.2.24).
grant execute on function ops.get_commitment_parameter(text, timestamptz) to anon, authenticated, app_system, writer_ops;
