-- module: pay
-- class: expand
-- forward-fix: tax documents are append-only (retention-deletable) and never edited by a migration; a faulty guard is replaced with create or replace in a later pay migration.
--
-- Module 17 (Pay & Payouts), payee part: provider accounts, pay rails (C20: per country as data), payees (with the
-- C5/X7 closure guard), payout methods (C15: provider tokens and a masked hint only, never bank details or TINs),
-- tax profiles (W-8BEN as an `age`-encrypted signed file, 35 R-078) and annual tax documents (v1; append-only,
-- retention-deletable, 35 R-126), plus the case-scoped pay read helpers of 17 §6.2 (17 §2.2.1, §2.2.2, §3.8, §3.9,
-- §3.11, §6.2; 35 R-086, R-114).
-- Also extends the M2 entitlement-layer staff policies with the case-scoped reader (17 §6.2:
-- `pay.staff_full() or pay.staff_case(practitioner_id)`), as the M2 migration deferred to this milestone.

-- ---------------------------------------------------------------------------------------
-- RLS helpers (17 §6.2: app.pay_staff_full, app.pay_staff_case; 35 R-086)
-- ---------------------------------------------------------------------------------------
create function app.pay_staff_full(p_practitioner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.staff_can('pay:read')
     and p_practitioner_id is distinct from app.practitioner_id_for_user(app.uid())
$$;
comment on function app.pay_staff_full(uuid) is 'Staff with pay:read, never on their own pay (17 §6.1 separation of duties).';

create function app.pay_staff_case(p_practitioner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (app.staff_can('pay:read_masked') or app.staff_can('pay:read'))
     and p_practitioner_id is distinct from app.practitioner_id_for_user(app.uid())
     and app.is_assigned_to_case('practitioner', p_practitioner_id)
$$;
comment on function app.pay_staff_case(uuid) is 'Case-scoped pay reader (17 §6.2): the practitioner is the subject of a case or appeal assigned to the actor, who is not conflict-excluded.';

-- ---------------------------------------------------------------------------------------
-- pay.provider_accounts and pay.pay_rails (ADR-0004 rail table; C20)
-- ---------------------------------------------------------------------------------------
create table pay.provider_accounts (
  id uuid not null default app.uuid_v7(),
  provider text not null,
  product text not null,
  external_account_ref text not null,
  currency char(3) not null,
  contracting_entity_id uuid not null,
  mode text not null,
  status text not null default 'active',
  secrets_ref text not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_provider_accounts primary key (id),
  constraint uq_provider_accounts__ref unique (provider, product, external_account_ref, currency),
  constraint fk_provider_accounts__contracting_entity_id foreign key (contracting_entity_id) references pay.contracting_entities (id),
  constraint ck_provider_accounts__provider check (provider in ('stripe','wise')),
  constraint ck_provider_accounts__product check (product in ('connect','global_payouts','wise_business')
    and ((provider = 'wise') = (product = 'wise_business'))),
  constraint ck_provider_accounts__external_account_ref check (char_length(external_account_ref) between 1 and 200),
  constraint ck_provider_accounts__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_provider_accounts__mode check (mode in ('test','live')),
  constraint ck_provider_accounts__status check (status in ('active','suspended','closed')),
  -- A Doppler secret name, never a secret (00 §14).
  constraint ck_provider_accounts__secrets_ref check (secrets_ref ~ '^[A-Z][A-Z0-9_]{2,100}$')
);
comment on table pay.provider_accounts is 'class:mutable_reference; scope:staff-only; retention:pay_reference';
create trigger provider_accounts__set_audit_columns before insert or update on pay.provider_accounts
  for each row execute function platform.set_audit_columns();

create table pay.pay_rails (
  id uuid not null default app.uuid_v7(),
  country_code char(2) not null,
  rail text not null,
  provider_account_id uuid not null,
  contracting_entity_id uuid not null,
  source_currency char(3) not null,
  payout_currency char(3) not null,
  fee_formula jsonb not null,
  fee_formula_schema_version int not null default 1,
  fee_borne_by text not null default 'platform',
  speed_min_business_days int not null,
  speed_max_business_days int not null,
  priority int not null default 1,
  status text not null default 'planned',
  retire_on date,
  change_dr_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_pay_rails primary key (id),
  constraint uq_pay_rails__country_rail_ccy unique (country_code, rail, payout_currency),
  constraint fk_pay_rails__provider_account_id foreign key (provider_account_id) references pay.provider_accounts (id),
  constraint fk_pay_rails__contracting_entity_id foreign key (contracting_entity_id) references pay.contracting_entities (id),
  constraint ck_pay_rails__country_code check (country_code ~ '^[A-Z]{2}$'),
  constraint ck_pay_rails__rail check (rail in ('stripe_connect','stripe_global_payouts','wise')),
  constraint ck_pay_rails__currencies check (source_currency ~ '^[A-Z]{3}$' and payout_currency ~ '^[A-Z]{3}$'),
  constraint ck_pay_rails__fee_formula check (jsonb_typeof(fee_formula) = 'object'),
  constraint ck_pay_rails__fee_borne_by check (fee_borne_by in ('platform','practitioner')),
  constraint ck_pay_rails__speed check (speed_min_business_days >= 0 and speed_max_business_days >= speed_min_business_days),
  constraint ck_pay_rails__priority check (priority >= 1),
  constraint ck_pay_rails__status check (status in ('planned','active','suspended','retiring','retired')),
  constraint ck_pay_rails__retire_on check ((status = 'retiring') <= (retire_on is not null)),
  -- A change to a live rail is consequential (17 §2.2.1): it carries its DR.
  constraint ck_pay_rails__change_dr check (status = 'planned' or change_dr_id is not null)
);
create index ix_pay_rails__country_status on pay.pay_rails (country_code, status);
comment on table pay.pay_rails is 'class:mutable_reference (consequential changes carry a DR and a 30-day notice); scope:public; retention:pay_reference. country_code is validated against platform.countries by the command (35 R-021)';
create trigger pay_rails__set_audit_columns before insert or update on pay.pay_rails
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------
-- pay.payees (17 §3.11; C5, X7 closure guard)
-- ---------------------------------------------------------------------------------------
create table pay.payees (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  contracting_entity_id uuid not null,
  country_code char(2) not null,
  contract_currency char(3) not null,
  status text not null default 'active',
  closure_requested_at timestamptz,
  account_closure_ref uuid,
  settled_at timestamptz,
  paid_this_year_basis text not null default 'calendar_year',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_payees primary key (id),
  constraint uq_payees__practitioner unique (practitioner_id),
  constraint fk_payees__contracting_entity_id foreign key (contracting_entity_id) references pay.contracting_entities (id),
  constraint ck_payees__country_code check (country_code ~ '^[A-Z]{2}$'),
  constraint ck_payees__contract_currency check (contract_currency ~ '^[A-Z]{3}$'),
  constraint ck_payees__status check (status in ('active','closure_pending','closed')),
  constraint ck_payees__closure check (status = 'active' or closure_requested_at is not null),
  constraint ck_payees__settled check ((status = 'closed') = (settled_at is not null)),
  constraint ck_payees__paid_this_year_basis check (paid_this_year_basis in ('calendar_year','tax_year'))
);
comment on table pay.payees is 'class:mutable; scope:practitioner-private; retention:pay_tax_records';
create trigger payees__set_audit_columns before insert or update on pay.payees
  for each row execute function platform.set_audit_columns();

-- PAY-I18 (C5, X7): a payee is closed only when nothing is owed, no hold is open and no query is open.
create function pay.payees_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owed bigint;
begin
  if tg_op = 'DELETE' then
    raise exception 'PAY.PAYEE_IMMUTABLE: payees are never deleted' using errcode = 'restrict_violation';
  end if;
  if new.practitioner_id <> old.practitioner_id then
    raise exception 'PAY.PAYEE_IMMUTABLE: a payee belongs to one practitioner' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('active','closure_pending'), ('closure_pending','active'),
       ('closure_pending','closed')) then
    raise exception 'PAY.PAYEE_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status = 'closed' and new is distinct from old then
    raise exception 'PAY.PAYEE_TRANSITION_INVALID: a closed payee never changes' using errcode = 'P0001';
  end if;
  if new.status = 'closed' and old.status <> 'closed' then
    select coalesce(sum(b.balance_minor), 0) into v_owed
      from pay.gl_accounts a join pay.gl_account_balances b on b.gl_account_id = a.id
     where a.practitioner_id = new.practitioner_id and a.code in ('2010','2020','2030','2040');
    if v_owed <> 0
       or exists (select 1 from pay.holds h where h.practitioner_id = new.practitioner_id and h.status in ('proposed','active'))
       or exists (select 1 from pay.pay_disputes d where d.practitioner_id = new.practitioner_id
                   and d.status in ('received','with_finance','needs_input','in_second_review','escalated')) then
      raise exception 'PAY.CLOSURE_BLOCKED_WHILE_OWED: pay owed, an open hold or an open pay query exists' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger payees__guard before update or delete on pay.payees
  for each row execute function pay.payees_guard();
create trigger payees__no_truncate before truncate on pay.payees
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- pay.payout_methods (C15: provider token and masked hint only; D-29 change hold)
-- ---------------------------------------------------------------------------------------
create table pay.payout_methods (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  pay_rail_id uuid not null,
  provider_account_id uuid not null,
  provider_payee_ref text,
  display_hint text,
  payout_currency char(3) not null,
  status text not null default 'pending_setup',
  priority int not null,
  changed_at timestamptz not null,
  eligible_from_at timestamptz not null,
  provider_requirements text[] not null default '{}',
  status_reason_code text,
  removed_at timestamptz,
  frozen_by_lock_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_payout_methods primary key (id),
  constraint uq_payout_methods__provider_payee_ref unique (provider_account_id, provider_payee_ref),
  constraint fk_payout_methods__pay_rail_id foreign key (pay_rail_id) references pay.pay_rails (id),
  constraint fk_payout_methods__provider_account_id foreign key (provider_account_id) references pay.provider_accounts (id),
  constraint ck_payout_methods__provider_payee_ref check (provider_payee_ref is null or provider_payee_ref ~ '^[A-Za-z0-9_-]{3,100}$'),
  constraint ck_payout_methods__setup check (status = 'pending_setup' or status = 'removed' or provider_payee_ref is not null),
  constraint ck_payout_methods__display_hint check (display_hint is null or char_length(display_hint) <= 80),
  constraint ck_payout_methods__payout_currency check (payout_currency ~ '^[A-Z]{3}$'),
  constraint ck_payout_methods__status check (status in ('pending_setup','verifying','ready','needs_attention','disabled','removed')),
  constraint ck_payout_methods__priority check (priority in (1, 2)),
  constraint ck_payout_methods__eligible check (eligible_from_at >= changed_at),
  constraint ck_payout_methods__provider_requirements check (array_to_string(provider_requirements, ',') ~ '^([a-z0-9_.]{1,80}(,[a-z0-9_.]{1,80})*)?$'),
  constraint ck_payout_methods__status_reason_code check (status_reason_code is null or status_reason_code ~ '^[a-z][a-z0-9_]{1,60}$'),
  constraint ck_payout_methods__removed check ((status = 'removed') = (removed_at is not null))
);
create unique index uq_payout_methods__priority on pay.payout_methods (practitioner_id, priority) where status <> 'removed';
create index ix_payout_methods__practitioner_status on pay.payout_methods (practitioner_id, status);
comment on table pay.payout_methods is 'class:mutable; scope:practitioner-private (staff masked through pay.payout_methods_masked_v); retention:pay_tax_records. Provider tokens and a masked hint only (C15)';
create trigger payout_methods__set_audit_columns before insert or update on pay.payout_methods
  for each row execute function platform.set_audit_columns();

create function pay.payout_methods_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'PAY.PAYOUT_METHOD_IMMUTABLE: payout methods are removed, never deleted' using errcode = 'restrict_violation';
  end if;
  if (new.practitioner_id, new.pay_rail_id, new.provider_account_id) is distinct from (old.practitioner_id, old.pay_rail_id, old.provider_account_id)
     or (old.provider_payee_ref is not null and new.provider_payee_ref is distinct from old.provider_payee_ref) then
    raise exception 'PAY.PAYOUT_METHOD_IMMUTABLE: a changed destination is a new payout method' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('pending_setup','verifying'), ('needs_attention','verifying'),
       ('verifying','ready'), ('verifying','needs_attention'), ('ready','needs_attention'), ('ready','disabled'),
       ('needs_attention','disabled'), ('pending_setup','removed'), ('ready','removed'), ('needs_attention','removed'),
       ('disabled','removed')) then
    raise exception 'PAY.PAYOUT_METHOD_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status = 'removed' and new is distinct from old then
    raise exception 'PAY.PAYOUT_METHOD_TRANSITION_INVALID: a removed method never changes' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger payout_methods__guard before update or delete on pay.payout_methods
  for each row execute function pay.payout_methods_guard();
