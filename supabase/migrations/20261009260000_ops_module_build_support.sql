-- module: ops
-- class: expand
-- forward-fix: reference rows are insert-or-update by natural key; helpers are replaced with create or replace in a later ops migration.
--
-- Module 25 build (25 §2.2, §3, §5, §6.2): what the command layer needs beyond the M2 schema.
--   1. Evidence-locker visibility (G7): case_evidence_links records whether each linked item is practitioner-visible
--      and, if hidden, the redaction reason (A-22 "practitioner-visible? toggle ... mandatory redaction reason").
--      [decided in build] 18's GetEvidenceVisibility is not registered; the locker keeps the investigator's choice and
--      passes it to the kernel (ImposeRestriction re-checks it).
--   2. Public commitment parameter keys (25 §6.2 `ops.public_parameter_keys`) and the public status read
--      (`ops.commitment_status_public_rows`, D-64), as security definer reads for anon pages.
--   3. The ops-owned A-01 queues (25 §2.2.28): signals triage, lock reviews and welfare, each with its own clock.
--   4. Decision action types of module 25 (35 R-112: each module seeds its own actions): the actions 25's commands
--      record that 18's M2 seed did not list, and corrections where the M2 seed contradicts 25 §3 (system closes a
--      case after an appeal decision; a practitioner applies their own protective lock).
--   5. Draft reason codes for 25's families (TS-SIGNAL, TS-CASE, FRAUD, PROTECT, COMMIT, WELFARE, MODERATE) in the
--      draft taxonomy version 1, staff-only labels except FRAUD. They count only once ts_lead and legal_approver
--      publish the version (18 §3.7); until then every ops DR fails closed with STANDING.REASON_CODE_NOT_CURRENT.
--   6. app.* read helpers: the user and time zone of a practitioner (conflict exclusions; exposure day) and the count
--      of distinct eligible humans per role set (staffing sufficiency, 25 §4.9, K4, D-73, 35 R-087).
-- Integration round 4 ruling (docs/architecture/_integration_notes.md): a protective lock never creates a
-- restriction; 18's `protective` restriction kind stays reserved and ops never calls ImposeRestriction for a lock.

-- ---------------------------------------------------------------------------------------
-- 1. Evidence-locker visibility
-- ---------------------------------------------------------------------------------------
alter table ops.case_evidence_links
  add column is_practitioner_visible boolean not null default true,
  add column redaction_reason_code text,
  add constraint ck_case_evidence_links__redaction check (action = 'unlink' or is_practitioner_visible or redaction_reason_code is not null),
  add constraint ck_case_evidence_links__redaction_reason_code check (redaction_reason_code is null or redaction_reason_code ~ '^[a-z][a-z0-9_]{1,63}$');

create or replace view ops.case_evidence_current with (security_invoker = true, security_barrier = true) as
  select distinct on (l.case_id, l.evidence_item_id, l.finding_id)
         l.id, l.case_id, l.finding_id, l.evidence_item_id, l.evidence_role, l.is_detector_output, l.action, l.recorded_at,
         l.is_practitioner_visible, l.redaction_reason_code
    from ops.case_evidence_links l
   order by l.case_id, l.evidence_item_id, l.finding_id, l.recorded_at desc, l.id desc;

-- ---------------------------------------------------------------------------------------
-- 2. Public parameter keys and the public register read
-- ---------------------------------------------------------------------------------------
create table ops.public_parameter_keys (
  id uuid not null default app.uuid_v7(),
  param_key text not null,
  page_ids text[] not null default '{}',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_public_parameter_keys primary key (id),
  constraint uq_public_parameter_keys__param_key unique (param_key),
  constraint ck_public_parameter_keys__param_key check (param_key ~ '^C([1-9]|1[0-9]|2[0-2])\.[a-z0-9_.]+$'),
  constraint ck_public_parameter_keys__page_ids check (array_to_string(page_ids, ',') ~ '^([MEWLAS]-[0-9]{2,3}(,[MEWLAS]-[0-9]{2,3})*)?$')
);
comment on table ops.public_parameter_keys is 'class:reference; scope:public (keys whose values appear in public or practitioner copy, 25 §6.2); retention:reference';
create trigger public_parameter_keys__set_audit_columns before insert or update on ops.public_parameter_keys
  for each row execute function platform.set_audit_columns();

