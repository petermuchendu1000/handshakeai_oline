-- module: ops
-- class: expand
-- forward-fix: append-only register rows are never edited by a migration; seeded controls are insert-or-update by control_key and retired with a status, never deleted.
--
-- Module 25, rest of the Commitment Register and the ops overview: enforcement test results, commitment sign-offs,
-- commitment status events, commitment claims, queue definitions and items (A-01 projection), the weekly
-- decision samples and their items, Open Floor moderation reports and actions (v2), the public register view,
-- the lead helper, and the seed of ops.enforcement_controls from the §1.3 control tables of 17, 18 and 25
-- (25 §2.2.22, §2.2.23, §2.2.25–§2.2.31, §3.12, §4.10, §4.11, §6.2; 35 R-035, R-116, R-121, R-146).
--
-- Seed rule (build decision, reported): one control per test named in the §1.3 "Hard control" tables of 17, 18 and
-- 25, `control_key` = '<commitment>.' || test_name (the table's check requires the C-ID prefix), probe_kind
-- `ci_only` until a production probe is written for it (25 §4.10), two_person_rule_key from the 25 §4.12 SoD
-- catalogue where the test is a two-person rule. The C1–C22 "claimability gate" row (ops.register.*) names no single
-- commitment and is not seeded. queue_definitions is not seeded: 25 §2.2.28 lists the queue keys but not each
-- queue's SLA definitions, permission and page, which belong to the owning modules.

-- ---------------------------------------------------------------------------------------
-- Lead helper (25 §6.2 ops.is_lead, as app.* per 35 R-086)
-- ---------------------------------------------------------------------------------------
create function app.is_staff_lead()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if app.actor_kind() <> 'staff' or app.aal() <> 'aal2' then
    return false;
  end if;
  return exists (
    select 1
      from iam.staff_members sm
      join iam.access_grants g on g.staff_member_id = sm.id
      join iam.roles r on r.id = g.role_id and r.status = 'active' and r.actor_kind = 'staff'
     where sm.user_id = app.uid() and sm.status = 'active'
       and r.code in ('ts_lead','appeals_lead','welfare_lead','qa_lead','delivery_lead','data_owner','legal_approver','finance_approver')
       and g.starts_at <= pg_catalog.now() and g.expires_at > pg_catalog.now()
       and not exists (select 1 from iam.access_grant_revocations rv where rv.access_grant_id = g.id));
end;
$$;
comment on function app.is_staff_lead() is 'Staff member holding an active lead grant (25 §6.2 ops.is_lead): T&S, appeals, welfare, QA, delivery, data owner, Legal, Finance approver.';

-- ---------------------------------------------------------------------------------------
-- ops.enforcement_test_results, ops.commitment_signoffs, ops.commitment_status_events (append-only)
-- ---------------------------------------------------------------------------------------
create table ops.enforcement_test_results (
  id uuid not null default app.uuid_v7(),
  control_id uuid not null,
  test_name text not null,
  environment text not null,
  run_kind text not null,
  commit_sha char(40) not null,
  outcome text not null,
  run_at timestamptz not null,
  job_run_id uuid,
  ci_run_url text,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_enforcement_test_results primary key (id),
  constraint fk_enforcement_test_results__control_id foreign key (control_id) references ops.enforcement_controls (id),
  constraint ck_enforcement_test_results__environment check (environment in ('ci','staging','production')),
  constraint ck_enforcement_test_results__run_kind check (run_kind in ('ci','probe')),
  constraint ck_enforcement_test_results__commit_sha check (commit_sha ~ '^[0-9a-f]{40}$'),
  constraint ck_enforcement_test_results__outcome check (outcome in ('pass','fail','error','skipped')),
  constraint ck_enforcement_test_results__ci_run_url check (ci_run_url is null or ci_run_url ~ '^https://github\.com/')
);
create index ix_enforcement_test_results__control_id_environment_run_at_desc on ops.enforcement_test_results (control_id, environment, run_at desc);
comment on table ops.enforcement_test_results is 'class:append_only; scope:staff; retention:operational_log_400d';
create trigger enforcement_test_results__append_only before update or delete on ops.enforcement_test_results
  for each row execute function platform.forbid_mutation();
create trigger enforcement_test_results__no_truncate before truncate on ops.enforcement_test_results
  for each statement execute function platform.forbid_mutation();

-- The result names its control's registered test (35 R-146: unknown or mismatched names are rejected loudly).
create function ops.enforcement_test_results_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from ops.enforcement_controls c where c.id = new.control_id and c.test_name = new.test_name) then
    raise exception 'OPS.UNKNOWN_TEST_NAME: % is not the registered test of the control', new.test_name using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger enforcement_test_results__registered before insert on ops.enforcement_test_results
  for each row execute function ops.enforcement_test_results_guard();

