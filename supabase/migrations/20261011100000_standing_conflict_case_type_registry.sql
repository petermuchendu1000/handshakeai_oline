-- module: standing
-- class: reference
-- forward-fix: a module that decides a new kind of case inserts a row into `standing.conflict_case_types` in its
--              own reference migration, naming the staff permissions that may read that case type's exclusion set
--              (the 35 R-112 pattern, as for `reason_code_families` and `decision_subject_types`). This migration
--              is never edited; the case-type list only grows and a type is never removed while rows of it exist.
--
-- `application` and `qualification_attempt` as conflict-exclusion case types (18 §4.4, 35 R-085; 12 §4.1).
--
-- THE DEFECT THIS CLOSES. 12 calls `standing.GetConflictExclusions(caseType, caseId)` before every human decision
-- on an application or a qualification attempt, and the conflict check — correctly — fails closed when 18 cannot
-- answer. 18 registered neither case type, so the call failed 18's own **input** validation
-- (`CONFLICT_CASE_TYPES`) before any row was read, and `DraftVettingDecision`, `DecideApplication`,
-- `ApproveVettingDecision`, `RequestMoreInformation`, `AssignApplication`, `ConfirmCapacityWaitlist` and
-- `IssueQualificationResult` all refused with `dependency`. No application could be decided and no qualification
-- result issued: the whole human decision path of module 12.
--
-- REGISTRY, NOT A WIDER CHECK — the same argument the subject-type registry settled for the same schema
-- (`20261010510000_standing_decision_subject_type_registry.sql`), and this table needs it more, because a case
-- type carries something a check constraint cannot hold: **who may read it**. Until now
-- `conflict_exclusions__select__staff` named one permission, `appeals:read`, so the only staff who could read an
-- exclusion set were the appeals reviewers — a vetting reviewer deciding an application got an empty set, which a
-- conflict check reads as "nobody is excluded". Fail-open, invisible, and exactly the pool-widening direction.
-- The permission therefore belongs to the case type, as data, beside the owning module.
--
-- WHAT A REGISTERED CASE TYPE NEEDS, which is more than a name in a list:
--   1. a row here, so the foreign key admits exclusion rows of that type;
--   2. `read_permissions`, so the owner's staff can read the set RLS otherwise hides;
--   3. a conflict source — something that actually computes the rows. For `application` and
--      `qualification_attempt` that is 12, through `standing.compute_conflict_exclusions` from `writer_vetting`
--      (the OHS kernel route 12 §1 already names, as 25 uses it for `ts_case`), with the subject's declared
--      conflicts read from `iam.ListDeclaredConflicts` and the subject themself under `is_subject`. Without a
--      source a registered case type answers `[]` for ever, which is the fail-open above wearing a passing test.
-- `standing.ComputeConflictExclusions` (18's command) accepts the two types too, so 18 can compute them itself.
--
-- The rules these cases use (`is_subject`, `declared_conflict`) are already in `ck_conflict_exclusions__rule`, and
-- `standing.compute_conflict_exclusions` / `standing.get_conflict_exclusions` are already generic in
-- `p_case_type`, so no function body changes.

create table standing.conflict_case_types (
  id uuid not null default app.uuid_v7(),
  code text not null,
  owning_module text not null,
  -- Staff permissions that may read this case type's whole exclusion set. Anyone excluded always reads their own
  -- rows (18 §4.4 step 4: "Excluded reviewers see … the rule that excludes them"), which is the only thing a
  -- conflict check on the acting user needs, so this list governs seeing OTHER people's names on a case.
  read_permissions text[] not null,
  note text not null,
  constraint pk_conflict_case_types primary key (id),
  constraint uq_conflict_case_types__code unique (code),
  constraint ck_conflict_case_types__code check (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  constraint ck_conflict_case_types__note check (char_length(note) between 1 and 200),
  constraint ck_conflict_case_types__read_permissions
    check (array_length(read_permissions, 1) >= 1 and array_position(read_permissions, null) is null),
  constraint ck_conflict_case_types__owning_module check (owning_module in
    ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform'))
);
comment on table standing.conflict_case_types is 'class:reference; retention:standing_case; the conflict-exclusion case-type registry (18 §4.4, 35 R-085). One row per kind of case a module excludes people from deciding, with the staff permissions that may read its exclusion set. `code` is the natural key `conflict_exclusions.case_type` references by value; the primary key is the uuid_v7 `id` every table carries (00 §3.1, MIG-PK), as on decision_subject_types.';

alter table standing.conflict_case_types enable row level security;
alter table standing.conflict_case_types force row level security;
-- Same audience as this schema's other reference tables (18 §6.2).
create policy conflict_case_types__select__staff on standing.conflict_case_types
  for select to authenticated using ((select app.actor_kind()) = 'staff');
create policy conflict_case_types__select__system on standing.conflict_case_types
  for select to app_system using (true);
create policy conflict_case_types__select__writer on standing.conflict_case_types
  for select to writer_standing using (true);
create policy conflict_case_types__select__kernel on standing.conflict_case_types
  for select to standing_owner using (true);
create trigger conflict_case_types__no_truncate
  before truncate on standing.conflict_case_types
  for each statement execute function platform.forbid_mutation();

revoke all on standing.conflict_case_types from public, anon, authenticated, app_system, app_retention;
grant select on standing.conflict_case_types to authenticated, app_system, writer_standing;

-- The registry. The four types 18 §4.4 named, 16's `challenge` (added 10 October), and 12's two.
-- `appeals:read` is on every row so the appeals reviewers keep exactly the reach they had before this migration.
insert into standing.conflict_case_types (code, owning_module, read_permissions, note) values
  ('account_review',        'standing', '{appeals:read,account_reviews:read,advocacy:write}',  'An account review 18 opens (18 §4.4); its reasons and restrictions are decided by staff. 24 reads it before assigning an Advocate (18 §4.4 step 0).'),
  ('appeal',                'standing', '{appeals:read,advocacy:write}',                       'An appeal against a Decision Record (18 §4.4); level 2 also excludes whoever decided level 1. 24 reads it before assigning an Advocate.'),
  ('promotion_application', 'record',   '{appeals:read}',                                     'A level promotion 19 decides (19 §4.11); 18 holds the exclusions.'),
  ('ts_case',               'ops',      '{appeals:read}',                                     'A Trust and Safety case 25 investigates (25 §4.2); 25 computes through the kernel function.'),
  ('challenge',             'quality',  '{appeals:read}',                                     'A challenge to a Referee review (16 §4.2); 16 merges its own rules on top.'),
  ('application',           'vetting',  '{appeals:read,applications:read}',                   'An application 12 decides (12 §4.1): assignment, drafting, deciding, second approval, information requests and bulk capacity waitlisting.'),
  ('qualification_attempt', 'vetting',  '{appeals:read,applications:read,qualification_results:decide}', 'A paid qualification attempt 12 grades (12 §4.3): grader assignment and the issued result.');

-- The check constraint becomes the foreign key. Pre-existing rows are all of registered types (the four original
-- plus `challenge`), so the key validates without a rewrite of history.
alter table standing.conflict_exclusions
  drop constraint ck_conflict_exclusions__case_type;
alter table standing.conflict_exclusions
  add constraint fk_conflict_exclusions__case_type foreign key (case_type)
  references standing.conflict_case_types (code);
comment on constraint fk_conflict_exclusions__case_type on standing.conflict_exclusions is
  'The cases 18 computes exclusions for are reference data, not a check constraint 18 owns: a module registers its own case type (18 §4.4, 35 R-112 pattern).';

-- ---------------------------------------------------------------------------------------
-- Reading an exclusion set: the case type says which permission, not one hard-coded name
-- ---------------------------------------------------------------------------------------
create function standing.staff_can_read_case_exclusions(p_case_type text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select pg_catalog.bool_or(app.staff_can(perm))
      from standing.conflict_case_types t
      cross join pg_catalog.unnest(t.read_permissions) as perm
     where t.code = p_case_type), false);
$$;
comment on function standing.staff_can_read_case_exclusions(text) is 'True when the signed-in staff member holds one of the case type''s registered read permissions (standing.conflict_case_types.read_permissions, 18 §4.4). Definer, because the registry is staff-only and the predicate is used in RLS.';
revoke all on function standing.staff_can_read_case_exclusions(text) from public;
grant execute on function standing.staff_can_read_case_exclusions(text) to authenticated, app_system, standing_owner, platform_owner,
  writer_standing, writer_vetting, writer_quality, writer_ops, writer_record, writer_support;

-- Was: `app.staff_can('appeals:read') or excluded_user_id = app.uid()`. A vetting reviewer holds no `appeals:read`,
-- so an application's exclusion set read as empty for the only people who decide applications.
alter policy conflict_exclusions__select__staff on standing.conflict_exclusions
  using ((select standing.staff_can_read_case_exclusions(case_type)) or excluded_user_id = (select app.uid()));

-- ---------------------------------------------------------------------------------------
-- 12's conflict source: `writer_vetting` computes and reads, as `writer_ops` does for `ts_case`
-- ---------------------------------------------------------------------------------------
grant execute on function standing.compute_conflict_exclusions(text, uuid, jsonb, text) to writer_vetting;
grant execute on function standing.get_conflict_exclusions(text, uuid) to writer_vetting;

-- `is_subject` needs the case subject's user id, and 12 holds only `practitioner_id` (no foreign key crosses a
-- module schema, R-021). `app.practitioner_user_facts` is the shared kernel helper for exactly that resolution;
-- 25 already uses it from `writer_ops`. Granted to `writer_vetting` only — not to `authenticated` — so the
-- practitioner-to-user mapping is reachable inside 12's writer section and nowhere else.
grant execute on function app.practitioner_user_facts(uuid) to writer_vetting;