-- [decided in build] The keys whose values the documents show in copy: the appeal SLA and response window
-- (E-41, E-42, M-07), the long-engagement notice minimum (E-40, M-07), the welfare acknowledgement (E-56) and the
-- breach notice window (M-10). Anything else is staff or system only.
insert into ops.public_parameter_keys (param_key, page_ids) values
  ('C4.appeal_sla_business_days',      array['M-07','E-41','E-42']),
  ('C4.account_response_window_days',  array['E-41']),
  ('C2.min_notice_days.long',          array['M-07','E-40']),
  ('C14.welfare_ack_hours',            array['E-56']),
  ('C15.breach_notice_hours',          array['M-10'])
on conflict (param_key) do update set page_ids = excluded.page_ids;

alter table ops.public_parameter_keys enable row level security;
alter table ops.public_parameter_keys force row level security;
create policy public_parameter_keys__select__public on ops.public_parameter_keys for select to anon, authenticated using (true);
create policy public_parameter_keys__select__system on ops.public_parameter_keys for select to app_system using (true);
create policy public_parameter_keys__select__writer on ops.public_parameter_keys for select to writer_ops using (true);
create policy public_parameter_keys__select__kernel on ops.public_parameter_keys for select to ops_owner using (true);
create policy public_parameter_keys__insert__writer on ops.public_parameter_keys for insert to writer_ops with check (true);
create policy public_parameter_keys__update__writer on ops.public_parameter_keys for update to writer_ops using (true) with check (true);
revoke all on ops.public_parameter_keys from public, anon, authenticated, app_system, app_retention;
grant select on ops.public_parameter_keys to anon, authenticated, app_system, writer_ops;
grant insert, update on ops.public_parameter_keys to writer_ops;