create trigger payout_methods__no_truncate before truncate on pay.payout_methods
  for each statement execute function platform.forbid_mutation();

-- Masked staff view (17 §6.2): display hint reduced to rail and currency, provider ref hidden.
-- The table stays closed to masked readers; this definer function returns masked columns to pay:read_masked holders
-- (never on their own pay) and to full readers.
create function pay.payout_methods_masked_rows()
returns table (id uuid, practitioner_id uuid, rail text, payout_currency char(3), status text, priority int, changed_at timestamptz,
               eligible_from_at timestamptz, status_reason_code text, frozen_by_lock_id uuid, provider_payee_ref text, display_hint text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.practitioner_id, r.rail, m.payout_currency, m.status, m.priority, m.changed_at, m.eligible_from_at,
         m.status_reason_code, m.frozen_by_lock_id, null::text, r.rail || ' · ' || m.payout_currency
    from pay.payout_methods m
    join pay.pay_rails r on r.id = m.pay_rail_id
   where m.status <> 'removed'
     and (app.pay_staff_full(m.practitioner_id)
          or (app.staff_can('pay:read_masked') and m.practitioner_id is distinct from app.practitioner_id_for_user(app.uid())))
$$;
create view pay.payout_methods_masked_v with (security_invoker = true, security_barrier = true) as
  select * from pay.payout_methods_masked_rows();

-- ---------------------------------------------------------------------------------------
-- pay.tax_profiles (C15: no TIN or address column; the signed, age-encrypted PDF is the record)
-- ---------------------------------------------------------------------------------------
create table pay.tax_profiles (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  form_type text not null,
  collected_via text not null,
  status text not null default 'submitted',
  signed_at timestamptz,
  signature_dr_id uuid,
  file_id uuid,
  document_sha256 char(64),
  provider_ref text,
  treaty_claimed boolean not null default false,
  valid_until_on date,
  supersedes_id uuid,
  invalid_reason_code text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_tax_profiles primary key (id),
  constraint fk_tax_profiles__supersedes_id foreign key (supersedes_id) references pay.tax_profiles (id),
  constraint ck_tax_profiles__form_type check (form_type in ('w9','w8ben','none_required')),
  constraint ck_tax_profiles__collected_via check (collected_via in ('stripe_connect','in_app')),
  constraint ck_tax_profiles__form_channel check (form_type <> 'w9' or collected_via = 'stripe_connect'),
  constraint ck_tax_profiles__status check (status in ('submitted','validating','valid','invalid','expiring','expired','superseded')),
  -- The in-app W-8BEN is a signed file with its hash and signature DR (R-078: encrypted object, never parsed into columns).
  constraint ck_tax_profiles__in_app check (collected_via <> 'in_app' or form_type = 'none_required'
    or (signed_at is not null and signature_dr_id is not null and file_id is not null and document_sha256 is not null)),
  constraint ck_tax_profiles__document_sha256 check (document_sha256 is null or document_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_tax_profiles__provider_ref check (provider_ref is null or char_length(provider_ref) <= 120),
  constraint ck_tax_profiles__invalid check ((status = 'invalid') = (invalid_reason_code is not null)),
  constraint ck_tax_profiles__invalid_reason_code check (invalid_reason_code is null or invalid_reason_code ~ '^[a-z][a-z0-9_]{1,60}$')
);
create unique index uq_tax_profiles__current on pay.tax_profiles (practitioner_id) where status in ('submitted','validating','valid','expiring');
comment on table pay.tax_profiles is 'class:mutable; scope:practitioner-private; retention:pay_tax_records. file_id is a platform.files row in bucket tax-forms, age-encrypted, read only through platform.StreamDecryptedFile (35 R-078)';
create trigger tax_profiles__set_audit_columns before insert or update on pay.tax_profiles
  for each row execute function platform.set_audit_columns();

create function pay.tax_profiles_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'PAY.TAX_PROFILE_IMMUTABLE: tax profiles are never deleted' using errcode = 'restrict_violation';
  end if;
  if (new.practitioner_id, new.form_type, new.collected_via, new.signed_at, new.signature_dr_id, new.file_id, new.document_sha256,
      new.treaty_claimed, new.supersedes_id)
     is distinct from (old.practitioner_id, old.form_type, old.collected_via, old.signed_at, old.signature_dr_id, old.file_id,
      old.document_sha256, old.treaty_claimed, old.supersedes_id) then
    raise exception 'PAY.TAX_PROFILE_IMMUTABLE: a new form is a new tax profile' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('submitted','validating'), ('validating','valid'),
       ('validating','invalid'), ('valid','expiring'), ('expiring','expired'), ('valid','superseded'), ('expiring','superseded'),
       ('submitted','superseded'), ('validating','superseded')) then
    raise exception 'PAY.TAX_PROFILE_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger tax_profiles__guard before update or delete on pay.tax_profiles
  for each row execute function pay.tax_profiles_guard();
create trigger tax_profiles__no_truncate before truncate on pay.tax_profiles
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- pay.tax_documents (v1; append-only, retention-deletable, 35 R-126)
-- ---------------------------------------------------------------------------------------
create table pay.tax_documents (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  tax_year int not null,
  form text not null,
  provider_ref text,
  file_id uuid not null,
  document_sha256 char(64) not null,
  issued_at timestamptz not null,
  corrects_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_tax_documents primary key (id),
  constraint fk_tax_documents__corrects_id foreign key (corrects_id) references pay.tax_documents (id),
  constraint ck_tax_documents__tax_year check (tax_year between 2026 and 2100),
  constraint ck_tax_documents__form check (form in ('1099_nec','annual_pay_summary')),
  constraint ck_tax_documents__provider_ref check (provider_ref is null or char_length(provider_ref) <= 120),
  constraint ck_tax_documents__document_sha256 check (document_sha256 ~ '^[0-9a-f]{64}$')
);
create unique index uq_tax_documents__year_form on pay.tax_documents (practitioner_id, tax_year, form) where corrects_id is null;
comment on table pay.tax_documents is 'class:append_only_retention_deletable (insert-only; whole-row delete by app_retention with a receipt, 35 R-126); scope:practitioner-private; retention:pay_tax_records. Serves E-57 (35 R-158)';
create trigger tax_documents__append_only before update or delete on pay.tax_documents
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger tax_documents__no_truncate before truncate on pay.tax_documents
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- PII classification (00 §14; C15: no bank or TIN column exists)
-- ---------------------------------------------------------------------------------------
select platform.tag_columns('pay.provider_accounts', 'internal');
select platform.tag_columns('pay.pay_rails', 'public', '{"provider_account_id":"internal","change_dr_id":"internal","created_by":"internal","updated_by":"internal"}');
select platform.tag_columns('pay.payees', 'internal', '{"practitioner_id":"pii:indirect","country_code":"pii:indirect"}');
select platform.tag_columns('pay.payout_methods', 'internal', '{"practitioner_id":"pii:indirect","provider_payee_ref":"pii:indirect","display_hint":"pii:indirect"}');
select platform.tag_columns('pay.tax_profiles', 'internal', '{"practitioner_id":"pii:indirect","file_id":"pii:sensitive","provider_ref":"pii:indirect"}');
select platform.tag_columns('pay.tax_documents', 'internal', '{"practitioner_id":"pii:indirect","file_id":"pii:sensitive","provider_ref":"pii:indirect"}');

-- ---------------------------------------------------------------------------------------
-- RLS (17 §6.2)
-- ---------------------------------------------------------------------------------------
do $rls$
declare t text;
begin
  foreach t in array array['provider_accounts','pay_rails','payees','payout_methods','tax_profiles','tax_documents'] loop
    execute format('alter table pay.%I enable row level security', t);
    execute format('alter table pay.%I force row level security', t);
    execute format('create policy %I on pay.%I for select to app_system using (true)', t || '__select__system', t);
    execute format('create policy %I on pay.%I for select to writer_pay using (true)', t || '__select__writer', t);
    execute format('create policy %I on pay.%I for select to pay_owner using (true)', t || '__select__kernel', t);
  end loop;
end
$rls$;

create policy provider_accounts__select__staff on pay.provider_accounts
  for select to authenticated using ((select app.staff_can('pay:read')));
create policy provider_accounts__insert__writer on pay.provider_accounts for insert to writer_pay with check (true);
create policy provider_accounts__update__writer on pay.provider_accounts for update to writer_pay using (true) with check (true);

create policy pay_rails__select__public on pay.pay_rails
  for select to anon, authenticated using (status not in ('planned','retired'));
create policy pay_rails__select__staff on pay.pay_rails
  for select to authenticated using ((select app.staff_can('pay:read')) or (select app.staff_can('pay_rates:approve')));
create policy pay_rails__insert__writer on pay.pay_rails for insert to writer_pay with check (true);
create policy pay_rails__update__writer on pay.pay_rails for update to writer_pay using (true) with check (true);

create policy payees__select__owner on pay.payees
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy payees__select__staff on pay.payees
  for select to authenticated using ((select app.pay_staff_full(practitioner_id)) or (select app.pay_staff_case(practitioner_id)));
create policy payees__insert__writer on pay.payees for insert to writer_pay with check (true);
create policy payees__update__writer on pay.payees for update to writer_pay using (true) with check (true);

create policy payout_methods__select__owner on pay.payout_methods
  for select to authenticated using (practitioner_id = (select app.practitioner_id()) and status <> 'removed');
create policy payout_methods__select__staff on pay.payout_methods
  for select to authenticated using ((select app.pay_staff_full(practitioner_id)));
create policy payout_methods__insert__writer on pay.payout_methods for insert to writer_pay with check (true);
create policy payout_methods__update__writer on pay.payout_methods for update to writer_pay using (true) with check (true);

create policy tax_profiles__select__owner on pay.tax_profiles
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy tax_profiles__select__staff on pay.tax_profiles
  for select to authenticated using ((select app.pay_staff_full(practitioner_id)));
create policy tax_profiles__insert__writer on pay.tax_profiles for insert to writer_pay with check (true);
create policy tax_profiles__update__writer on pay.tax_profiles for update to writer_pay using (true) with check (true);

create policy tax_documents__select__owner on pay.tax_documents
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy tax_documents__select__staff on pay.tax_documents
  for select to authenticated using ((select app.pay_staff_full(practitioner_id)));
create policy tax_documents__insert__writer on pay.tax_documents for insert to writer_pay with check (true);
create policy tax_documents__select__retention on pay.tax_documents for select to app_retention using (true);
create policy tax_documents__delete__retention on pay.tax_documents for delete to app_retention using (true);

-- The M2 entitlement-layer policies gain the case-scoped reader (17 §6.2).
alter policy pay_lines__select__staff on pay.pay_lines
  using ((select app.pay_staff_full(practitioner_id)) or (select app.pay_staff_case(practitioner_id)));
alter policy pay_line_states__select__staff on pay.pay_line_states
  using ((select app.pay_staff_full(practitioner_id)) or (select app.pay_staff_case(practitioner_id)));
alter policy adjustments__select__staff on pay.adjustments
  using ((select app.pay_staff_full(practitioner_id)) or (select app.pay_staff_case(practitioner_id)));
alter policy wind_down_calculations__select__staff on pay.wind_down_calculations
  using ((select app.pay_staff_full(practitioner_id)) or (select app.pay_staff_case(practitioner_id)));

-- ---------------------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------------------
revoke all on pay.provider_accounts, pay.pay_rails, pay.payees, pay.payout_methods, pay.tax_profiles, pay.tax_documents,
  pay.payout_methods_masked_v
  from public, anon, authenticated, app_system, app_retention;
grant select on pay.pay_rails to anon;
grant select on pay.provider_accounts, pay.pay_rails, pay.payees, pay.payout_methods, pay.tax_profiles, pay.tax_documents,
  pay.payout_methods_masked_v
  to authenticated, app_system, writer_pay;
grant insert, update on pay.provider_accounts, pay.pay_rails, pay.payees, pay.payout_methods, pay.tax_profiles to writer_pay;
grant insert on pay.tax_documents to writer_pay;
grant select, delete on pay.tax_documents to app_retention;

select platform.apply_schema_ownership('pay');

alter function app.pay_staff_full(uuid) owner to platform_owner;
alter function app.pay_staff_case(uuid) owner to platform_owner;
select platform.grant_helper_execute('app.pay_staff_full(uuid)'::regprocedure);
select platform.grant_helper_execute('app.pay_staff_case(uuid)'::regprocedure);

revoke all on function pay.payees_guard() from public;
revoke all on function pay.payout_methods_guard() from public;
revoke all on function pay.tax_profiles_guard() from public;
revoke all on function pay.payout_methods_masked_rows() from public;
grant execute on function pay.payout_methods_masked_rows() to authenticated, app_system;
