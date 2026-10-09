-- module: standing
-- class: expand
-- forward-fix: append-only and frozen rows are never edited by a migration; a faulty rule is replaced by a later expand migration (create or replace, new constraint added not valid then validated).
--
-- Module 18 (Standing & Appeals), case part: the restriction scope catalogue, conflict exclusions, account reviews and
-- their reasons, restrictions, appeals with responses, attachments, messages and drafts, appeal decisions and
-- findings, remedies, outcome feedback, Standing events and the Standing status projection, plus the practitioner
-- Decision Record view (18 §2.2, §3.1–§3.5, §3.8, §6.2; 35 R-085, R-086, R-095, R-106–R-110, R-113, R-115(d), R-126).
-- Built on the M2 ledger (20261008200000–200200); nothing there is redefined except, as 18 §4.1 and §6.2 require:
--   * standing.record_decision gains the conflict-exclusion guard (STANDING.ACTOR_EXCLUDED_BY_CONFLICT) through
--     create or replace; its body moves to standing._record_decision(jsonb, boolean) so the kernel case commands can
--     record their own `standing` actions inside another module's writer transaction;
--   * decision_records__select__staff gains the exclusion predicate (alter policy);
--   * app.cited_object_owner resolves the new cited objects (create or replace).
-- Build decisions (report): `standing.restriction_scopes` is the R-110 scope catalogue as data; conflict_exclusions
-- also accepts case_type `ts_case` so 25's `conflict_exclusion_set_id` and RLS read one exclusion store (25 §6.2).

-- ---------------------------------------------------------------------------------------
-- Pure helpers
-- ---------------------------------------------------------------------------------------

-- Pages a restriction never blocks (35 R-110): Pay E-29–E-34, Standing E-39–E-43, Help, Contact, Data and
-- Settings E-49–E-56.
create function standing.rights_page_ids() returns text[]
language sql immutable parallel safe set search_path = '' as $$
  select array['E-29','E-30','E-31','E-32','E-33','E-34','E-39','E-40','E-41','E-42','E-43',
               'E-49','E-50','E-51','E-52','E-53','E-54','E-55','E-56']::text[]
$$;

-- Breadth of a restriction scope, for "supersede only narrows" (18 §3.2).
create function standing.scope_rank(p_scope text) returns int
language sql immutable parallel safe set search_path = '' as $$
  select case p_scope when 'account' then 3 when 'new_briefs' then 2 when 'referee' then 1 when 'engagement' then 1 end
$$;

-- ---------------------------------------------------------------------------------------
-- standing.restriction_scopes: the scope catalogue (35 R-110, D-04)
-- ---------------------------------------------------------------------------------------
create table standing.restriction_scopes (
  id uuid not null default app.uuid_v7(),
  scope text not null,
  label_key text not null,
  effect text not null,
  blocked_page_ids text[] not null default '{}',
  always_available_page_ids text[] not null,
  access_mode text not null,
  constraint pk_restriction_scopes primary key (id),
  constraint uq_restriction_scopes__scope unique (scope),
  constraint ck_restriction_scopes__scope check (scope in ('engagement','new_briefs','referee','account')),
  constraint ck_restriction_scopes__effect check (effect in ('engagement_work','new_briefs','referee_work','limited_shell')),
  constraint ck_restriction_scopes__access_mode check (access_mode in ('full','limited_shell')
    and ((access_mode = 'limited_shell') = (scope = 'account'))),
  constraint ck_restriction_scopes__page_ids check (array_to_string(blocked_page_ids || always_available_page_ids, ',')
    ~ '^([MEWLAS]-[0-9]{2,3}(,[MEWLAS]-[0-9]{2,3})*)?$'),
  -- R-110: no scope ever covers Help, Contact, Pay, Standing or Data routes.
  constraint ck_restriction_scopes__rights_routes_open check (
    not (blocked_page_ids && standing.rights_page_ids()) and always_available_page_ids @> standing.rights_page_ids())
);
comment on table standing.restriction_scopes is 'class:reference; the restriction scope catalogue (35 R-110): what each scope blocks and the rights routes it never blocks; retention:reference';

insert into standing.restriction_scopes (scope, label_key, effect, blocked_page_ids, always_available_page_ids, access_mode) values
  ('engagement', 'standing.scope.engagement', 'engagement_work', '{W-01,W-02,W-03,W-04,W-06}', standing.rights_page_ids(), 'full'),
  ('new_briefs', 'standing.scope.new_briefs', 'new_briefs',      '{E-16}',                     standing.rights_page_ids(), 'full'),
  ('referee',    'standing.scope.referee',    'referee_work',    '{E-45,W-05}',                standing.rights_page_ids(), 'full'),
  ('account',    'standing.scope.account',    'limited_shell',   '{}',                         standing.rights_page_ids(), 'limited_shell')
on conflict (scope) do update set label_key = excluded.label_key, effect = excluded.effect,
  blocked_page_ids = excluded.blocked_page_ids, always_available_page_ids = excluded.always_available_page_ids,
  access_mode = excluded.access_mode;

-- ---------------------------------------------------------------------------------------
-- standing.conflict_exclusions (append-only; the effective set is the union)
-- ---------------------------------------------------------------------------------------
create table standing.conflict_exclusions (
  id uuid not null default app.uuid_v7(),
  case_type text not null,
  case_id uuid not null,
  excluded_user_id uuid not null,
  rule text not null,
  source_ref_type text,
  source_ref_id uuid,
  computed_by_job text not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_conflict_exclusions primary key (id),
  constraint uq_conflict_exclusions__case_type__case_id__excluded_user_id__rule unique (case_type, case_id, excluded_user_id, rule),
  constraint ck_conflict_exclusions__case_type check (case_type in ('account_review','appeal','promotion_application','ts_case')),
  constraint ck_conflict_exclusions__rule check (rule in ('is_subject','made_or_approved_original_dr','made_or_approved_related_dr',
    'investigated_ts_case','current_referee_or_panel_lead','requesting_delivery_lead','reports_to_original_decider',
    'declared_conflict','practitioner_advocate_for_subject','decided_earlier_level')),
  constraint ck_conflict_exclusions__source_ref_type check (source_ref_type is null or source_ref_type ~ '^[a-z_]{1,40}$'),
  constraint ck_conflict_exclusions__computed_by_job check (char_length(computed_by_job) between 1 and 120)
);
create index ix_conflict_exclusions__excluded_user_id on standing.conflict_exclusions (excluded_user_id);
create index ix_conflict_exclusions__case on standing.conflict_exclusions (case_type, case_id);
comment on table standing.conflict_exclusions is 'class:append_only; scope:staff; retention:standing_case';
create trigger conflict_exclusions__append_only before update or delete on standing.conflict_exclusions
  for each row execute function platform.forbid_mutation();