-- GetCommitmentStatus for public pages and 23 (no internal detail): code, claimability, as-of.
create function ops.commitment_status_public_rows()
returns table (code text, claimability text, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select c.code, c.claimability, c.updated_at from ops.commitments c order by (substr(c.code, 2))::int
$$;

-- getParameter for a public key only (anon and practitioner pages); fails closed like ops.get_commitment_parameter.
create function ops.get_public_commitment_parameter(p_param_key text, p_at timestamptz default now())
returns table (parameter_id uuid, param_key text, version_no int, value jsonb, value_type text, unit_key text,
               effective_from timestamptz, approved_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from ops.public_parameter_keys k where k.param_key = p_param_key) then
    raise exception 'OPS.PARAMETER_NOT_PUBLIC: %', p_param_key using errcode = '42501';
  end if;
  return query select * from ops.get_commitment_parameter(p_param_key, p_at);
end;
$$;


-- A-23 exposure monitor across every project (aggregates only; suppressed below the small-n; each row gated by
-- welfare:read on its tenant). 25 §6.2 `ops.exposure_by_project` per tenant, for all tenants the reader may see.
create function ops.exposure_by_project_all(p_small_n int default 5)
returns table (lab_org_id uuid, engagement_id uuid, practitioner_count bigint, exposure_seconds bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select e.lab_org_id, e.engagement_id, count(distinct e.practitioner_id), sum(e.focused_seconds)::bigint
    from ops.exposure_session_entries e
   where app.is_system() or app.staff_can('welfare:read', e.lab_org_id)
   group by e.lab_org_id, e.engagement_id
  having count(distinct e.practitioner_id) >= greatest(coalesce(p_small_n, 5), 5)
$$;

-- ---------------------------------------------------------------------------------------
-- 3. Ops-owned A-01 queues (each fed by its own 26 clock; other modules seed theirs)
-- ---------------------------------------------------------------------------------------
insert into ops.queue_definitions (queue_key, label_key, page_id, owning_module, sla_definition_ids, permission, assign_route, sort_order) values
  ('ts_signals',   'A-01.queue.ts_signals',   'A-21', 'ops', array['SLA-TS-TRIAGE'],                     'ts_signals:read',          '/trust-safety', 60),
  ('lock_reviews', 'A-01.queue.lock_reviews', 'A-21', 'ops', array['SLA-LOCK-REVIEW','SLA-LOCK-NOTIFY'], 'protective_locks:approve', '/trust-safety', 70),
  ('welfare',      'A-01.queue.welfare',      'A-23', 'ops', array['SLA-WELFARE'],                       'welfare_individual:read',  '/welfare',      80)
on conflict (queue_key) do update set label_key = excluded.label_key, page_id = excluded.page_id,
  sla_definition_ids = excluded.sla_definition_ids, permission = excluded.permission, assign_route = excluded.assign_route,
  sort_order = excluded.sort_order;

-- ---------------------------------------------------------------------------------------
-- 4. Decision action types of module 25 (35 R-112)
-- ---------------------------------------------------------------------------------------
insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, default_commitments, allowed_actor_kinds) values
  ('TS-SIGNAL/reopen',               'ops', '{TS-SIGNAL}', false, false, false, false, false, false, '{}',      '{staff}'),
  ('COMMIT/owner',                   'ops', '{COMMIT}',    false, false, false, true,  false, false, '{}',      '{staff}'),
  ('COMMIT/withdraw_announcement',   'ops', '{COMMIT}',    false, false, false, false, false, false, '{}',      '{staff}'),
  ('MODERATE/keep',                  'ops', '{MODERATE}',  false, false, false, false, false, false, '{C12}',   '{staff}'),
  ('MODERATE/keep_and_respond',      'ops', '{MODERATE}',  false, false, false, false, false, false, '{C12}',   '{staff}'),
  ('MODERATE/remove',                'ops', '{MODERATE}',  false, false, true,  false, false, false, '{C12}',   '{staff}'),
  ('MODERATE/redact',                'ops', '{MODERATE}',  false, false, true,  false, false, false, '{C12}',   '{staff}')
on conflict (action) do update set owning_module = excluded.owning_module, allowed_families = excluded.allowed_families,
  is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;

-- 25 §3.2: "DR [TS-CASE/close] written by system with the appeal DR as cause".
update standing.decision_action_types set allowed_actor_kinds = '{staff,system}' where action = 'TS-CASE/close';
-- 25 §3.2 OpenCase: "or system consumer for quality.investigation.finding_recorded … which opens the case unassigned".
update standing.decision_action_types set allowed_actor_kinds = '{staff,system}' where action = 'TS-CASE/open';
-- 25 §3.5: the practitioner applies their own lock (E-50, S-24). [decided in build] The lock DR carries no
-- pre-rendered snapshot: 22 sends `ops.protective_lock_applied` after commit to contact points not changed in
-- 72 h, and the notify clock stops on `comms.message.sent` (35 R-043).
update standing.decision_action_types set allowed_actor_kinds = '{staff,practitioner}', requires_snapshot = false where action = 'PROTECT/lock';
update standing.decision_action_types set requires_snapshot = false where action in ('PROTECT/review', 'PROTECT/release');

-- ---------------------------------------------------------------------------------------
-- 5. Draft reason codes for 25's families (version 1 stays a draft until published under 18 §3.7)
-- ---------------------------------------------------------------------------------------
insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description, default_commitments)
select v.id, c.family, c.code, c.label_key, c.description, c.commitments
  from standing.reason_code_versions v
  cross join (values
    ('TS-SIGNAL', 'no_concern',                 null::text, 'Triaged: the facts do not indicate a breach of any rule.', '{}'::text[]),
    ('TS-SIGNAL', 'duplicate',                  null, 'Triaged: the same facts are already covered by another signal or case.', '{}'),
    ('TS-SIGNAL', 'insufficient_information',   null, 'Triaged: not enough information to investigate; nothing is recorded against the practitioner.', '{}'),
    ('TS-SIGNAL', 'new_evidence',               null, 'Reopened because new evidence was named.', '{}'),
    ('TS-CASE',   'opened',                     null, 'Case opened to investigate named signals or a referral.', '{}'),
    ('TS-CASE',   'no_action',                  null, 'Closed with no action.', '{C4}'),
    ('TS-CASE',   'coaching',                   null, 'Closed with guidance only; no restriction.', '{C4}'),
    ('TS-CASE',   'referred_to_ending',         null, 'Not a rule breach: referred to an engagement ending with notice (A-10).', '{C2,C4}'),
    ('TS-CASE',   'withdrawn',                  null, 'Case withdrawn.', '{C4}'),
    ('TS-CASE',   'restriction_outcome',        null, 'Closed on the outcome of the restriction and its review.', '{C4}'),
    ('TS-CASE',   'account_request_would_prejudice', null, 'Asking for the practitioner''s account would prejudice an active fraud investigation (Legal approved).', '{C4}'),
    ('FRAUD',     'payment_fraud',              'standing.reason.FRAUD.payment_fraud', 'Proven payment fraud on named, held pay lines.', '{C5}'),
    ('FRAUD',     'time_fraud',                 'standing.reason.FRAUD.time_fraud', 'Proven claim of time not worked on named, held pay lines.', '{C5}'),
    ('FRAUD',     'appeal_overturned',          'standing.reason.FRAUD.appeal_overturned', 'Fraud finding reversed because the review overturned the decision.', '{C5}'),
    ('FRAUD',     'correction',                 'standing.reason.FRAUD.correction', 'Fraud finding reversed as a correction.', '{C5}'),
    ('PROTECT',   'self_report',                null, 'Account protected at the practitioner''s own request.', '{C4}'),
    ('PROTECT',   'confirmed_takeover',         null, 'Account protected after staff confirmed signs of a takeover.', '{C4}'),
    ('PROTECT',   'takeover_confirmed',         null, 'Review confirmed a takeover; recovery steps set.', '{C4}'),
    ('PROTECT',   'no_takeover',                null, 'Review found no takeover; protection released.', '{C4}'),
    ('PROTECT',   'recovery_complete',          null, 'Recovery steps completed; protection released.', '{C4}'),
    ('COMMIT',    'owner_named',                null, 'Commitment owner named.', '{}'),
    ('COMMIT',    'parameter_change',           null, 'Commitment parameter version approved.', '{}'),
    ('COMMIT',    'signoff',                    null, 'Function sign-off recorded or withdrawn.', '{}'),
    ('COMMIT',    'gate_passed',                null, 'Every claimability gate condition passes.', '{}'),
    ('COMMIT',    'announce',                   null, 'Owner decision to state the commitment publicly.', '{}'),
    ('COMMIT',    'withdraw_announcement',      null, 'Owner withdrew the public statement of the commitment.', '{}'),
    ('COMMIT',    'revoked_by_holder',          null, 'Claimability revoked by a sign-off holder or the owner.', '{}'),
    ('COMMIT',    'auto_revoked_test_failed',   null, 'Claimability revoked automatically: an enforcement control failed.', '{}'),
    ('COMMIT',    'auto_revoked_staffing',      null, 'Claimability revoked automatically: too few eligible people for a two-person rule.', '{}'),
    ('COMMIT',    'auto_revoked_parameter_missing', null, 'Claimability revoked automatically: a required parameter has no effective value.', '{}'),
    ('COMMIT',    'monitoring_input_reclassified', null, 'Signal input reclassified (C9).', '{C9}'),
    ('WELFARE',   'cap_override_lower',         null, 'Engagement exposure cap set lower than the C14 default.', '{C14}'),
    ('MODERATE',  'legal',                      null, 'Removed or redacted under the legal rule.', '{C12}'),
    ('MODERATE',  'safety',                     null, 'Removed or redacted under the safety rule.', '{C12}'),
    ('MODERATE',  'confidentiality',            null, 'Removed or redacted under the confidentiality rule.', '{C12}'),
    ('MODERATE',  'harassment',                 null, 'Removed or redacted under the harassment rule.', '{C12}'),
    ('MODERATE',  'kept',                       null, 'Kept up: no published rule was broken.', '{C12}')
  ) as c(family, code, label_key, description, commitments)
 where v.version_no = 1 and v.status = 'draft'