create table ops.commitment_signoffs (
  id uuid not null default app.uuid_v7(),
  commitment_id uuid not null,
  commitment_version_id uuid not null,
  function text not null,
  action text not null,
  signer_id uuid not null,
  parameter_set_sha256 char(64) not null,
  dr_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_commitment_signoffs primary key (id),
  constraint fk_commitment_signoffs__commitment_id foreign key (commitment_id) references ops.commitments (id),
  constraint fk_commitment_signoffs__commitment_version_id foreign key (commitment_version_id) references ops.commitment_versions (id),
  constraint ck_commitment_signoffs__function check (function in ('ops','legal','finance')),
  constraint ck_commitment_signoffs__action check (action in ('sign','withdraw')),
  constraint ck_commitment_signoffs__parameter_set_sha256 check (parameter_set_sha256 ~ '^[0-9a-f]{64}$')
);
create index ix_commitment_signoffs__version on ops.commitment_signoffs (commitment_version_id, function, recorded_at desc);
comment on table ops.commitment_signoffs is 'class:append_only (withdrawal is a new row); scope:staff; retention:permanent';
create trigger commitment_signoffs__append_only before update or delete on ops.commitment_signoffs
  for each row execute function platform.forbid_mutation();
create trigger commitment_signoffs__no_truncate before truncate on ops.commitment_signoffs
  for each statement execute function platform.forbid_mutation();

create function ops.commitment_signoffs_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from ops.commitment_versions v where v.id = new.commitment_version_id
                  and v.commitment_id = new.commitment_id and v.status in ('in_signoff','effective')) then
    raise exception 'OPS.SIGNOFF_VERSION_INVALID: sign-offs apply to a version of the commitment in sign-off or effective'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger commitment_signoffs__version before insert on ops.commitment_signoffs
  for each row execute function ops.commitment_signoffs_guard();

create table ops.commitment_status_events (
  id uuid not null default app.uuid_v7(),
  commitment_id uuid not null,
  from_status text not null,
  to_status text not null,
  event_kind text not null,
  cause_ref text,
  dr_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_commitment_status_events primary key (id),
  constraint fk_commitment_status_events__commitment_id foreign key (commitment_id) references ops.commitments (id),
  constraint ck_commitment_status_events__statuses check (from_status in ('not_claimable','claimable','claimed','revoked')
    and to_status in ('not_claimable','claimable','claimed','revoked')),
  constraint ck_commitment_status_events__event_kind check (event_kind in ('signoff_complete','signoff_withdrawn','announced',
    'announcement_withdrawn','claim_detected','claim_withdrawn','revoked_by_holder','auto_revoked_test_failed','auto_revoked_staffing',
    'auto_revoked_parameter_missing','breach_threshold_alert','re_signed')),
  constraint ck_commitment_status_events__revocation_dr check (to_status <> 'revoked' or dr_id is not null),
  constraint ck_commitment_status_events__cause_ref check (cause_ref is null or char_length(cause_ref) <= 200)
);
create index ix_commitment_status_events__commitment_id on ops.commitment_status_events (commitment_id, recorded_at desc);
comment on table ops.commitment_status_events is 'class:append_only; scope:staff; feeds A-27 history and the v1 public register; retention:permanent';
create trigger commitment_status_events__append_only before update or delete on ops.commitment_status_events
  for each row execute function platform.forbid_mutation();
create trigger commitment_status_events__no_truncate before truncate on ops.commitment_status_events
  for each statement execute function platform.forbid_mutation();