create trigger conflict_exclusions__no_truncate before truncate on standing.conflict_exclusions
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- standing.account_reviews (mutable; opened only through the kernel OpenAccountReview)
-- ---------------------------------------------------------------------------------------
create table standing.account_reviews (
  id uuid not null default app.uuid_v7(),
  ref text not null,
  practitioner_id uuid not null,
  kind text not null,
  category text not null,
  origin_module text not null,
  origin_ref_type text not null,
  origin_ref_id uuid not null,
  status text not null default 'open',
  opened_dr_id uuid not null,
  opened_at timestamptz not null,
  opened_by_role text not null,
  respond_by_at timestamptz not null,
  decision_promised_on date not null,
  linked_hold_ids uuid[] not null default '{}',
  pauses_new_record_sharing boolean not null default false,
  accepted_finding_at timestamptz,
  deciding_appeal_id uuid,
  outcome text,
  outcome_dr_id uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_account_reviews primary key (id),
  constraint uq_account_reviews__ref unique (ref),
  constraint fk_account_reviews__opened_dr_id foreign key (opened_dr_id) references standing.decision_records (id),
  constraint fk_account_reviews__outcome_dr_id foreign key (outcome_dr_id) references standing.decision_records (id),
  constraint ck_account_reviews__ref check (ref ~ '^AR-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_account_reviews__kind check (kind in ('review','information_request')),
  constraint ck_account_reviews__category check (category in ('authenticity','identity','account_sharing','credential_mismatch',
    'confidentiality','harassment','payment_fraud','quality_pattern','policy','information_request')),
  constraint ck_account_reviews__kind_category check ((kind = 'information_request') = (category = 'information_request')),
  constraint ck_account_reviews__origin_module check (origin_module in ('ops','quality','profile','staffing','pay')),
  constraint ck_account_reviews__origin_ref_type check (origin_ref_type ~ '^[a-z_]{1,40}$'),
  constraint ck_account_reviews__status check (status in ('open','responded','in_review','decided','withdrawn','closed')),
  constraint ck_account_reviews__status_kind check (status not in ('responded','closed') or kind = 'information_request'),
  constraint ck_account_reviews__opened_by_role check (char_length(opened_by_role) between 1 and 60),
  constraint ck_account_reviews__respond_by_at check (respond_by_at > opened_at),
  constraint ck_account_reviews__outcome check (outcome is null or outcome in ('cleared','partly_upheld','upheld','withdrawn','information_confirmed')),
  constraint ck_account_reviews__outcome_required check ((status in ('decided','withdrawn','closed')) = (outcome is not null)),
  constraint ck_account_reviews__outcome_dr check (status not in ('decided','withdrawn','closed') or (outcome_dr_id is not null and decided_at is not null))
);
create index ix_account_reviews__practitioner_id__status on standing.account_reviews (practitioner_id, status);
create index ix_account_reviews__status__respond_by_at on standing.account_reviews (status, respond_by_at);
create index ix_account_reviews__origin_ref_type__origin_ref_id on standing.account_reviews (origin_ref_type, origin_ref_id);
comment on table standing.account_reviews is 'class:mutable (opened through the kernel only); scope:practitioner-private, staff scoped; retention:standing_case';
create trigger account_reviews__set_audit_columns before insert or update on standing.account_reviews
  for each row execute function platform.set_audit_columns();

-- Facts are frozen at opening; status moves along 18 §3.1 only.
create function standing.account_reviews_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'STANDING.CASE_IMMUTABLE: account reviews are never deleted' using errcode = 'restrict_violation';
  end if;
  if (new.id, new.ref, new.practitioner_id, new.kind, new.category, new.origin_module, new.origin_ref_type, new.origin_ref_id,
      new.opened_dr_id, new.opened_at, new.opened_by_role)
     is distinct from
     (old.id, old.ref, old.practitioner_id, old.kind, old.category, old.origin_module, old.origin_ref_type, old.origin_ref_id,
      old.opened_dr_id, old.opened_at, old.opened_by_role) then
    raise exception 'STANDING.CASE_IMMUTABLE: the facts of an account review are frozen at opening' using errcode = 'restrict_violation';
  end if;
  if old.linked_hold_ids is distinct from new.linked_hold_ids and not (new.linked_hold_ids @> old.linked_hold_ids) then
    raise exception 'STANDING.CASE_IMMUTABLE: linked holds are only ever added' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (
       ('open','in_review'), ('open','withdrawn'), ('in_review','withdrawn'), ('in_review','decided'),
       ('open','responded'), ('responded','open'), ('open','closed'), ('responded','closed'), ('responded','withdrawn')) then
    raise exception 'STANDING.REVIEW_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status in ('withdrawn','closed') and new is distinct from old then
    raise exception 'STANDING.REVIEW_TRANSITION_INVALID: % is final', old.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger account_reviews__guard before update or delete on standing.account_reviews
  for each row execute function standing.account_reviews_guard();
create trigger account_reviews__no_truncate before truncate on standing.account_reviews
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- standing.account_review_reasons (append-only, frozen at opening)
-- ---------------------------------------------------------------------------------------
create table standing.account_review_reasons (
  id uuid not null default app.uuid_v7(),
  account_review_id uuid not null,
  position int not null,
  reason_code_id uuid not null,
  sentence_sha256 char(64) not null,
  clause_ref text not null,
  policy_document_version_id uuid,
  method_sha256 char(64),
  resolution_hint_sha256 char(64) not null,
  affects_record boolean not null default false,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_account_review_reasons primary key (id),
  constraint fk_account_review_reasons__account_review_id foreign key (account_review_id) references standing.account_reviews (id),
  constraint fk_account_review_reasons__reason_code_id foreign key (reason_code_id) references standing.reason_codes (id),
  constraint uq_account_review_reasons__account_review_id__position unique (account_review_id, position),
  constraint ck_account_review_reasons__position check (position between 1 and 10),
  constraint ck_account_review_reasons__clause_ref check (char_length(clause_ref) between 1 and 120),
  constraint ck_account_review_reasons__hashes check (sentence_sha256 ~ '^[0-9a-f]{64}$' and resolution_hint_sha256 ~ '^[0-9a-f]{64}$'
    and (method_sha256 is null or method_sha256 ~ '^[0-9a-f]{64}$'))
);
comment on table standing.account_review_reasons is 'class:append_only; scope:practitioner-private, staff scoped; retention:standing_case';
create trigger account_review_reasons__append_only before update or delete on standing.account_review_reasons
  for each row execute function platform.forbid_mutation();
create trigger account_review_reasons__no_truncate before truncate on standing.account_review_reasons
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- standing.restrictions (mutable status; scope immutable; created only by the kernel ImposeRestriction)
-- ---------------------------------------------------------------------------------------
create table standing.restrictions (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  account_review_id uuid not null,
  scope text not null,
  engagement_id uuid,
  field_id uuid,
  kind text not null,
  status text not null default 'active',
  reason_code_id uuid not null,
  least_restrictive_note_sha256 char(64),
  in_flight_policy text not null,
  effective_from timestamptz not null,
  review_on date not null,
  imposed_dr_id uuid not null,
  supersedes_id uuid,
  superseded_by_id uuid,
  lifted_at timestamptz,
  lifted_dr_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_restrictions primary key (id),
  constraint fk_restrictions__account_review_id foreign key (account_review_id) references standing.account_reviews (id),
  constraint fk_restrictions__scope foreign key (scope) references standing.restriction_scopes (scope),
  constraint fk_restrictions__reason_code_id foreign key (reason_code_id) references standing.reason_codes (id),
  constraint fk_restrictions__imposed_dr_id foreign key (imposed_dr_id) references standing.decision_records (id),
  constraint fk_restrictions__lifted_dr_id foreign key (lifted_dr_id) references standing.decision_records (id),
  constraint fk_restrictions__supersedes_id foreign key (supersedes_id) references standing.restrictions (id),
  constraint fk_restrictions__superseded_by_id foreign key (superseded_by_id) references standing.restrictions (id),
  constraint ck_restrictions__engagement check ((scope = 'engagement') = (engagement_id is not null)),
  constraint ck_restrictions__field check (field_id is null or scope = 'referee'),
  constraint ck_restrictions__kind check (kind in ('interim','final','protective')),
  constraint ck_restrictions__status check (status in ('active','lifted','superseded')),
  constraint ck_restrictions__least_restrictive_note check (
    (least_restrictive_note_sha256 is null or least_restrictive_note_sha256 ~ '^[0-9a-f]{64}$')
    and (scope <> 'account' or least_restrictive_note_sha256 is not null)),
  constraint ck_restrictions__in_flight_policy check (in_flight_policy in ('finish_and_pay','return_and_pay')),
  constraint ck_restrictions__lifted check ((status = 'lifted') = (lifted_at is not null) and (lifted_at is null) = (lifted_dr_id is null)),
  constraint ck_restrictions__superseded check ((status = 'superseded') = (superseded_by_id is not null))
);
create index ix_restrictions__practitioner_id__status on standing.restrictions (practitioner_id, status);
create index ix_restrictions__engagement_id on standing.restrictions (engagement_id) where status = 'active' and engagement_id is not null;
create index ix_restrictions__review_on on standing.restrictions (review_on) where status = 'active';
create index ix_restrictions__account_review_id on standing.restrictions (account_review_id);
comment on table standing.restrictions is 'class:mutable (scope immutable, trigger restrictions__immutable_scope); scope:practitioner-private, staff scoped; retention:standing_case';
create trigger restrictions__set_audit_columns before insert or update on standing.restrictions
  for each row execute function platform.set_audit_columns();

-- 18 §2.2: every column except status, superseded_by_id, lifted_at, lifted_dr_id and the audit columns is frozen;
-- status only moves from active (18 §3.2).
create function standing.restrictions_immutable_scope()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'STANDING.RESTRICTION_IMMUTABLE: restrictions are never deleted' using errcode = 'restrict_violation';
  end if;
  if (new.id, new.practitioner_id, new.account_review_id, new.scope, new.engagement_id, new.field_id, new.kind,
      new.reason_code_id, new.least_restrictive_note_sha256, new.in_flight_policy, new.effective_from, new.review_on,
      new.imposed_dr_id, new.supersedes_id)
     is distinct from
     (old.id, old.practitioner_id, old.account_review_id, old.scope, old.engagement_id, old.field_id, old.kind,
      old.reason_code_id, old.least_restrictive_note_sha256, old.in_flight_policy, old.effective_from, old.review_on,
      old.imposed_dr_id, old.supersedes_id) then
    raise exception 'STANDING.RESTRICTION_SCOPE_IMMUTABLE: narrow or convert a restriction by superseding it' using errcode = 'restrict_violation';
  end if;
  if old.status <> 'active' and new is distinct from old then
    raise exception 'STANDING.RESTRICTION_NOT_ACTIVE: a % restriction never changes', old.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger restrictions__immutable_scope before update or delete on standing.restrictions
  for each row execute function standing.restrictions_immutable_scope();
create trigger restrictions__no_truncate before truncate on standing.restrictions
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- standing.appeals
-- ---------------------------------------------------------------------------------------
create table standing.appeals (
  id uuid not null default app.uuid_v7(),
  ref text not null,
  practitioner_id uuid not null,
  subject_type text not null,
  subject_id uuid not null,
  account_review_id uuid,
  original_dr_id uuid not null,
  review_level int not null,
  parent_appeal_id uuid,
  origin text not null,
  status text not null default 'submitted',
  statement_sha256 char(64),
  has_new_evidence boolean not null default false,
  is_late boolean not null default false,
  late_reason_sha256 char(64),
  wants_call boolean not null default false,
  field_id uuid,
  requires_field_qualification boolean not null,
  held_amount_minor bigint,
  held_currency char(3),
  submitted_at timestamptz not null,
  sla_clock_id uuid not null,
  decision_due_at timestamptz not null,
  assigned_reviewer_user_id uuid,
  assigned_at timestamptz,
  escalated_at timestamptz,
  extended_until timestamptz,
  withdrawn_at timestamptz,
  withdrawn_by_kind text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_appeals primary key (id),
  constraint uq_appeals__ref unique (ref),
  constraint fk_appeals__account_review_id foreign key (account_review_id) references standing.account_reviews (id),
  constraint fk_appeals__original_dr_id foreign key (original_dr_id) references standing.decision_records (id),
  constraint fk_appeals__parent_appeal_id foreign key (parent_appeal_id) references standing.appeals (id),
  constraint ck_appeals__ref check (ref ~ '^(AR|RV)-[0-9A-HJKMNP-TV-Z]{6}-R[1-9]$'),
  constraint ck_appeals__subject_type check (subject_type in ('account_review','ending','application_decision','level_change','pay_dispute')),
  constraint ck_appeals__account_review check ((subject_type = 'account_review') = (account_review_id is not null)
    and (account_review_id is null or account_review_id = subject_id)),
  constraint ck_appeals__review_level check (review_level in (1, 2)),
  constraint ck_appeals__parent check ((review_level = 2) = (parent_appeal_id is not null)),
  constraint ck_appeals__new_evidence check (review_level = 1 or has_new_evidence),
  constraint ck_appeals__origin check (origin in ('practitioner_request','default_review')),
  constraint ck_appeals__status check (status in ('submitted','assigned','escalated','decided','withdrawn')),
  constraint ck_appeals__hashes check ((statement_sha256 is null or statement_sha256 ~ '^[0-9a-f]{64}$')
    and (late_reason_sha256 is null or late_reason_sha256 ~ '^[0-9a-f]{64}$')),
  constraint ck_appeals__late_reason check (not (is_late and origin = 'practitioner_request') or late_reason_sha256 is not null),
  constraint ck_appeals__held check ((held_amount_minor is null or held_amount_minor >= 0)
    and (held_currency is null or held_currency ~ '^[A-Z]{3}$') and ((held_amount_minor is null) = (held_currency is null))),
  constraint ck_appeals__assigned check (status <> 'assigned' or (assigned_reviewer_user_id is not null and assigned_at is not null)),
  constraint ck_appeals__escalated check (status <> 'escalated' or escalated_at is not null),
  constraint ck_appeals__withdrawn check ((status = 'withdrawn') = (withdrawn_at is not null)
    and (withdrawn_at is null) = (withdrawn_by_kind is null)),
  constraint ck_appeals__withdrawn_by_kind check (withdrawn_by_kind is null or withdrawn_by_kind in ('practitioner','origin_team')),
  constraint ck_appeals__default_not_withdrawn_by_practitioner check (not (origin = 'default_review' and withdrawn_by_kind = 'practitioner'))
);
-- STD-14: one live appeal per subject and level.
create unique index uq_appeals__subject_type__subject_id__review_level on standing.appeals (subject_type, subject_id, review_level)
  where status <> 'withdrawn';
create index ix_appeals__status__decision_due_at on standing.appeals (status, decision_due_at);
create index ix_appeals__assigned_reviewer_user_id__status on standing.appeals (assigned_reviewer_user_id, status);
create index ix_appeals__practitioner_id on standing.appeals (practitioner_id);
comment on table standing.appeals is 'class:mutable; scope:practitioner-private, staff scoped and conflict-filtered; retention:standing_case. sla_clock_id is the SLA-APPEAL clock started in the SubmitAppeal transaction (STD-7)';
create trigger appeals__set_audit_columns before insert or update on standing.appeals
  for each row execute function platform.set_audit_columns();

alter table standing.account_reviews
  add constraint fk_account_reviews__deciding_appeal_id foreign key (deciding_appeal_id) references standing.appeals (id);

-- ---------------------------------------------------------------------------------------
-- RLS helpers in `app` (00 §5.3, 18 §6.2, 35 R-086): owned by platform_owner, stable, security definer.
-- ---------------------------------------------------------------------------------------
create function app.user_excluded_from_case(p_case_type text, p_case_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_case_type is not null and p_case_id is not null and p_user_id is not null
     and exists (select 1 from standing.conflict_exclusions x
                  where x.case_type = p_case_type and x.case_id = p_case_id and x.excluded_user_id = p_user_id)
$$;
comment on function app.user_excluded_from_case(text, uuid, uuid) is 'True when the user is in the case''s conflict exclusions (18 §4.4, Ops §0.5).';

create function app.is_excluded_from_case(p_case_type text, p_case_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.user_excluded_from_case(p_case_type, p_case_id, app.uid())
$$;
comment on function app.is_excluded_from_case(text, uuid) is 'True when the requesting user is excluded from the case (18 §6.2).';

create function app.appeal_owner(p_appeal_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.practitioner_id from standing.appeals a where a.id = p_appeal_id
$$;
comment on function app.appeal_owner(uuid) is 'Practitioner an appeal belongs to (18 §6.2).';

create function app.standing_thread_owner(p_thread_type text, p_thread_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case p_thread_type
           when 'appeal' then (select a.practitioner_id from standing.appeals a where a.id = p_thread_id)
           when 'account_review' then (select r.practitioner_id from standing.account_reviews r where r.id = p_thread_id)
         end
$$;
comment on function app.standing_thread_owner(text, uuid) is 'Practitioner a Standing message thread belongs to (18 §6.2).';

-- ---------------------------------------------------------------------------------------
-- Appeal children
-- ---------------------------------------------------------------------------------------
create table standing.appeal_reason_responses (
  id uuid not null default app.uuid_v7(),
  appeal_id uuid not null,
  account_review_reason_id uuid,
  position int not null,
  stance text not null,
  response_sha256 char(64),
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_appeal_reason_responses primary key (id),
  constraint fk_appeal_reason_responses__appeal_id foreign key (appeal_id) references standing.appeals (id),
  constraint fk_appeal_reason_responses__account_review_reason_id foreign key (account_review_reason_id) references standing.account_review_reasons (id),
  constraint uq_appeal_reason_responses__appeal_id__position unique (appeal_id, position),
  constraint ck_appeal_reason_responses__position check (position between 1 and 10),
  constraint ck_appeal_reason_responses__stance check (stance in ('agree','disagree','partly')),
  constraint ck_appeal_reason_responses__response_sha256 check (response_sha256 is null or response_sha256 ~ '^[0-9a-f]{64}$')
);
comment on table standing.appeal_reason_responses is 'class:append_only (frozen at submission); scope:practitioner-private, staff scoped; retention:standing_case';
create trigger appeal_reason_responses__append_only before update or delete on standing.appeal_reason_responses
  for each row execute function platform.forbid_mutation();
create trigger appeal_reason_responses__no_truncate before truncate on standing.appeal_reason_responses
  for each statement execute function platform.forbid_mutation();

create table standing.appeal_attachments (
  id uuid not null default app.uuid_v7(),
  appeal_id uuid not null,
  kind text not null,
  evidence_item_id uuid,
  record_type text,
  record_id uuid,
  captured_evidence_item_id uuid,
  caption_sha256 char(64),
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_appeal_attachments primary key (id),
  constraint fk_appeal_attachments__appeal_id foreign key (appeal_id) references standing.appeals (id),
  constraint fk_appeal_attachments__evidence_item_id foreign key (evidence_item_id) references standing.evidence_items (id),
  constraint fk_appeal_attachments__captured_evidence_item_id foreign key (captured_evidence_item_id) references standing.evidence_items (id),
  constraint ck_appeal_attachments__kind check (kind in ('file','system_record')),
  constraint ck_appeal_attachments__file check ((kind = 'file') = (evidence_item_id is not null)),
  constraint ck_appeal_attachments__record_type check (record_type is null or record_type in ('work_log_entry','brief_draft',
    'submission','review_outcome','challenge_outcome','pay_line')),
  constraint ck_appeal_attachments__system_record check (kind <> 'system_record' or (record_type is not null and record_id is not null)),
  constraint ck_appeal_attachments__caption_sha256 check (caption_sha256 is null or caption_sha256 ~ '^[0-9a-f]{64}$')
);
create index ix_appeal_attachments__appeal_id on standing.appeal_attachments (appeal_id);
comment on table standing.appeal_attachments is 'class:append_only (a captured snapshot is a second row); scope:practitioner-private, staff scoped; retention:standing_case';
create trigger appeal_attachments__append_only before update or delete on standing.appeal_attachments
  for each row execute function platform.forbid_mutation();
create trigger appeal_attachments__no_truncate before truncate on standing.appeal_attachments
  for each statement execute function platform.forbid_mutation();

create table standing.appeal_messages (
  id uuid not null default app.uuid_v7(),
  thread_type text not null,
  account_review_id uuid,
  appeal_id uuid,
  kind text not null,
  author_kind text not null,
  author_user_id uuid,
  visibility text not null,
  addressed_to text,
  due_at timestamptz,
  in_reply_to_id uuid,
  body_sha256 char(64) not null,
  extension_business_days int,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_appeal_messages primary key (id),
  constraint fk_appeal_messages__account_review_id foreign key (account_review_id) references standing.account_reviews (id),
  constraint fk_appeal_messages__appeal_id foreign key (appeal_id) references standing.appeals (id),
  constraint fk_appeal_messages__in_reply_to_id foreign key (in_reply_to_id) references standing.appeal_messages (id),
  constraint ck_appeal_messages__thread_type check (thread_type in ('account_review','appeal')),
  constraint ck_appeal_messages__thread check ((account_review_id is null) <> (appeal_id is null)
    and ((thread_type = 'appeal') = (appeal_id is not null))),
  constraint ck_appeal_messages__kind check (kind in ('add_information','information_request','information_response','reviewer_note',
    'original_team_reply','extension_request','extension_agreement','extension_refusal','acceptance_statement','system_notice')),
  constraint ck_appeal_messages__author_kind check (author_kind in ('practitioner','reviewer','original_team','advocate','system')),
  constraint ck_appeal_messages__author_user_id check (author_user_id is not null or author_kind = 'system'),
  constraint ck_appeal_messages__visibility check (visibility in ('practitioner_visible','internal')),
  constraint ck_appeal_messages__internal_kinds check (kind not in ('reviewer_note','original_team_reply') or visibility = 'internal'),
  constraint ck_appeal_messages__addressed_to check (addressed_to is null or addressed_to in ('practitioner','original_team')),
  constraint ck_appeal_messages__information_request check (kind <> 'information_request' or (addressed_to is not null and due_at is not null)),
  constraint ck_appeal_messages__body_sha256 check (body_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_appeal_messages__extension check (
    (extension_business_days is null or extension_business_days >= 1)
    and ((kind = 'extension_request') = (extension_business_days is not null)))
);
create index ix_appeal_messages__account_review_id__recorded_at on standing.appeal_messages (account_review_id, recorded_at);
create index ix_appeal_messages__appeal_id__recorded_at on standing.appeal_messages (appeal_id, recorded_at);
comment on table standing.appeal_messages is 'class:append_only (a correction is a new message); scope:practitioner sees practitioner_visible rows of own cases, staff scoped and conflict-filtered; retention:standing_case. extension_business_days <= C4.appeal_extension_max_business_days is checked by the command (parameter read)';
create trigger appeal_messages__append_only before update or delete on standing.appeal_messages
  for each row execute function platform.forbid_mutation();
create trigger appeal_messages__no_truncate before truncate on standing.appeal_messages
  for each statement execute function platform.forbid_mutation();

create table standing.appeal_drafts (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  subject_type text not null,
  subject_id uuid not null,
  review_level int not null default 1,
  current_step int not null,
  content jsonb not null,
  content_schema_version int not null default 1,
  pending_file_ids uuid[] not null default '{}',
  revision int not null default 1,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pk_appeal_drafts primary key (id),
  constraint uq_appeal_drafts__practitioner_subject_level unique (practitioner_id, subject_type, subject_id, review_level),
  constraint ck_appeal_drafts__subject_type check (subject_type in ('account_review','ending','application_decision','level_change','pay_dispute')),
  constraint ck_appeal_drafts__review_level check (review_level in (1, 2)),
  constraint ck_appeal_drafts__current_step check (current_step between 1 and 3),
  constraint ck_appeal_drafts__content check (jsonb_typeof(content) = 'object'),
  constraint ck_appeal_drafts__revision check (revision >= 1),
  constraint ck_appeal_drafts__pending_file_ids check (cardinality(pending_file_ids) <= 10)
);
comment on table standing.appeal_drafts is 'class:ephemeral (deleted by app_retention after expires_at); scope:practitioner-private; retention:ephemeral_draft';

create table standing.appeal_decisions (
  id uuid not null default app.uuid_v7(),
  appeal_id uuid not null,
  status text not null default 'draft',
  outcome text,
  grounds text,
  reasoning_text text,
  reasoning_sha256 char(64),
  next_steps_sha256 char(64),
  decided_by_user_id uuid,
  published_at timestamptz,
  dr_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_appeal_decisions primary key (id),
  constraint uq_appeal_decisions__appeal_id unique (appeal_id),
  constraint fk_appeal_decisions__appeal_id foreign key (appeal_id) references standing.appeals (id),
  constraint fk_appeal_decisions__dr_id foreign key (dr_id) references standing.decision_records (id),
  constraint ck_appeal_decisions__status check (status in ('draft','published')),
  constraint ck_appeal_decisions__outcome check (outcome is null or outcome in ('upheld','partly_upheld','overturned')),
  constraint ck_appeal_decisions__grounds check (grounds is null or grounds in ('merits','process')),
  constraint ck_appeal_decisions__reasoning_text check (reasoning_text is null or char_length(reasoning_text) <= 20000),
  constraint ck_appeal_decisions__hashes check ((reasoning_sha256 is null or reasoning_sha256 ~ '^[0-9a-f]{64}$')
    and (next_steps_sha256 is null or next_steps_sha256 ~ '^[0-9a-f]{64}$')),
  constraint ck_appeal_decisions__published check (status <> 'published' or (outcome is not null and grounds is not null
    and reasoning_sha256 is not null and decided_by_user_id is not null and published_at is not null and dr_id is not null
    and reasoning_text is null)),
  constraint ck_appeal_decisions__next_steps check (status <> 'published' or outcome = 'overturned' or next_steps_sha256 is not null)
);
comment on table standing.appeal_decisions is 'class:versioned_document (mutable while draft, frozen once published, trigger appeal_decisions__freeze); scope:practitioner reads own published, staff scoped; retention:standing_case';
create trigger appeal_decisions__set_audit_columns before insert or update on standing.appeal_decisions
  for each row execute function platform.set_audit_columns();

create table standing.appeal_decision_findings (
  id uuid not null default app.uuid_v7(),
  appeal_decision_id uuid not null,
  account_review_reason_id uuid,
  position int not null,
  finding text not null,
  reasoning_text text,
  reasoning_sha256 char(64),
  redaction_justified boolean,
  constraint pk_appeal_decision_findings primary key (id),
  constraint fk_appeal_decision_findings__appeal_decision_id foreign key (appeal_decision_id) references standing.appeal_decisions (id),
  constraint fk_appeal_decision_findings__account_review_reason_id foreign key (account_review_reason_id) references standing.account_review_reasons (id),
  constraint uq_appeal_decision_findings__appeal_decision_id__position unique (appeal_decision_id, position),
  constraint ck_appeal_decision_findings__position check (position between 1 and 10),
  constraint ck_appeal_decision_findings__finding check (finding in ('upheld','not_upheld')),
  constraint ck_appeal_decision_findings__reasoning_text check (reasoning_text is null or char_length(reasoning_text) <= 20000),
  constraint ck_appeal_decision_findings__reasoning_sha256 check (reasoning_sha256 is null or reasoning_sha256 ~ '^[0-9a-f]{64}$')
);
comment on table standing.appeal_decision_findings is 'class:versioned_document (freezes with its decision, trigger appeal_decision_findings__freeze); retention:standing_case';

-- Publishing freezes the decision (A-25: irreversible). On the transition to published: the decider is the assigned
-- reviewer, a staff human not in the exclusions of the appeal or its account review (X6, STD-4); the DR is
-- REVIEW/decide_appeal by that person and its reasoning hash equals the published hash (STD-8).
create function standing.appeal_decisions_freeze()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  a standing.appeals;
  d standing.decision_records;
begin
  if tg_op = 'DELETE' then
    if old.status = 'published' then
      raise exception 'STANDING.DECISION_PUBLISHED: a published decision is never deleted' using errcode = 'restrict_violation';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.status = 'published' then
    raise exception 'STANDING.DECISION_PUBLISHED: a published decision never changes; correct it with a new DR or a further review'
      using errcode = 'restrict_violation';
  end if;
  if new.status = 'published' then
    select * into a from standing.appeals x where x.id = new.appeal_id;
    if a.assigned_reviewer_user_id is null or a.assigned_reviewer_user_id is distinct from new.decided_by_user_id then
      raise exception 'STANDING.NOT_ASSIGNED_REVIEWER: only the assigned reviewer publishes the decision' using errcode = 'P0001';
    end if;
    if app.user_excluded_from_case('appeal', a.id, new.decided_by_user_id)
       or app.user_excluded_from_case('account_review', a.account_review_id, new.decided_by_user_id) then
      raise exception 'STANDING.ACTOR_EXCLUDED_BY_CONFLICT: the decider is in the case''s conflict exclusions' using errcode = 'P0001';
    end if;
    select * into d from standing.decision_records r where r.id = new.dr_id;
    if d.id is null or d.action <> 'REVIEW/decide_appeal' or d.actor_kind <> 'staff'
       or d.actor_user_id is distinct from new.decided_by_user_id then
      raise exception 'STANDING.AUTOMATED_ACTOR_NOT_ALLOWED: an appeal is decided by its human reviewer through REVIEW/decide_appeal'
        using errcode = 'P0001';
    end if;
    if d.reasoning_sha256 is distinct from new.reasoning_sha256 then
      raise exception 'STANDING.REASONING_NOT_VERBATIM: the published reasoning hash differs from the DR''s' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger appeal_decisions__freeze before insert or update or delete on standing.appeal_decisions
  for each row execute function standing.appeal_decisions_freeze();
create trigger appeal_decisions__no_truncate before truncate on standing.appeal_decisions
  for each statement execute function platform.forbid_mutation();

create function standing.appeal_decision_findings_freeze()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  select d.status into v_status from standing.appeal_decisions d
   where d.id = case when tg_op = 'DELETE' then old.appeal_decision_id else new.appeal_decision_id end;
  if v_status = 'published' then
    raise exception 'STANDING.DECISION_PUBLISHED: findings freeze with their decision' using errcode = 'restrict_violation';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger appeal_decision_findings__freeze before insert or update or delete on standing.appeal_decision_findings
  for each row execute function standing.appeal_decision_findings_freeze();
create trigger appeal_decision_findings__no_truncate before truncate on standing.appeal_decision_findings
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- standing.remedies (mutable status only)
-- ---------------------------------------------------------------------------------------
create table standing.remedies (
  id uuid not null default app.uuid_v7(),
  appeal_decision_id uuid not null,
  direction text not null,
  effect_type text not null,
  target_module text not null,
  target_ref_type text,
  target_ref_id uuid,
  amount_minor bigint,
  currency char(3),
  params jsonb not null default '{}',
  due_on date,
  status text not null default 'ordered',
  fulfilled_at timestamptz,
  fulfilment_event_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_remedies primary key (id),
  constraint fk_remedies__appeal_decision_id foreign key (appeal_decision_id) references standing.appeal_decisions (id),
  constraint ck_remedies__direction check (direction in ('remedy','confirmed_effect')),
  constraint ck_remedies__effect_type check (effect_type in ('release_pay','compensate_late_release','lift_restriction',
    'narrow_restriction','finalise_restriction','restore_access','restore_level','level_change','restore_record_entry',
    'remove_review_from_record','reinstate_application','reconsider_application','restore_engagement_access','none')),
  constraint ck_remedies__confirmed_effect check (direction = 'remedy' or effect_type in ('level_change','finalise_restriction','none')),
  constraint ck_remedies__target_module check (target_module in ('standing','pay','record','quality','vetting','staffing','iam')),
  constraint ck_remedies__target check ((target_ref_type is null) = (target_ref_id is null)
    and (target_ref_type is null or target_ref_type ~ '^[a-z_]{1,40}$')),
  constraint ck_remedies__pay_target check (effect_type <> 'release_pay' or (target_module = 'pay' and target_ref_type = 'hold')),
  constraint ck_remedies__amount check ((amount_minor is null or amount_minor >= 0)
    and (currency is null or currency ~ '^[A-Z]{3}$') and ((amount_minor is null) = (currency is null))),
  constraint ck_remedies__params check (jsonb_typeof(params) = 'object'),
  constraint ck_remedies__status check (status in ('ordered','fulfilled','failed','not_applicable')),
  constraint ck_remedies__fulfilled check ((status = 'fulfilled') = (fulfilled_at is not null))
);
create index ix_remedies__status__due_on on standing.remedies (status, due_on);
create index ix_remedies__target_ref_type__target_ref_id on standing.remedies (target_ref_type, target_ref_id);
create index ix_remedies__appeal_decision_id on standing.remedies (appeal_decision_id);
comment on table standing.remedies is 'class:mutable (status only, trigger remedies__status_only); retention:standing_case';
create trigger remedies__set_audit_columns before insert or update on standing.remedies
  for each row execute function platform.set_audit_columns();

create function standing.remedies_status_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'STANDING.REMEDY_IMMUTABLE: remedies are never deleted' using errcode = 'restrict_violation';
  end if;
  if (new.id, new.appeal_decision_id, new.direction, new.effect_type, new.target_module, new.target_ref_type, new.target_ref_id,
      new.amount_minor, new.currency, new.params, new.due_on)
     is distinct from
     (old.id, old.appeal_decision_id, old.direction, old.effect_type, old.target_module, old.target_ref_type, old.target_ref_id,
      old.amount_minor, old.currency, old.params, old.due_on) then
    raise exception 'STANDING.REMEDY_IMMUTABLE: only the status of a remedy moves' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('ordered','fulfilled'), ('ordered','failed'),
       ('failed','ordered'), ('ordered','not_applicable')) then
    raise exception 'STANDING.REMEDY_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger remedies__status_only before update or delete on standing.remedies
  for each row execute function standing.remedies_status_only();
create trigger remedies__no_truncate before truncate on standing.remedies
  for each statement execute function platform.forbid_mutation();

-- STD-11 (X4): an `overturned` decision on an account review orders `release_pay` for every hold linked to it.
-- Checked at commit, so the remedies inserted after the publish in the same transaction count.
create function standing.appeal_decisions_remedy_set()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_missing int;
begin
  if new.status <> 'published' or new.outcome <> 'overturned' then
    return null;
  end if;
  select count(*)::int into v_missing
    from standing.appeals a
    join standing.account_reviews r on r.id = a.account_review_id
    cross join lateral unnest(r.linked_hold_ids) as h(hold_id)
   where a.id = new.appeal_id
     and not exists (select 1 from standing.remedies m
                      where m.appeal_decision_id = new.id and m.effect_type = 'release_pay' and m.target_ref_id = h.hold_id);
  if v_missing > 0 then
    raise exception 'STANDING.REMEDY_SET_INCONSISTENT: % linked hold(s) without a release_pay remedy', v_missing using errcode = 'P0001';
  end if;
  return null;
end;
$$;
create constraint trigger appeal_decisions__remedy_set
  after insert or update on standing.appeal_decisions
  deferrable initially deferred
  for each row execute function standing.appeal_decisions_remedy_set();

-- ---------------------------------------------------------------------------------------
-- standing.outcome_feedback, standing_events (append-only) and standing_statuses (projection)
-- ---------------------------------------------------------------------------------------
create table standing.outcome_feedback (
  id uuid not null default app.uuid_v7(),
  appeal_decision_id uuid not null,
  practitioner_id uuid not null,
  clarity_score int not null,
  comment_sha256 char(64),
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_outcome_feedback primary key (id),
  constraint uq_outcome_feedback__appeal_decision_id unique (appeal_decision_id),
  constraint fk_outcome_feedback__appeal_decision_id foreign key (appeal_decision_id) references standing.appeal_decisions (id),
  constraint ck_outcome_feedback__clarity_score check (clarity_score between 1 and 5),
  constraint ck_outcome_feedback__comment_sha256 check (comment_sha256 is null or comment_sha256 ~ '^[0-9a-f]{64}$')
);
comment on table standing.outcome_feedback is 'class:append_only; scope:practitioner writes own, staff reads; retention:standing_case';
create trigger outcome_feedback__append_only before update or delete on standing.outcome_feedback
  for each row execute function platform.forbid_mutation();
create trigger outcome_feedback__no_truncate before truncate on standing.outcome_feedback
  for each statement execute function platform.forbid_mutation();

-- A practitioner gives feedback only on their own published decision.
create function standing.outcome_feedback_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from standing.appeal_decisions d join standing.appeals a on a.id = d.appeal_id
                  where d.id = new.appeal_decision_id and d.status = 'published' and a.practitioner_id = new.practitioner_id) then
    raise exception 'STANDING.FEEDBACK_NOT_ALLOWED: feedback is given on one''s own published decision' using errcode = 'P0001';
  end if;
  new.recorded_by := coalesce(new.recorded_by, app.uid());
  return new;
end;
$$;
create trigger outcome_feedback__guard before insert on standing.outcome_feedback
  for each row execute function standing.outcome_feedback_guard();

create table standing.standing_events (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  event_type text not null,
  occurred_at timestamptz not null,
  engagement_id uuid,
  subject_type text not null,
  subject_id uuid not null,
  dr_id uuid,
  outcome_code text,
  facts jsonb not null default '{}',
  link_route text not null,
  source_event_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_standing_events primary key (id),
  constraint uq_standing_events__source_event_id unique (source_event_id),
  constraint ck_standing_events__event_type check (event_type in ('ending_notice_issued','ending_notice_amended','engagement_ended',
    'account_review_opened','information_requested','restriction_imposed','restriction_lifted','restriction_narrowed',
    'appeal_submitted','appeal_decided','account_review_decided','account_review_withdrawn','challenge_decided',
    'pay_dispute_decided','pay_held','pay_released','level_changed','promotion_decided','application_decided','sla_missed')),
  constraint ck_standing_events__subject_type check (subject_type ~ '^[a-z_]{1,40}$'),
  constraint ck_standing_events__outcome_code check (outcome_code is null or char_length(outcome_code) <= 40),
  constraint ck_standing_events__facts check (jsonb_typeof(facts) = 'object'),
  constraint ck_standing_events__link_route check (link_route ~ '^/[A-Za-z0-9/_:-]{1,200}$')
);
create index ix_standing_events__practitioner_id__occurred_at on standing.standing_events (practitioner_id, occurred_at desc);
comment on table standing.standing_events is 'class:append_only; scope:practitioner-private, staff scoped; retention:standing_ledger';
create trigger standing_events__append_only before update or delete on standing.standing_events
  for each row execute function platform.forbid_mutation();
create trigger standing_events__no_truncate before truncate on standing.standing_events
  for each statement execute function platform.forbid_mutation();

create table standing.standing_statuses (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  status text not null,
  access_mode text not null,
  active_scopes text[] not null default '{}',
  open_account_review_count int not null default 0,
  open_appeal_count int not null default 0,
  active_notice_count int not null default 0,
  next_notice_end_on date,
  most_urgent_type text,
  most_urgent_id uuid,
  computed_at timestamptz not null,
  source_event_id uuid,
  projection_version int not null default 1,
  constraint pk_standing_statuses primary key (id),
  constraint uq_standing_statuses__practitioner_id unique (practitioner_id),
  constraint ck_standing_statuses__status check (status in ('good_standing','notice','review','restricted')),
  -- D-04, STD-9: never `none`; Pay, Standing, Help and Data stay reachable.
  constraint ck_standing_statuses__access_mode check (access_mode in ('full','limited_shell')),
  constraint ck_standing_statuses__restricted check (access_mode = 'full' or status = 'restricted'),
  constraint ck_standing_statuses__counts check (open_account_review_count >= 0 and open_appeal_count >= 0 and active_notice_count >= 0),
  constraint ck_standing_statuses__most_urgent check ((most_urgent_type is null) = (most_urgent_id is null)
    and (most_urgent_type is null or most_urgent_type in ('account_review','appeal','ending_notice'))),
  constraint ck_standing_statuses__projection_version check (projection_version >= 1)
);
create index ix_standing_statuses__status on standing.standing_statuses (status);
comment on table standing.standing_statuses is 'class:projection (RecomputeStandingStatus; rebuilt nightly by standing.rebuild_standing_statuses); scope:practitioner-private, staff scoped';

-- ---------------------------------------------------------------------------------------
-- PII classification (00 §14)
-- ---------------------------------------------------------------------------------------
select platform.tag_columns('standing.conflict_exclusions', 'internal', '{"excluded_user_id":"pii:indirect"}');
select platform.tag_columns('standing.account_reviews', 'internal', '{"practitioner_id":"pii:indirect"}');
select platform.tag_columns('standing.account_review_reasons', 'internal');
select platform.tag_columns('standing.restrictions', 'internal', '{"practitioner_id":"pii:indirect"}');
select platform.tag_columns('standing.appeals', 'internal', '{"practitioner_id":"pii:indirect","assigned_reviewer_user_id":"pii:indirect"}');
select platform.tag_columns('standing.appeal_reason_responses', 'internal');
select platform.tag_columns('standing.appeal_attachments', 'internal');
select platform.tag_columns('standing.appeal_messages', 'internal', '{"author_user_id":"pii:indirect"}');
select platform.tag_columns('standing.appeal_drafts', 'internal', '{"practitioner_id":"pii:indirect","content":"pii:direct"}');
select platform.tag_columns('standing.appeal_decisions', 'internal', '{"reasoning_text":"pii:direct","decided_by_user_id":"pii:indirect"}');
select platform.tag_columns('standing.appeal_decision_findings', 'internal', '{"reasoning_text":"pii:direct"}');
select platform.tag_columns('standing.remedies', 'internal');
select platform.tag_columns('standing.outcome_feedback', 'internal', '{"practitioner_id":"pii:indirect"}');
select platform.tag_columns('standing.standing_events', 'internal', '{"practitioner_id":"pii:indirect"}');
select platform.tag_columns('standing.standing_statuses', 'internal', '{"practitioner_id":"pii:indirect"}');

-- ---------------------------------------------------------------------------------------
-- Row-level security (18 §6.2)
-- ---------------------------------------------------------------------------------------
do $rls$
declare t text;
begin
  foreach t in array array['restriction_scopes','conflict_exclusions','account_reviews','account_review_reasons','restrictions',
    'appeals','appeal_reason_responses','appeal_attachments','appeal_messages','appeal_drafts','appeal_decisions',
    'appeal_decision_findings','remedies','outcome_feedback','standing_events','standing_statuses'] loop
    execute format('alter table standing.%I enable row level security', t);
    execute format('alter table standing.%I force row level security', t);
    execute format('create policy %I on standing.%I for select to app_system using (true)', t || '__select__system', t);
    execute format('create policy %I on standing.%I for select to writer_standing using (true)', t || '__select__writer', t);
    execute format('create policy %I on standing.%I for select to standing_owner using (true)', t || '__select__kernel', t);
  end loop;
end
$rls$;

create policy restriction_scopes__select__public on standing.restriction_scopes
  for select to anon, authenticated using (true);

create policy conflict_exclusions__select__staff on standing.conflict_exclusions
  for select to authenticated
  using ((select app.staff_can('appeals:read')) or excluded_user_id = (select app.uid()));
create policy conflict_exclusions__insert__writer on standing.conflict_exclusions
  for insert to writer_standing with check (true);
create policy conflict_exclusions__insert__kernel on standing.conflict_exclusions
  for insert to standing_owner with check (true);
create policy conflict_exclusions__select__helper on standing.conflict_exclusions
  for select to platform_owner using (true);

create policy account_reviews__select__owner on standing.account_reviews
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy account_reviews__select__staff on standing.account_reviews
  for select to authenticated
  using ((select app.staff_can('account_reviews:read')) and not (select app.is_excluded_from_case('account_review', id)));
create policy account_reviews__select__advocate on standing.account_reviews
  for select to authenticated
  using ((select app.staff_can('account_reviews:read')) and (select app.is_advocate_for(practitioner_id)));
create policy account_reviews__insert__writer on standing.account_reviews
  for insert to writer_standing with check (true);
create policy account_reviews__update__writer on standing.account_reviews
  for update to writer_standing using (true) with check (true);
create policy account_reviews__insert__kernel on standing.account_reviews
  for insert to standing_owner with check (true);
create policy account_reviews__update__kernel on standing.account_reviews
  for update to standing_owner using (true) with check (true);
create policy account_reviews__select__helper on standing.account_reviews
  for select to platform_owner using (true);

create policy account_review_reasons__select__owner on standing.account_review_reasons
  for select to authenticated
  using (exists (select 1 from standing.account_reviews r where r.id = account_review_id
                  and r.practitioner_id = (select app.practitioner_id())));
create policy account_review_reasons__select__staff on standing.account_review_reasons
  for select to authenticated
  using ((select app.staff_can('account_reviews:read'))
         and not (select app.is_excluded_from_case('account_review', account_review_id)));
create policy account_review_reasons__insert__kernel on standing.account_review_reasons
  for insert to standing_owner with check (true);
create policy account_review_reasons__select__helper on standing.account_review_reasons
  for select to platform_owner using (true);

create policy restrictions__select__owner on standing.restrictions
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
-- A-21 "Nothing restricted is invisible here": existence of restrictions is not conflict-masked.
create policy restrictions__select__staff on standing.restrictions
  for select to authenticated using ((select app.staff_can('account_reviews:read')));
create policy restrictions__insert__kernel on standing.restrictions
  for insert to standing_owner with check (true);
create policy restrictions__update__kernel on standing.restrictions
  for update to standing_owner using (true) with check (true);
create policy restrictions__update__writer on standing.restrictions
  for update to writer_standing using (true) with check (true);

create policy appeals__select__owner on standing.appeals
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy appeals__select__staff on standing.appeals
  for select to authenticated
  using ((select app.staff_can('appeals:read')) and not (select app.is_excluded_from_case('appeal', id))
         and not (select app.is_excluded_from_case('account_review', account_review_id)));
create policy appeals__insert__writer on standing.appeals
  for insert to writer_standing with check (true);
create policy appeals__update__writer on standing.appeals
  for update to writer_standing using (true) with check (true);
create policy appeals__select__helper on standing.appeals
  for select to platform_owner using (true);

create policy appeal_reason_responses__select__owner on standing.appeal_reason_responses
  for select to authenticated using ((select app.appeal_owner(appeal_id)) = (select app.practitioner_id()));
create policy appeal_reason_responses__select__staff on standing.appeal_reason_responses
  for select to authenticated
  using ((select app.staff_can('appeals:read')) and not (select app.is_excluded_from_case('appeal', appeal_id)));
create policy appeal_reason_responses__insert__writer on standing.appeal_reason_responses
  for insert to writer_standing with check (true);
create policy appeal_reason_responses__select__helper on standing.appeal_reason_responses
  for select to platform_owner using (true);

create policy appeal_attachments__select__owner on standing.appeal_attachments
  for select to authenticated using ((select app.appeal_owner(appeal_id)) = (select app.practitioner_id()));
create policy appeal_attachments__select__staff on standing.appeal_attachments
  for select to authenticated
  using ((select app.staff_can('appeals:read')) and not (select app.is_excluded_from_case('appeal', appeal_id)));
create policy appeal_attachments__insert__writer on standing.appeal_attachments
  for insert to writer_standing with check (true);
create policy appeal_attachments__select__helper on standing.appeal_attachments
  for select to platform_owner using (true);

create policy appeal_messages__select__owner on standing.appeal_messages
  for select to authenticated
  using (visibility = 'practitioner_visible'
         and (select app.standing_thread_owner(thread_type, coalesce(appeal_id, account_review_id))) = (select app.practitioner_id()));
create policy appeal_messages__select__staff on standing.appeal_messages
  for select to authenticated
  using (((select app.staff_can('appeals:read')) or (select app.staff_can('account_reviews:read')))
         and not (select app.is_excluded_from_case(thread_type, coalesce(appeal_id, account_review_id))));
create policy appeal_messages__insert__writer on standing.appeal_messages
  for insert to writer_standing with check (true);
create policy appeal_messages__select__helper on standing.appeal_messages
  for select to platform_owner using (true);

create policy appeal_drafts__all__owner on standing.appeal_drafts
  for all to authenticated
  using (practitioner_id = (select app.practitioner_id()))
  with check (practitioner_id = (select app.practitioner_id()));
create policy appeal_drafts__insert__writer on standing.appeal_drafts
  for insert to writer_standing with check (true);
create policy appeal_drafts__update__writer on standing.appeal_drafts
  for update to writer_standing using (true) with check (true);
create policy appeal_drafts__delete__writer on standing.appeal_drafts
  for delete to writer_standing using (true);
create policy appeal_drafts__select__retention on standing.appeal_drafts
  for select to app_retention using (true);
create policy appeal_drafts__delete__retention on standing.appeal_drafts
  for delete to app_retention using (expires_at < now());

create policy appeal_decisions__select__owner on standing.appeal_decisions
  for select to authenticated
  using (status = 'published' and (select app.appeal_owner(appeal_id)) = (select app.practitioner_id()));
create policy appeal_decisions__select__staff on standing.appeal_decisions
  for select to authenticated
  using ((select app.staff_can('appeals:read')) and not (select app.is_excluded_from_case('appeal', appeal_id)));
create policy appeal_decisions__insert__writer on standing.appeal_decisions
  for insert to writer_standing with check (true);
create policy appeal_decisions__update__writer on standing.appeal_decisions
  for update to writer_standing using (true) with check (true);
create policy appeal_decisions__delete__writer on standing.appeal_decisions
  for delete to writer_standing using (status = 'draft');
create policy appeal_decisions__select__helper on standing.appeal_decisions
  for select to platform_owner using (true);

create policy appeal_decision_findings__select__owner on standing.appeal_decision_findings
  for select to authenticated
  using (exists (select 1 from standing.appeal_decisions d where d.id = appeal_decision_id and d.status = 'published'
                  and (select app.appeal_owner(d.appeal_id)) = (select app.practitioner_id())));
create policy appeal_decision_findings__select__staff on standing.appeal_decision_findings
  for select to authenticated
  using ((select app.staff_can('appeals:read'))
         and exists (select 1 from standing.appeal_decisions d where d.id = appeal_decision_id
                      and not (select app.is_excluded_from_case('appeal', d.appeal_id))));
create policy appeal_decision_findings__insert__writer on standing.appeal_decision_findings
  for insert to writer_standing with check (true);
create policy appeal_decision_findings__update__writer on standing.appeal_decision_findings
  for update to writer_standing using (true) with check (true);
create policy appeal_decision_findings__delete__writer on standing.appeal_decision_findings
  for delete to writer_standing using (true);
create policy appeal_decision_findings__select__helper on standing.appeal_decision_findings
  for select to platform_owner using (true);

create policy remedies__select__owner on standing.remedies
  for select to authenticated
  using (exists (select 1 from standing.appeal_decisions d where d.id = appeal_decision_id and d.status = 'published'
                  and (select app.appeal_owner(d.appeal_id)) = (select app.practitioner_id())));
create policy remedies__select__staff on standing.remedies
  for select to authenticated using ((select app.staff_can('appeals:read')));
create policy remedies__insert__writer on standing.remedies
  for insert to writer_standing with check (true);
create policy remedies__update__writer on standing.remedies
  for update to writer_standing using (true) with check (true);

create policy outcome_feedback__select__staff on standing.outcome_feedback
  for select to authenticated using ((select app.staff_can('appeals:read')));
create policy outcome_feedback__select__owner on standing.outcome_feedback
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy outcome_feedback__insert__owner on standing.outcome_feedback
  for insert to authenticated with check (practitioner_id = (select app.practitioner_id()));
create policy outcome_feedback__insert__writer on standing.outcome_feedback
  for insert to writer_standing with check (true);

create policy standing_events__select__owner on standing.standing_events
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy standing_events__select__staff on standing.standing_events
  for select to authenticated using ((select app.staff_can('account_reviews:read')));
create policy standing_events__insert__writer on standing.standing_events
  for insert to writer_standing with check (true);
create policy standing_events__insert__kernel on standing.standing_events
  for insert to standing_owner with check (true);

create policy standing_statuses__select__owner on standing.standing_statuses
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy standing_statuses__select__staff on standing.standing_statuses
  for select to authenticated using ((select app.staff_can('account_reviews:read')));
create policy standing_statuses__all__writer on standing.standing_statuses
  for all to writer_standing using (true) with check (true);
create policy standing_statuses__insert__kernel on standing.standing_statuses
  for insert to standing_owner with check (true);
create policy standing_statuses__update__kernel on standing.standing_statuses
  for update to standing_owner using (true) with check (true);

-- Helpers read only what they resolve.
grant select on standing.conflict_exclusions, standing.account_reviews, standing.account_review_reasons, standing.appeals,
  standing.appeal_reason_responses, standing.appeal_attachments, standing.appeal_messages, standing.appeal_decisions,
  standing.appeal_decision_findings to platform_owner;

-- ---------------------------------------------------------------------------------------
-- Changes to the M2 ledger that 18 §4.1 and §6.2 require
-- ---------------------------------------------------------------------------------------

-- 18 §6.2: excluded staff never read a case's Decision Records.
alter policy decision_records__select__staff on standing.decision_records
  using ((select app.actor_kind()) = 'staff' and (select app.staff_can('decision_records:read', lab_org_id))
         and not (select app.is_excluded_from_case(case_type, case_id)));

-- Cited objects other than Decision Records (18 §6.2).
create or replace function app.cited_object_owner(p_cited_by_type text, p_cited_by_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case p_cited_by_type
           when 'decision_record' then (select r.subject_practitioner_id from standing.decision_records r where r.id = p_cited_by_id)
           when 'account_review_reason' then (select ar.practitioner_id from standing.account_review_reasons x
                                                join standing.account_reviews ar on ar.id = x.account_review_id where x.id = p_cited_by_id)
           when 'appeal_attachment' then (select a.practitioner_id from standing.appeal_attachments x
                                            join standing.appeals a on a.id = x.appeal_id where x.id = p_cited_by_id)
           when 'appeal_message' then (select coalesce(a.practitioner_id, ar.practitioner_id) from standing.appeal_messages x
                                         left join standing.appeals a on a.id = x.appeal_id
                                         left join standing.account_reviews ar on ar.id = x.account_review_id
                                        where x.id = p_cited_by_id and x.visibility = 'practitioner_visible')
           when 'appeal_decision_finding' then (select a.practitioner_id from standing.appeal_decision_findings f
                                                  join standing.appeal_decisions d on d.id = f.appeal_decision_id and d.status = 'published'
                                                  join standing.appeals a on a.id = d.appeal_id where f.id = p_cited_by_id)
         end
$$;

-- standing.RecordDecision with the conflict-exclusion guard (18 §4.1 step 2, STANDING.ACTOR_EXCLUDED_BY_CONFLICT).
-- The body is the M2 function plus the exclusion check; p_via_kernel = true lets the kernel case commands record
-- their own `standing` actions inside another module's writer transaction (owner-only: no role holds EXECUTE).
-- Build decision (reported): who may not record a DR on a case. On an appeal every exclusion rule applies (the
-- reviewer of a decision is never one of its makers, Ops §0.5). On an account review or a 25 case, the rules that
-- exist to keep makers off the later *appeal* (made_or_approved_original_dr, made_or_approved_related_dr,
-- investigated_ts_case) do not stop the case team acting on its own case; the subject, declared conflicts,
-- reporting lines, referee relations, advocates and the requesting delivery lead still do.
create function standing.decider_excluded(p_case_type text, p_case_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_case_type is not null and p_case_id is not null and p_user_id is not null
     and exists (select 1 from standing.conflict_exclusions x
                  where x.case_type = p_case_type and x.case_id = p_case_id and x.excluded_user_id = p_user_id
                    and (p_case_type = 'appeal'
                         or x.rule not in ('made_or_approved_original_dr','made_or_approved_related_dr','investigated_ts_case')))
$$;
revoke all on function standing.decider_excluded(text, uuid, uuid) from public;

create function standing._record_decision(p_input jsonb, p_via_kernel boolean)
returns table (decision_record_id uuid, decision_record_ref text, is_existing boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exec uuid;
  v_existing standing.decision_records;
  v_action standing.decision_action_types;
  v_producer text := p_input ->> 'producerModule';
  v_calling_role text := app.calling_role();
  v_claims jsonb;
  v_actor jsonb := coalesce(p_input -> 'actor', '{}'::jsonb);
  v_actor_kind text := v_actor ->> 'kind';
  v_actor_user uuid := nullif(v_actor ->> 'userId', '')::uuid;
  v_rc standing.reason_codes;
  v_rc_version_no int;
  v_rc_family text;
  v_rc_code text;
  v_reasoning text := p_input ->> 'reasoning';
  v_locale text := coalesce(p_input ->> 'locale', 'en');
  v_evidence jsonb := coalesce(p_input -> 'evidence', '[]'::jsonb);
  v_ev jsonb;
  v_ev_count int;
  v_sources text[];
  v_second uuid := nullif(p_input ->> 'secondApproverUserId', '')::uuid;
  v_route_type text := p_input #>> '{reviewRoute,type}';
  v_route_sla text := p_input #>> '{reviewRoute,slaCode}';
  v_snapshot jsonb := p_input -> 'snapshot';
  v_snapshot_hash char(64);
  v_commitments text[];
  v_required text[];
  v_reverses uuid := nullif(p_input ->> 'reversesDrId', '')::uuid;
  v_target standing.decision_records;
  v_authorised uuid := nullif(p_input ->> 'authorisedByDrId', '')::uuid;
  v_auth_kind text;
  v_subject_type text := p_input #>> '{subject,type}';
  v_subject_id uuid := nullif(p_input #>> '{subject,id}', '')::uuid;
  v_subject_prc uuid := nullif(p_input ->> 'subjectPractitionerId', '')::uuid;
  v_case_type text := nullif(p_input #>> '{case,type}', '');
  v_case_id uuid := nullif(p_input #>> '{case,id}', '')::uuid;
  v_facts jsonb := coalesce(p_input -> 'facts', '{}'::jsonb);
  v_dr_id uuid := app.uuid_v7();
  v_reasoning_hash char(64);
  v_digest char(64);
  v_note_hash char(64);
  v_pos int := 0;
  v_ref text;
begin
  v_exec := nullif(p_input ->> 'commandExecutionId', '')::uuid;
  if v_exec is null then
    perform standing.fail('STANDING.COMMAND_EXECUTION_ID_REQUIRED');
  end if;
  select * into v_existing from standing.decision_records r where r.command_execution_id = v_exec;
  if found then
    return query select v_existing.id, v_existing.ref, true;
    return;
  end if;

  select * into v_action from standing.decision_action_types t where t.action = p_input ->> 'action';
  if not found or v_producer is null or v_action.owning_module <> v_producer then
    perform standing.fail('STANDING.UNKNOWN_ACTION', p_input ->> 'action');
  end if;
  if not p_via_kernel and v_calling_role like 'writer\_%' and v_calling_role <> 'writer_' || v_producer then
    perform standing.fail('STANDING.UNKNOWN_ACTION', 'producer module does not match the calling writer role');
  end if;
  if v_actor_kind is null or not (v_actor_kind = any (v_action.allowed_actor_kinds)) then
    perform standing.fail('STANDING.ACTOR_KIND_NOT_ALLOWED', coalesce(v_actor_kind, 'null'));
  end if;
  v_claims := app.claims();
  if v_claims ? 'actor_kind' and v_claims ->> 'actor_kind' in ('practitioner', 'lab_member', 'staff') then
    if v_actor_kind <> v_claims ->> 'actor_kind' or v_actor_user is distinct from app.uid() then
      perform standing.fail('STANDING.ACTOR_MISMATCH');
    end if;
  end if;

  if p_input ? 'reasonCodeId' then
    select c.* into v_rc from standing.reason_codes c where c.id = (p_input ->> 'reasonCodeId')::uuid;
  else
    v_rc_family := pg_catalog.split_part(p_input ->> 'reasonCode', '/', 1);
    v_rc_code := pg_catalog.split_part(p_input ->> 'reasonCode', '/', 2);
    select c.* into v_rc
      from standing.reason_codes c
      join standing.reason_code_versions v on v.id = c.reason_code_version_id
     where v.status = 'published' and c.family = v_rc_family and c.code = v_rc_code;
  end if;
  select v.version_no into v_rc_version_no
    from standing.reason_code_versions v
   where v.id = v_rc.reason_code_version_id
     and v.status = 'published'
     and v.effective_from <= pg_catalog.now();
  if v_rc.id is null or v_rc_version_no is null or not v_rc.is_active then
    perform standing.fail('STANDING.REASON_CODE_NOT_CURRENT', p_input ->> 'reasonCode');
  end if;
  if not (v_rc.family = any (v_action.allowed_families)) then
    perform standing.fail('STANDING.REASON_CODE_FAMILY_MISMATCH', v_rc.family || ' not allowed for ' || v_action.action);
  end if;

  if v_reasoning is null or pg_catalog.char_length(pg_catalog.btrim(v_reasoning)) < v_action.min_reasoning_chars then
    perform standing.fail('STANDING.REASONING_TOO_SHORT', 'minimum ' || v_action.min_reasoning_chars || ' characters');
  end if;

  if pg_catalog.jsonb_typeof(v_evidence) <> 'array' then
    perform standing.fail('STANDING.EVIDENCE_INVALID');
  end if;
  v_ev_count := pg_catalog.jsonb_array_length(v_evidence);
  if (select count(distinct x ->> 'evidenceItemId') from pg_catalog.jsonb_array_elements(v_evidence) x) <> v_ev_count then
    perform standing.fail('STANDING.EVIDENCE_INVALID', 'an evidence item is cited twice');
  end if;
  for v_ev in select * from pg_catalog.jsonb_array_elements(v_evidence) loop
    if not exists (select 1 from standing.evidence_items e where e.id = nullif(v_ev ->> 'evidenceItemId', '')::uuid) then
      perform standing.fail('STANDING.EVIDENCE_NOT_FOUND', v_ev ->> 'evidenceItemId');
    end if;
    if coalesce((v_ev ->> 'visible')::boolean, true) = false and nullif(v_ev ->> 'redactionReasonCode', '') is null then
      perform standing.fail('STANDING.REDACTION_REASON_REQUIRED', v_ev ->> 'evidenceItemId');
    end if;
  end loop;
  select coalesce(array_agg(distinct e.source), '{}') into v_sources
    from pg_catalog.jsonb_array_elements(v_evidence) x
    join standing.evidence_items e on e.id = (x ->> 'evidenceItemId')::uuid;

  if v_rc.standalone_banned and v_ev_count = 0 then
    perform standing.fail('STANDING.STANDALONE_REASON_BANNED', v_rc.family || '/' || v_rc.code);
  end if;
  if (v_action.is_c4 or v_rc.min_evidence_count > 0) and v_ev_count < greatest(v_rc.min_evidence_count, case when v_action.is_c4 then 1 else 0 end) then
    perform standing.fail('STANDING.EVIDENCE_REQUIRED');
  end if;
  if cardinality(v_rc.required_evidence_types) > 0 and not (v_rc.required_evidence_types <@ v_sources) then
    perform standing.fail('STANDING.EVIDENCE_REQUIRED', 'required evidence types: ' || array_to_string(v_rc.required_evidence_types, ','));
  end if;
  if cardinality(v_rc.excluded_sole_evidence_sources) > 0 and v_ev_count > 0
     and v_sources <@ v_rc.excluded_sole_evidence_sources then
    perform standing.fail('STANDING.DETECTOR_ONLY_EVIDENCE', v_rc.family || '/' || v_rc.code);
  end if;
  if v_action.is_c4 and v_route_type is null then
    perform standing.fail('STANDING.REVIEW_ROUTE_REQUIRED');
  end if;
  if v_action.is_c10 and (v_route_type is null or v_route_type not in ('challenge', 'appeal')) then
    perform standing.fail('STANDING.REVIEW_ROUTE_REQUIRED', 'C10 actions need a challenge or appeal route');
  end if;

  if v_action.requires_second_approver and v_second is null then
    perform standing.fail('STANDING.SECOND_APPROVER_REQUIRED');
  end if;
  if v_second is not null and v_second = v_actor_user then
    perform standing.fail('STANDING.SECOND_APPROVER_SAME_AS_ACTOR');
  end if;
  -- Conflict exclusions (18 §4.1 step 2, Ops §0.5): neither the actor nor the second approver may be excluded from
  -- the case, or from the subject when the subject is itself a case.
  if standing.decider_excluded(v_case_type, v_case_id, v_actor_user)
     or standing.decider_excluded(v_case_type, v_case_id, v_second)
     or (v_subject_type in ('account_review', 'appeal', 'ts_case')
         and (standing.decider_excluded(v_subject_type, v_subject_id, v_actor_user)
              or standing.decider_excluded(v_subject_type, v_subject_id, v_second))) then
    perform standing.fail('STANDING.ACTOR_EXCLUDED_BY_CONFLICT');
  end if;

  if v_authorised is not null then
    select r.actor_kind into v_auth_kind from standing.decision_records r where r.id = v_authorised;
    if v_auth_kind is null then
      perform standing.fail('STANDING.AUTHORISING_DR_NOT_FOUND', v_authorised::text);
    end if;
  end if;
  if v_action.is_adverse and (v_actor_kind = 'api_key'
       or (v_actor_kind = 'system' and (v_auth_kind is null or v_auth_kind not in ('practitioner', 'lab_member', 'staff')))) then
    perform standing.fail('STANDING.AUTOMATED_ACTOR_NOT_ALLOWED');
  end if;

  if v_action.requires_field_qualification and nullif(p_input ->> 'actorFieldId', '') is null
     and nullif(v_actor ->> 'fieldId', '') is null then
    perform standing.fail('STANDING.FIELD_QUALIFICATION_REQUIRED');
  end if;

  if v_snapshot is not null and pg_catalog.jsonb_typeof(v_snapshot) = 'null' then
    v_snapshot := null;
  end if;
  if v_action.requires_snapshot and v_snapshot is null then
    perform standing.fail('STANDING.SNAPSHOT_REQUIRED');
  end if;
  if v_snapshot is not null then
    if nullif(v_snapshot ->> 'text', '') is null or nullif(v_snapshot ->> 'templateVersionId', '') is null then
      perform standing.fail('STANDING.SNAPSHOT_REQUIRED', 'snapshot text and template version are required');
    end if;
    if v_snapshot ? 'sha256' and v_snapshot ->> 'sha256' <> standing.sha256_hex(v_snapshot ->> 'text') then
      perform standing.fail('STANDING.SNAPSHOT_HASH_MISMATCH');
    end if;
  end if;

  v_required := array(select distinct c from unnest(v_action.default_commitments || v_rc.default_commitments) c);
  if p_input ? 'commitments' and pg_catalog.jsonb_typeof(p_input -> 'commitments') = 'array' then
    v_commitments := array(select distinct c from pg_catalog.jsonb_array_elements_text(p_input -> 'commitments') c);
    if not standing.commitments_valid(v_commitments) then
      perform standing.fail('STANDING.COMMITMENTS_INVALID');
    end if;
    if not (v_required <@ v_commitments) then
      perform standing.fail('STANDING.COMMITMENTS_REMOVED');
    end if;
  else
    v_commitments := v_required;
  end if;
  v_commitments := array(select c from unnest(v_commitments) c order by substr(c, 2)::int);

  if v_reverses is not null then
    select * into v_target from standing.decision_records r where r.id = v_reverses;
    if not found or v_target.subject_type <> v_subject_type or v_target.subject_id <> v_subject_id
       or nullif(p_input ->> 'reversalKind', '') is null then
      perform standing.fail('STANDING.REVERSAL_TARGET_INVALID');
    end if;
  elsif nullif(p_input ->> 'reversalKind', '') is not null then
    perform standing.fail('STANDING.REVERSAL_TARGET_INVALID', 'reversalKind without reversesDrId');
  end if;

  v_reasoning_hash := standing.put_text('dr_reasoning', v_reasoning, v_locale, v_subject_prc, v_actor_user);
  if v_snapshot is not null then
    v_snapshot_hash := standing.put_text('practitioner_snapshot', v_snapshot ->> 'text', v_locale, v_subject_prc, v_actor_user);
  end if;
  for v_ev in select * from pg_catalog.jsonb_array_elements(v_evidence) loop
    v_pos := v_pos + 1;
    v_note_hash := null;
    if nullif(v_ev ->> 'redactionNote', '') is not null then
      v_note_hash := standing.put_text('redaction_note', v_ev ->> 'redactionNote', v_locale, v_subject_prc, v_actor_user);
    end if;
    insert into standing.evidence_citations (cited_by_type, cited_by_id, evidence_item_id, position,
                                             is_practitioner_visible, redaction_reason_code, redaction_note_sha256, recorded_by)
    values ('decision_record', v_dr_id, (v_ev ->> 'evidenceItemId')::uuid, v_pos,
            coalesce((v_ev ->> 'visible')::boolean, true), nullif(v_ev ->> 'redactionReasonCode', ''), v_note_hash, v_actor_user);
  end loop;
  v_digest := standing.evidence_digest('decision_record', v_dr_id);
  if v_digest is not null then
    if v_facts ? 'evidence_digest' and v_facts ->> 'evidence_digest' <> v_digest then
      perform standing.fail('STANDING.EVIDENCE_DIGEST_MISMATCH');
    end if;
    v_facts := v_facts || pg_catalog.jsonb_build_object('evidence_digest', v_digest);
  end if;

  insert into standing.decision_records (
    id, ref, chain_day, chain_seq, prev_sha256, row_sha256,
    action, producer_module, reason_code_id, reason_code, reason_code_version_no,
    actor_kind, actor_user_id, actor_role, actor_field_id, system_job, api_key_id,
    proposed_by_rule_id, proposed_by_rule_version, authorised_by_dr_id,
    second_approver_user_id, second_approver_role,
    subject_type, subject_id, subject_practitioner_id, lab_org_id, case_type, case_id,
    reasoning_sha256, snapshot_sha256, snapshot_template_version_id, snapshot_channel,
    commitments, review_route_type, review_sla_code, reverses_dr_id, reversal_kind,
    facts, facts_schema_version, command_name, command_execution_id, correlation_id, causation_event_id,
    recorded_by)
  values (
    v_dr_id, 'DR-0000-00-00-000000', '1970-01-01', 1, pg_catalog.repeat('0', 64), pg_catalog.repeat('0', 64),
    v_action.action, v_producer, v_rc.id, v_rc.family || '/' || v_rc.code, v_rc_version_no,
    v_actor_kind, v_actor_user, nullif(v_actor ->> 'role', ''),
    coalesce(nullif(p_input ->> 'actorFieldId', ''), nullif(v_actor ->> 'fieldId', ''))::uuid,
    nullif(v_actor ->> 'systemJob', ''), nullif(v_actor ->> 'apiKeyId', '')::uuid,
    nullif(p_input #>> '{proposedByRule,id}', ''), nullif(p_input #>> '{proposedByRule,version}', ''), v_authorised,
    v_second, nullif(p_input ->> 'secondApproverRole', ''),
    v_subject_type, v_subject_id, v_subject_prc, nullif(p_input ->> 'labOrgId', '')::uuid,
    v_case_type, v_case_id,
    v_reasoning_hash, v_snapshot_hash, nullif(v_snapshot ->> 'templateVersionId', '')::uuid,
    case when v_snapshot is null then null else coalesce(nullif(v_snapshot ->> 'channel', ''), 'page') end,
    v_commitments, v_route_type, v_route_sla, v_reverses, nullif(p_input ->> 'reversalKind', ''),
    v_facts, coalesce((p_input ->> 'factsSchemaVersion')::int, 1), p_input ->> 'commandName', v_exec,
    coalesce(nullif(p_input ->> 'correlationId', '')::uuid, v_exec), nullif(p_input ->> 'causationEventId', '')::uuid,
    v_actor_user)
  returning ref into v_ref;

  perform standing.emit('standing.decision.recorded', 'decision_record', v_dr_id, v_actor,
    coalesce(nullif(p_input ->> 'correlationId', '')::uuid, v_exec),
    pg_catalog.jsonb_build_object(
      'dr_id', app.typed_id('dcr', v_dr_id), 'ref', v_ref, 'action', v_action.action,
      'reason_code', v_rc.family || '/' || v_rc.code, 'producer_module', v_producer,
      'subject', pg_catalog.jsonb_build_object('type', v_subject_type, 'id', v_subject_id),
      'case', pg_catalog.jsonb_build_object('type', v_case_type, 'id', v_case_id),
      'commitments', pg_catalog.to_jsonb(v_commitments), 'review_route_type', v_route_type),
    nullif(p_input ->> 'labOrgId', '')::uuid, v_subject_prc, v_dr_id,
    nullif(p_input ->> 'causationEventId', '')::uuid, nullif(p_input ->> 'producerRelease', ''));

  return query select v_dr_id, v_ref, false;
end;
$$;
comment on function standing._record_decision(jsonb, boolean) is 'Body of standing.RecordDecision (18 §4.1); p_via_kernel = true only from the kernel case commands, which record their own standing actions.';

create or replace function standing.record_decision(p_input jsonb)
returns table (decision_record_id uuid, decision_record_ref text, is_existing boolean)
language sql
security definer
set search_path = ''
as $$
  select * from standing._record_decision(p_input, false)
$$;
comment on function standing.record_decision(jsonb) is 'Kernel command standing.RecordDecision (18 §4.1, §5.1): validates (including conflict exclusions) and appends one hash-chained Decision Record with its texts and evidence citations in the caller''s transaction.';

-- ---------------------------------------------------------------------------------------
-- The practitioner's Decision Record view (18 §5.2 GetDecisionRecord, §6.2): own DRs only, no internal facts, no
-- reasoning hash of hidden evidence, no actor identity (D-40: role only). A security-invoker view over a definer
-- function owned by standing_owner, so the table itself stays closed to practitioners.
-- ---------------------------------------------------------------------------------------
create function standing.practitioner_decision_records()
returns table (id uuid, ref text, action text, reason_code text, reason_code_version_no int, recorded_at timestamptz,
               actor_kind text, actor_role text, subject_type text, subject_id uuid, case_type text, case_id uuid,
               commitments text[], snapshot_sha256 char(64), snapshot_template_version_id uuid, review_route_type text,
               review_sla_code text, reverses_dr_id uuid, reversal_kind text)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.ref, r.action, r.reason_code, r.reason_code_version_no, r.recorded_at, r.actor_kind, r.actor_role,
         r.subject_type, r.subject_id, r.case_type, r.case_id, r.commitments, r.snapshot_sha256,
         r.snapshot_template_version_id, r.review_route_type, r.review_sla_code, r.reverses_dr_id, r.reversal_kind
    from standing.decision_records r
   where r.subject_practitioner_id is not null
     and r.subject_practitioner_id = app.practitioner_id()
$$;

create view standing.practitioner_decision_records_v with (security_invoker = true, security_barrier = true) as
  select * from standing.practitioner_decision_records();
comment on view standing.practitioner_decision_records_v is 'The practitioner''s own Decision Records (18 §6.2): ref, action and reason labels, role, snapshot hash, review route, reversal links.';

-- ---------------------------------------------------------------------------------------
-- Action catalogue additions (35 R-109: information-request reviews)
-- ---------------------------------------------------------------------------------------
insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, default_commitments, allowed_actor_kinds) values
  ('REVIEW/request_information', 'standing', '{CRED,IDV,TS-CASE,RESTRICT,FRAUD,AUTH,REVIEW,ACCOUNT}',
   false, false, false, false, false, true, '{C4}', '{staff,system}')
on conflict (action) do update set
  owning_module = excluded.owning_module, allowed_families = excluded.allowed_families, is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10, is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification, requires_snapshot = excluded.requires_snapshot,
  default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;

-- ---------------------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------------------
revoke all on standing.restriction_scopes, standing.conflict_exclusions, standing.account_reviews,
  standing.account_review_reasons, standing.restrictions, standing.appeals, standing.appeal_reason_responses,
  standing.appeal_attachments, standing.appeal_messages, standing.appeal_drafts, standing.appeal_decisions,
  standing.appeal_decision_findings, standing.remedies, standing.outcome_feedback, standing.standing_events,
  standing.standing_statuses, standing.practitioner_decision_records_v
  from public, anon, authenticated, app_system, app_retention;

grant select on standing.restriction_scopes to anon;
grant select on standing.restriction_scopes, standing.conflict_exclusions, standing.account_reviews,
  standing.account_review_reasons, standing.restrictions, standing.appeals, standing.appeal_reason_responses,
  standing.appeal_attachments, standing.appeal_messages, standing.appeal_drafts, standing.appeal_decisions,
  standing.appeal_decision_findings, standing.remedies, standing.outcome_feedback, standing.standing_events,
  standing.standing_statuses
  to authenticated, app_system, writer_standing;
grant select on standing.practitioner_decision_records_v to authenticated;
grant insert, update, delete on standing.appeal_drafts to authenticated;
grant insert on standing.outcome_feedback to authenticated;

grant insert on standing.conflict_exclusions, standing.appeal_reason_responses, standing.appeal_attachments,
  standing.appeal_messages, standing.outcome_feedback, standing.standing_events to writer_standing;
grant insert, update on standing.account_reviews, standing.appeals, standing.remedies, standing.standing_statuses
  to writer_standing;
grant update on standing.restrictions to writer_standing;
grant insert, update, delete on standing.appeal_drafts, standing.appeal_decisions, standing.appeal_decision_findings
  to writer_standing;
grant select, delete on standing.appeal_drafts to app_retention;

select platform.apply_schema_ownership('standing');

-- Helpers: `app` functions belong to platform_owner and are callable by every request and job role.
alter function app.user_excluded_from_case(text, uuid, uuid) owner to platform_owner;
alter function app.is_excluded_from_case(text, uuid) owner to platform_owner;
alter function app.appeal_owner(uuid) owner to platform_owner;
alter function app.standing_thread_owner(text, uuid) owner to platform_owner;
select platform.grant_helper_execute('app.user_excluded_from_case(text, uuid, uuid)'::regprocedure);
select platform.grant_helper_execute('app.is_excluded_from_case(text, uuid)'::regprocedure);
select platform.grant_helper_execute('app.appeal_owner(uuid)'::regprocedure);
select platform.grant_helper_execute('app.standing_thread_owner(text, uuid)'::regprocedure);

revoke all on function standing.rights_page_ids() from public;
revoke all on function standing.scope_rank(text) from public;
grant execute on function standing.rights_page_ids(), standing.scope_rank(text) to anon, authenticated, app_system, writer_standing;
revoke all on function standing.account_reviews_guard() from public;
revoke all on function standing.restrictions_immutable_scope() from public;
revoke all on function standing.appeal_decisions_freeze() from public;
revoke all on function standing.appeal_decision_findings_freeze() from public;
revoke all on function standing.remedies_status_only() from public;
revoke all on function standing.appeal_decisions_remedy_set() from public;
revoke all on function standing.outcome_feedback_guard() from public;
revoke all on function standing._record_decision(jsonb, boolean) from public;
revoke all on function standing.record_decision(jsonb) from public;
revoke all on function standing.practitioner_decision_records() from public;
grant execute on function standing.practitioner_decision_records() to authenticated;

do $kernel_grants$
declare
  v_schema text;
begin
  foreach v_schema in array array['iam','profile','vetting','labs','staffing','work','quality','pay','standing',
                                  'record','ledger','delivery','comms','content','support','ops','platform'] loop
    execute format('grant execute on function standing.record_decision(jsonb) to %I', 'writer_' || v_schema);
  end loop;
end
$kernel_grants$;