on conflict (reason_code_version_id, family, code) do nothing;

-- ---------------------------------------------------------------------------------------
-- 5b. Operational parameters of 25 §2.2.24 (platform.config_parameters; changed by SetConfigParameter, audited).
-- Values are the document's stated defaults ("rec." values are proposals pending Ops sign-off, 25 §2.2.24);
-- ops.signoff_min_distinct_people = 2 is set by 35 R-087. ops.harmful_report_rate_alert_bps has no stated value
-- and is not seeded (the v1 alert job fails closed while it is unset).
-- ---------------------------------------------------------------------------------------
do $seed$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('ops.min_reasoning_chars', 'int', 'characters', '80'::jsonb, 'Minimum reasoning length on a proposed restriction (G6; 25 §4.2). Rec. 80, pending Ops sign-off.'),
      ('ops.signal_triage_business_days', 'int', 'business_days', '2'::jsonb, 'Operational triage target for T&S signals (SLA-TS-TRIAGE, no C-ID). Rec. 2, pending Ops sign-off.'),
      ('ops.enforcement_result_max_age_days', 'int', 'days', '7'::jsonb, 'Maximum age of a passing CI or production result for the claimability gate (25 §3.9). Rec. 7.'),
      ('ops.weakening_notice_days', 'int', 'days', '14'::jsonb, 'Notice before a weakening commitment parameter takes effect (25 §3.11). Rec. 14.'),
      ('ops.signoff_min_distinct_people', 'int', 'people', '2'::jsonb, 'Distinct people across Ops, Legal and Finance sign-offs (35 R-087).'),
      ('ops.two_person_min_eligible_humans', 'int', 'people', '2'::jsonb, 'Eligible people per two-person rule before a two-person commitment is claimable (K4, D-73). Rec. 2.'),
      ('ops.claim_breach_alert_threshold_bps', 'bps', 'bps', '500'::jsonb, 'Breach rate of a claimed commitment that raises a breach_threshold_alert (A-27 §3). Rec. 500.'),
      ('ops.welfare_small_n', 'int', 'people', '5'::jsonb, 'Welfare aggregates are suppressed below this n (00 §4, C15).'),
      ('ops.decision_sample_size', 'int', 'decisions', '5'::jsonb, 'Decision Records drawn into one QA-of-ops sample (A-01).')
    ) as t(key, value_type, unit, value, description)
  loop
    insert into platform.config_parameters (key, owner_module, value_type, unit, description)
    values (r.key, 'ops', r.value_type, r.unit, r.description)
    on conflict (key) do update set description = excluded.description, unit = excluded.unit
    returning id into v_id;
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, r.value, pg_catalog.now(), 'Default stated in 25 Ops, Trust & Safety §2.2.24', '00000000-0000-0000-0000-000000000000')
    on conflict (parameter_id, version_no) do nothing;
  end loop;