create table ops.commitment_claims (
  id uuid not null default app.uuid_v7(),
  commitment_id uuid not null,
  copy_gate_key text not null,
  page_ids text[] not null,
  is_live_variant boolean not null,
  observed_at timestamptz not null,
  constraint pk_commitment_claims primary key (id),
  constraint fk_commitment_claims__commitment_id foreign key (commitment_id) references ops.commitments (id),
  constraint uq_commitment_claims__commitment_id_copy_gate_key unique (commitment_id, copy_gate_key),
  constraint ck_commitment_claims__copy_gate_key check (char_length(copy_gate_key) between 1 and 200),
  constraint ck_commitment_claims__page_ids check (array_to_string(page_ids, ',') ~ '^([MEWLAS]-[0-9]{2,3}(,[MEWLAS]-[0-9]{2,3})*)?$')
);
comment on table ops.commitment_claims is 'class:projection (from 23''s copy gates); scope:staff; retention:projection';

-- Public summary of the register (25 §6.2, D-64 v1): code, claimability, as-of only.
create view ops.commitment_status_public with (security_invoker = true, security_barrier = true) as
  select c.code, c.claimability, c.updated_at from ops.commitments c;

-- ---------------------------------------------------------------------------------------
-- A-01 queue catalogue and projection
-- ---------------------------------------------------------------------------------------
create table ops.queue_definitions (
  id uuid not null default app.uuid_v7(),
  queue_key text not null,
  label_key text not null,
  page_id text not null,
  owning_module text not null,
  sla_definition_ids text[] not null,
  permission text not null,
  assign_route text,
  sort_order int not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_queue_definitions primary key (id),
  constraint uq_queue_definitions__queue_key unique (queue_key),
  constraint ck_queue_definitions__queue_key check (queue_key ~ '^[a-z][a-z0-9_]{1,40}$'),
  constraint ck_queue_definitions__page_id check (page_id ~ '^[MEWLAS]-[0-9]{2,3}$'),
  constraint ck_queue_definitions__owning_module check (owning_module in
    ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform')),
  constraint ck_queue_definitions__sla_definition_ids check (array_to_string(sla_definition_ids, ',') ~ '^(SLA-[A-Z0-9-]+(,SLA-[A-Z0-9-]+)*)?$'),
  constraint ck_queue_definitions__permission check (permission ~ '^[a-z_]+:(read|read_masked|reveal_pii|write|decide|approve|export|configure)$')
);
comment on table ops.queue_definitions is 'class:reference; scope:staff; retention:reference';
create trigger queue_definitions__set_audit_columns before insert or update on ops.queue_definitions
  for each row execute function platform.set_audit_columns();

create table ops.queue_items (
  id uuid not null default app.uuid_v7(),
  queue_key text not null,
  sla_clock_id uuid not null,
  sla_definition_id text not null,
  subject_type text not null,
  subject_id uuid not null,
  subject_ref text,
  subject_practitioner_id uuid,
  lab_org_id uuid,
  field_id uuid,
  state text not null default 'open',
  opened_at timestamptz not null,
  due_at timestamptz not null,
  paused boolean not null default false,
  assignee_id uuid,
  breached_at timestamptz,
  breach_explained boolean not null default false,
  claimed_publicly boolean not null default false,
  last_event_id uuid not null,
  updated_at timestamptz not null default now(),
  constraint pk_queue_items primary key (id),
  constraint uq_queue_items__lab_org_id__id unique (lab_org_id, id),
  constraint uq_queue_items__sla_clock_id unique (sla_clock_id),
  constraint fk_queue_items__queue_key foreign key (queue_key) references ops.queue_definitions (queue_key),
  constraint ck_queue_items__subject_type check (subject_type ~ '^[a-z_]{1,40}$'),
  constraint ck_queue_items__state check (state in ('open','at_risk','breached','done')),
  constraint ck_queue_items__breached check (state <> 'breached' or breached_at is not null)
);
create index ix_queue_items__queue_key_state_due_at on ops.queue_items (queue_key, state, due_at);
create index ix_queue_items__assignee_id_state on ops.queue_items (assignee_id, state);
create index ix_queue_items__breached_unexplained on ops.queue_items (queue_key) where state = 'breached' and not breach_explained;
comment on table ops.queue_items is 'class:projection (from 26''s platform.sla_clock.* events; rebuilt nightly from platform.ListAtRiskClocks, 35 R-035); scope:staff, tenant- and field-scoped; retention:projection';

-- The permission a queue's items need (25 §6.2 queue_items policy).
create function ops.queue_permission(p_queue_key text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select d.permission from ops.queue_definitions d where d.queue_key = p_queue_key
$$;

-- ---------------------------------------------------------------------------------------
-- Weekly QA-of-ops decision samples (A-01 §5)
-- ---------------------------------------------------------------------------------------
create table ops.decision_samples (
  id uuid not null default app.uuid_v7(),
  scope jsonb not null,
  seed bigint not null,
  size int not null,
  drawn_by uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_decision_samples primary key (id),
  constraint ck_decision_samples__scope check (jsonb_typeof(scope) = 'object'),
  constraint ck_decision_samples__size check (size between 1 and 100)
);
comment on table ops.decision_samples is 'class:append_only; scope:staff leads; retention:standing_case (35 R-121)';
create trigger decision_samples__append_only before update or delete on ops.decision_samples
  for each row execute function platform.forbid_mutation();
create trigger decision_samples__no_truncate before truncate on ops.decision_samples
  for each statement execute function platform.forbid_mutation();

create table ops.decision_sample_items (
  id uuid not null default app.uuid_v7(),
  sample_id uuid not null,
  decision_record_id uuid not null,
  reviewer_id uuid,
  verdict text,
  note_sha256 char(64),
  reviewed_at timestamptz,
  constraint pk_decision_sample_items primary key (id),
  constraint fk_decision_sample_items__sample_id foreign key (sample_id) references ops.decision_samples (id),
  constraint uq_decision_sample_items__sample_id_decision_record_id unique (sample_id, decision_record_id),
  constraint ck_decision_sample_items__verdict check (verdict is null or verdict in ('sound','concern','reversal_recommended')),
  constraint ck_decision_sample_items__note_sha256 check (note_sha256 is null or note_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_decision_sample_items__reviewed check ((verdict is null) = (reviewer_id is null) and (verdict is null) = (reviewed_at is null))
);
comment on table ops.decision_sample_items is 'class:insert_only_set_once (reviewer_id, verdict, note_sha256, reviewed_at are set exactly once, trigger decision_sample_items__set_once); scope:staff leads; retention:standing_case';

-- The review is set once, by someone who neither made nor approved the DR (25 §2.2.30).
create function ops.decision_sample_items_set_once()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p record;
begin
  if tg_op = 'DELETE' then
    raise exception 'APPEND_ONLY_VIOLATION: DELETE on ops.decision_sample_items is not allowed' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'UPDATE' then
    if (new.id, new.sample_id, new.decision_record_id) is distinct from (old.id, old.sample_id, old.decision_record_id)
       or old.verdict is not null then
      raise exception 'APPEND_ONLY_VIOLATION: a sample item''s review is set exactly once' using errcode = 'restrict_violation';
    end if;
  end if;
  if new.reviewer_id is not null then
    select * into p from standing.get_decision_record_participants(new.decision_record_id);
    if new.reviewer_id = p.actor_user_id or new.reviewer_id = p.second_approver_user_id then
      raise exception 'OPS.ACTOR_EXCLUDED: a sample reviewer never made or approved the decision' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger decision_sample_items__set_once before insert or update or delete on ops.decision_sample_items
  for each row execute function ops.decision_sample_items_set_once();
create trigger decision_sample_items__no_truncate before truncate on ops.decision_sample_items
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- Open Floor moderation (v2, C12): columns fixed now so the public log is stable
-- ---------------------------------------------------------------------------------------
create table ops.moderation_reports (
  id uuid not null default app.uuid_v7(),
  floor_post_id uuid not null,
  reporter_user_id uuid,
  rule_cited text not null,
  status text not null default 'open',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_moderation_reports primary key (id),
  constraint ck_moderation_reports__rule_cited check (rule_cited in ('legal','safety','confidentiality','harassment','other')),
  constraint ck_moderation_reports__status check (status in ('open','decided'))
);
comment on table ops.moderation_reports is 'class:mutable (v2); scope:staff; retention:ts_case (35 R-121)';
create trigger moderation_reports__set_audit_columns before insert or update on ops.moderation_reports
  for each row execute function platform.set_audit_columns();

create table ops.moderation_actions (
  id uuid not null default app.uuid_v7(),
  report_id uuid not null,
  action text not null,
  rule text,
  public_summary_key text not null,
  decided_by uuid not null,
  dr_id uuid not null,
  published_at timestamptz,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_moderation_actions primary key (id),
  constraint fk_moderation_actions__report_id foreign key (report_id) references ops.moderation_reports (id),
  constraint ck_moderation_actions__action check (action in ('keep','keep_and_respond','remove','redact')),
  -- C12: removal and redaction cite a published rule in (legal, safety, confidentiality, harassment); never "criticism".
  constraint ck_moderation_actions__rule check (rule is null or rule in ('legal','safety','confidentiality','harassment')),
  constraint ck_moderation_actions__removal_requires_rule check (action not in ('remove','redact') or rule is not null)
);
comment on table ops.moderation_actions is 'class:append_only (v2); scope:public log through published rows; retention:ts_case';
create trigger moderation_actions__append_only before update or delete on ops.moderation_actions
  for each row execute function platform.forbid_mutation();
create trigger moderation_actions__no_truncate before truncate on ops.moderation_actions
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- PII classification
-- ---------------------------------------------------------------------------------------
select platform.tag_columns('ops.commitment_signoffs', 'internal', '{"signer_id":"pii:indirect","recorded_by":"pii:indirect"}');
select platform.tag_columns('ops.queue_items', 'internal', '{"subject_practitioner_id":"pii:indirect","assignee_id":"pii:indirect","lab_org_id":"tenant:confidential"}');
select platform.tag_columns('ops.decision_samples', 'internal', '{"drawn_by":"pii:indirect","recorded_by":"pii:indirect"}');
select platform.tag_columns('ops.decision_sample_items', 'internal', '{"reviewer_id":"pii:indirect"}');
select platform.tag_columns('ops.moderation_reports', 'internal', '{"reporter_user_id":"pii:direct"}');
select platform.tag_columns('ops.moderation_actions', 'internal', '{"decided_by":"pii:indirect"}');

-- ---------------------------------------------------------------------------------------
-- RLS (25 §6.2)
-- ---------------------------------------------------------------------------------------
do $rls$
declare t text;
begin
  foreach t in array array['enforcement_test_results','commitment_signoffs','commitment_status_events','commitment_claims',
    'queue_definitions','queue_items','decision_samples','decision_sample_items','moderation_reports','moderation_actions'] loop
    execute format('alter table ops.%I enable row level security', t);
    execute format('alter table ops.%I force row level security', t);
    execute format('create policy %I on ops.%I for select to app_system using (true)', t || '__select__system', t);
    execute format('create policy %I on ops.%I for select to writer_ops using (true)', t || '__select__writer', t);
    execute format('create policy %I on ops.%I for select to ops_owner using (true)', t || '__select__kernel', t);
  end loop;
end
$rls$;

create policy enforcement_test_results__select__staff on ops.enforcement_test_results
  for select to authenticated using ((select app.staff_can('commitments:read')));
create policy enforcement_test_results__insert__writer on ops.enforcement_test_results for insert to writer_ops with check (true);
create policy commitment_signoffs__select__staff on ops.commitment_signoffs
  for select to authenticated using ((select app.staff_can('commitments:read')));
create policy commitment_signoffs__insert__writer on ops.commitment_signoffs for insert to writer_ops with check (true);
create policy commitment_status_events__select__staff on ops.commitment_status_events
  for select to authenticated using ((select app.staff_can('commitments:read')));
create policy commitment_status_events__insert__writer on ops.commitment_status_events for insert to writer_ops with check (true);
create policy commitment_claims__select__staff on ops.commitment_claims
  for select to authenticated using ((select app.staff_can('commitments:read')));
create policy commitment_claims__all__writer on ops.commitment_claims for all to writer_ops using (true) with check (true);

create policy queue_definitions__select__staff on ops.queue_definitions
  for select to authenticated using ((select app.actor_kind()) = 'staff');
create policy queue_definitions__insert__writer on ops.queue_definitions for insert to writer_ops with check (true);
create policy queue_definitions__update__writer on ops.queue_definitions for update to writer_ops using (true) with check (true);
create policy queue_items__select__staff on ops.queue_items
  for select to authenticated
  using ((select app.staff_can((select ops.queue_permission(queue_key)), lab_org_id, field_id)));
create policy queue_items__all__writer on ops.queue_items for all to writer_ops using (true) with check (true);

create policy decision_samples__select__leads on ops.decision_samples
  for select to authenticated using ((select app.staff_can('ops_queues:read')) and (select app.is_staff_lead()));
create policy decision_samples__insert__writer on ops.decision_samples for insert to writer_ops with check (true);
create policy decision_sample_items__select__leads on ops.decision_sample_items
  for select to authenticated using ((select app.staff_can('ops_queues:read')) and (select app.is_staff_lead()));
create policy decision_sample_items__insert__writer on ops.decision_sample_items for insert to writer_ops with check (true);
create policy decision_sample_items__update__writer on ops.decision_sample_items for update to writer_ops using (true) with check (true);

create policy moderation_reports__select__staff on ops.moderation_reports
  for select to authenticated using ((select app.staff_can('moderation:decide')));
create policy moderation_reports__insert__writer on ops.moderation_reports for insert to writer_ops with check (true);
create policy moderation_reports__update__writer on ops.moderation_reports for update to writer_ops using (true) with check (true);
create policy moderation_actions__select__public on ops.moderation_actions
  for select to anon, authenticated using (published_at is not null);
create policy moderation_actions__insert__writer on ops.moderation_actions for insert to writer_ops with check (true);

-- ---------------------------------------------------------------------------------------
-- Seed: ops.enforcement_controls from the §1.3 control tables of 17, 18 and 25
-- ---------------------------------------------------------------------------------------
insert into ops.enforcement_controls (commitment_id, control_key, description_key, enforcing_module, command_name, test_name,
                                      probe_kind, two_person_rule_key, is_required_for_claim, status)
select c.id, s.code || '.' || s.test_name, 'control.' || s.test_name, split_part(s.test_name, '.', 1), null, s.test_name,
       'ci_only', s.sod_key, true, 'active'
  from (values
    -- 17 Pay & Payouts §1.3
    ('C1',  'pay.c1.every_closed_session_accrues_lines', null),
    ('C1',  'pay.c1.overrun_paid_to_cap', null),
    ('C1',  'pay.c1.qualification_paid_regardless_of_result', null),
    ('C1',  'pay.c1.reconcile_reaccrues_missing', null),
    ('C2',  'pay.c2.wind_down_accrued_for_short_notice', null),
    ('C2',  'pay.c2.never_below_promised_amount', null),
    ('C3',  'pay.c3.line_rate_never_below_locked_rate', null),
    ('C3',  'pay.c3.method_publish_cannot_lower_placements', null),
    ('C5',  'pay.c5.no_negative_without_fraud_finding', null),
    ('C5',  'pay.c5.hold_requires_basis_and_two_people', 'pay.hold'),
    ('C5',  'pay.c5.no_hold_outlives_basis', null),
    ('C5',  'pay.c5.closure_blocked_while_owed', null),
    ('C5',  'pay.c5.late_credit_auto_issued', null),
    ('C5',  'pay.c5.statement_before_money', null),
    ('C5',  'pay.c5.pay_independent_of_invoice', null),
    ('C6',  'pay.c6.statement_rederivation_matches', null),
    ('C6',  'pay.c6.views_are_reproducible', null),
    ('C14', 'pay.c14.premium_line_accrued', null),
    ('C15', 'pay.c15.no_bank_or_tin_columns', null),
    ('C17', 'pay.c17.draft_method_never_quotes', null),
    ('C18', 'pay.c18.level_step_applied', null),
    ('C20', 'pay.c20.rails_from_table_only', null),
    -- 18 Standing & Appeals §1.3
    ('C4',  'standing.restriction_requires_reason_evidence_route', 'restriction.impose'),
    ('C4',  'standing.c4_action_requires_review_route', null),
    ('C4',  'standing.appeal_decider_not_excluded', 'appeal.decide'),
    ('C4',  'standing.no_automated_appeal_decision', null),
    ('C4',  'standing.appeal_clock_started_on_submit', null),
    ('C4',  'standing.reasoning_published_verbatim', null),
    ('C5',  'standing.notice_snapshot_states_pay_effect', null),
    ('C5',  'standing.accept_finding_does_not_forfeit', null),
    ('C5',  'standing.overturn_orders_pay_release', null),
    ('C5',  'standing.restricted_keeps_pay_and_standing_access', null),
    ('C6',  'standing.dr_chain_verifies', null),
    ('C6',  'standing.reporting_views_match_cases', null),
    ('C8',  'standing.application_appeal_human_only', null),
    ('C10', 'standing.review_based_appeal_requires_field_qualified_reviewer', null),
    ('C11', 'standing.overturn_orders_record_restoration', null),
    ('C16', 'standing.ai_use_restriction_requires_non_detector_evidence', null),
    ('C18', 'standing.level_change_only_via_decision_effect', null),
    -- 25 Ops, Trust & Safety §1.3
    ('C4',  'ops.c4.restriction_requires_evidence_reasoning_review_route', null),
    ('C4',  'ops.c4.two_person_restriction', 'restriction.impose'),
    ('C4',  'ops.c4.no_automated_restriction', null),
    ('C4',  'ops.c4.protective_lock_human_review', 'protective_lock.review'),
    ('C5',  'ops.c5.fraud_finding_two_person', 'fraud.find'),
    ('C5',  'ops.c5.forfeit_requires_fraud_finding', 'pay.clawback'),
    ('C9',  'ops.c9.rule_inputs_allowed_only', null),
    ('C9',  'ops.c9.forbidden_inputs_seeded', null),
    ('C14', 'ops.c14.cap_blocks_reservation', null),
    ('C14', 'ops.c14.opt_in_required', null),
    ('C14', 'ops.c14.override_only_lowers', 'exposure_cap.override'),
    ('C14', 'ops.c14.step_away_no_penalty', null),
    ('C15', 'ops.c15.welfare_individual_rls', null),
    ('C16', 'ops.c16.detector_only_cannot_advance', null),
    ('C6',  'ops.c6.parameter_change_method_note', null),
    ('C12', 'ops.c12.removal_requires_rule', null)
  ) as s(code, test_name, sod_key)
  join ops.commitments c on c.code = s.code
on conflict (control_key) do update set
  commitment_id = excluded.commitment_id, description_key = excluded.description_key,
  enforcing_module = excluded.enforcing_module, test_name = excluded.test_name,
  two_person_rule_key = excluded.two_person_rule_key;

-- ---------------------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------------------
revoke all on ops.enforcement_test_results, ops.commitment_signoffs, ops.commitment_status_events, ops.commitment_claims,
  ops.commitment_status_public, ops.queue_definitions, ops.queue_items, ops.decision_samples, ops.decision_sample_items,
  ops.moderation_reports, ops.moderation_actions
  from public, anon, authenticated, app_system, app_retention;
grant select on ops.enforcement_test_results, ops.commitment_signoffs, ops.commitment_status_events, ops.commitment_claims,
  ops.queue_definitions, ops.queue_items, ops.decision_samples, ops.decision_sample_items, ops.moderation_reports,
  ops.moderation_actions to authenticated, app_system, writer_ops;
grant select on ops.moderation_actions to anon;
grant select on ops.commitment_status_public to authenticated, app_system;
grant insert on ops.enforcement_test_results, ops.commitment_signoffs, ops.commitment_status_events, ops.decision_samples,
  ops.decision_sample_items, ops.moderation_actions to writer_ops;
grant insert, update on ops.queue_definitions, ops.queue_items, ops.commitment_claims, ops.moderation_reports to writer_ops;
grant update (reviewer_id, verdict, note_sha256, reviewed_at) on ops.decision_sample_items to writer_ops;
grant delete, truncate on ops.queue_items, ops.commitment_claims to writer_ops;

-- The register's guards (owned by ops_owner) read the M2 control table.
create policy enforcement_controls__select__kernel on ops.enforcement_controls for select to ops_owner using (true);

select platform.apply_schema_ownership('ops');

alter function app.is_staff_lead() owner to platform_owner;
select platform.grant_helper_execute('app.is_staff_lead()'::regprocedure);

revoke all on function ops.enforcement_test_results_guard() from public;
revoke all on function ops.commitment_signoffs_guard() from public;
revoke all on function ops.queue_permission(text) from public;
revoke all on function ops.decision_sample_items_set_once() from public;
grant execute on function ops.queue_permission(text) to authenticated, app_system, writer_ops;