end
$seed$;


-- ---------------------------------------------------------------------------------------
-- 7. Rule precision (25 §7 ops.compute_rule_precision: signals that led to findings ÷ signals triaged, per rule
--    version), as a staff-readable reporting view for A-21 and 20 (security_invoker: the reader's RLS applies).
-- ---------------------------------------------------------------------------------------
create view ops.rule_precision_v with (security_invoker = true, security_barrier = true) as
  select r.rule_key, r.version_no,
         count(s.id) filter (where s.status in ('triaged_to_case','dismissed'))::int as triaged,
         count(s.id) filter (where s.case_id is not null and exists (
           select 1 from ops.case_findings f where f.case_id = s.case_id and f.kind = 'assert'
             and not exists (select 1 from ops.case_findings w where w.supersedes_finding_id = f.id)))::int as with_finding,
         case when count(s.id) filter (where s.status in ('triaged_to_case','dismissed')) = 0 then null
              else (10000 * count(s.id) filter (where s.case_id is not null and exists (
                     select 1 from ops.case_findings f where f.case_id = s.case_id and f.kind = 'assert'))
                    / count(s.id) filter (where s.status in ('triaged_to_case','dismissed')))::int end as precision_bps
    from ops.ts_rules r
    left join ops.ts_signals s on s.rule_id = r.id
   group by r.rule_key, r.version_no;
revoke all on ops.rule_precision_v from public, anon;
grant select on ops.rule_precision_v to authenticated, app_system, writer_ops;

-- ---------------------------------------------------------------------------------------
-- 8. Production probes exist for these ops controls (25 §4.10): they move from ci_only to both, so the claimability
--    gate needs a passing production probe as well as a passing CI result.
-- ---------------------------------------------------------------------------------------
update ops.enforcement_controls set probe_kind = 'both'
 where test_name in ('ops.c9.rule_inputs_allowed_only','ops.c9.forbidden_inputs_seeded','ops.c4.two_person_restriction',
                     'ops.c4.protective_lock_human_review','ops.c14.override_only_lowers','ops.c5.fraud_finding_two_person',
                     'ops.c12.removal_requires_rule');

-- ---------------------------------------------------------------------------------------
-- 6. app.* read helpers (owned by platform_owner, like app.is_staff_lead)
-- ---------------------------------------------------------------------------------------
create function app.practitioner_user_facts(p_practitioner_id uuid)
returns table (user_id uuid, time_zone text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id, u.time_zone
    from profile.practitioners p
    join iam.users u on u.id = p.user_id
   where p.id = p_practitioner_id
$$;
comment on function app.practitioner_user_facts(uuid) is 'User id and IANA time zone of a practitioner (25: conflict exclusion is_subject; exposure day in the practitioner''s zone, Q-25-13).';

-- Distinct active staff people holding any of the roles through an active, non-break-glass grant (25 §4.9 G7,
-- 35 R-087: external contracted staff count; break-glass access never makes someone an eligible approver).
create function app.eligible_staff_count(p_role_codes text[])
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(distinct sm.id)::int
    from iam.staff_members sm
    join iam.access_grants g on g.staff_member_id = sm.id
    join iam.roles r on r.id = g.role_id and r.status = 'active' and r.actor_kind = 'staff'
   where sm.status = 'active'
     and r.code = any (p_role_codes)
     and not g.is_break_glass
     and g.starts_at <= pg_catalog.now() and g.expires_at > pg_catalog.now()
     and not exists (select 1 from iam.access_grant_revocations rv where rv.access_grant_id = g.id)
     and not exists (select 1 from iam.access_grants g2 where g2.supersedes_grant_id = g.id and g2.starts_at <= pg_catalog.now())
$$;
comment on function app.eligible_staff_count(text[]) is 'Distinct active staff people with an active, non-break-glass grant of any of the roles (25 §4.9 staffing sufficiency).';

select platform.apply_schema_ownership('ops');

alter function app.practitioner_user_facts(uuid) owner to platform_owner;
alter function app.eligible_staff_count(text[]) owner to platform_owner;
revoke all on function app.practitioner_user_facts(uuid) from public;
revoke all on function app.eligible_staff_count(text[]) from public;
grant execute on function app.practitioner_user_facts(uuid) to app_system, writer_ops, ops_owner;
grant execute on function app.eligible_staff_count(text[]) to app_system, writer_ops, authenticated, ops_owner;

revoke all on function ops.commitment_status_public_rows() from public;
revoke all on function ops.get_public_commitment_parameter(text, timestamptz) from public;
grant execute on function ops.commitment_status_public_rows() to anon, authenticated, app_system, writer_ops;
revoke all on function ops.exposure_by_project_all(int) from public;
grant execute on function ops.exposure_by_project_all(int) to authenticated, app_system, writer_ops;
grant execute on function ops.get_public_commitment_parameter(text, timestamptz) to anon, authenticated, app_system, writer_ops;
