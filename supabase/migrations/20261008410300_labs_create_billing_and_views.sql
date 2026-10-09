-- module: labs
-- class: expand
-- forward-fix: issued invoices, usage and payments are never edited by a migration; corrections are credit notes and new rows; views are replaced with `create or replace view` or a `_v2`.
--
-- 13 Lab Accounts & Engagements, part 4 of 4: lab billing (L-22): billing accounts, usage records, invoices with
-- gapless numbering per contracting entity, invoice lines with no per-practitioner column (X10), usage allocations
-- (billed at most once), payments; then the public listing read model and the reporting views (35 R-008,
-- 34 §6.3). Sources: 13 §2.2, §3.16, §4.13, §6.2, §10.1 (L16, L18, L19); 00 §3.3, §7.1; 35 R-041, R-094, R-104.
--
-- C5 (D-31): nothing here can hold or change practitioner pay; 17 reads no invoice state (pay.c5.pay_independent_of_invoice).

-- ---------------------------------------------------------------------------------------------------------
-- labs.billing_accounts
-- ---------------------------------------------------------------------------------------------------------
create table labs.billing_accounts (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  billing_entity_name text not null,
  billing_address jsonb not null,
  tax_id_ciphertext bytea,
  tax_id_last4 text,
  contracting_entity_id uuid not null,
  default_currency char(3) not null,
  payment_terms_days int not null,
  billing_contact_emails text[] not null,
  provider text not null default 'stripe',
  provider_customer_ref text,
  payment_method_summary text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_billing_accounts primary key (id),
  constraint uq_billing_accounts__lab_org_id_id unique (lab_org_id, id),
  constraint uq_billing_accounts__lab_org_id unique (lab_org_id),
  constraint fk_billing_accounts__lab_org_id foreign key (lab_org_id) references labs.lab_orgs (id),
  constraint ck_billing_accounts__billing_entity_name check (char_length(billing_entity_name) between 1 and 300),
  constraint ck_billing_accounts__billing_address check (jsonb_typeof(billing_address) = 'object'),
  constraint ck_billing_accounts__tax_id_last4 check (tax_id_last4 is null or tax_id_last4 ~ '^[0-9A-Za-z]{1,4}$'),
  constraint ck_billing_accounts__default_currency check (default_currency ~ '^[A-Z]{3}$'),
  constraint ck_billing_accounts__payment_terms_days check (payment_terms_days > 0),
  constraint ck_billing_accounts__billing_contact_emails check (cardinality(billing_contact_emails) >= 1),
  constraint ck_billing_accounts__provider check (provider in ('stripe')),
  constraint ck_billing_accounts__provider_customer_ref check (provider_customer_ref is null or char_length(provider_customer_ref) <= 200),
  constraint ck_billing_accounts__payment_method_summary check (payment_method_summary is null or char_length(payment_method_summary) <= 100)
);
comment on table labs.billing_accounts is 'Lab billing account (13 §2.2). class:mutable; scope:tenant (finance); retention:finance_records. tax_id_ciphertext is an application-layer envelope (00 §14)';
create trigger billing_accounts__set_audit_columns before insert or update on labs.billing_accounts
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- labs.invoice_number_sequences: one counter row per (contracting entity, year), locked by the issuing
-- transaction so numbers are gapless (00 §3.3, L18).
-- [decided in build] table name and shape; the year is the UTC year of `issued_at` (13 does not name the zone that
-- defines an invoice year; contracting entities' zones live in 17); invoices and credit notes share one sequence.
-- Because numbering is per contracting entity, `labs.invoices` stores the issuing `contracting_entity_id` (copied
-- from the billing account at issue) and the number is unique per entity, not globally (13 §2.2 says "unique" and
-- "gapless per contracting entity"; two entities would otherwise both issue INV-YYYY-000001).
-- ---------------------------------------------------------------------------------------------------------
create table labs.invoice_number_sequences (
  id uuid not null default app.uuid_v7(),
  contracting_entity_id uuid not null,
  year int not null,
  last_number int not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_invoice_number_sequences primary key (id),
  constraint uq_invoice_number_sequences__entity_year unique (contracting_entity_id, year),
  constraint ck_invoice_number_sequences__year check (year between 2026 and 9999),
  constraint ck_invoice_number_sequences__last_number check (last_number between 0 and 999999)
);
comment on table labs.invoice_number_sequences is 'Gapless invoice number counters per contracting entity and year (13 §4.13 step 3). class:mutable (written only by the invoices__assign_number trigger); scope:staff; retention:finance_records';
create trigger invoice_number_sequences__set_audit_columns before insert or update on labs.invoice_number_sequences
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- labs.invoices (mutable while draft; immutable after issue except status and payment/provider fields)
-- ---------------------------------------------------------------------------------------------------------
create table labs.invoices (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  billing_account_id uuid not null,
  kind text not null default 'invoice',
  corrects_invoice_id uuid,
  contracting_entity_id uuid,
  invoice_number text,
  period_start_on date not null,
  period_end_on date not null,
  currency char(3) not null,
  subtotal_minor bigint not null default 0,
  tax_minor bigint not null default 0,
  total_minor bigint not null default 0,
  amount_paid_minor bigint not null default 0,
  status text not null default 'draft',
  issued_at timestamptz,
  issued_by uuid,
  due_on date,
  paid_at timestamptz,
  voided_at timestamptz,
  void_reason text,
  provider_invoice_ref text,
  hosted_invoice_url text,
  pdf_file_id uuid,
  pdf_sha256 char(64),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_invoices primary key (id),
  constraint uq_invoices__lab_org_id_id unique (lab_org_id, id),
  constraint uq_invoices__invoice_number unique (contracting_entity_id, invoice_number),
  constraint uq_invoices__provider_invoice_ref unique (provider_invoice_ref),
  constraint fk_invoices__billing_account foreign key (lab_org_id, billing_account_id) references labs.billing_accounts (lab_org_id, id),
  constraint fk_invoices__corrects foreign key (lab_org_id, corrects_invoice_id) references labs.invoices (lab_org_id, id),
  constraint fk_invoices__pdf_file_id foreign key (pdf_file_id) references platform.files (id),
  constraint ck_invoices__kind check (kind in ('invoice','credit_note')),
  constraint ck_invoices__corrects check ((kind = 'credit_note') = (corrects_invoice_id is not null)),
  constraint ck_invoices__invoice_number check (invoice_number is null or invoice_number ~ '^INV-[0-9]{4}-[0-9]{6}$'),
  constraint ck_invoices__period check (period_start_on <= period_end_on),
  constraint ck_invoices__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_invoices__amounts check (subtotal_minor >= 0 and tax_minor >= 0 and total_minor >= 0
    and amount_paid_minor >= 0 and amount_paid_minor <= total_minor),
  constraint ck_invoices__status check (status in ('draft','issued','overdue','paid','void')),
  -- Issued facts are set together, once (the number is assigned by invoices__assign_number).
  constraint ck_invoices__issued check ((issued_at is null) = (invoice_number is null)
    and (issued_at is null) = (contracting_entity_id is null)
    and (issued_at is null) = (due_on is null) and (issued_at is null) = (issued_by is null)
    and (status not in ('issued','overdue','paid') or issued_at is not null)),
  constraint ck_invoices__total check (issued_at is null or total_minor = subtotal_minor + tax_minor),
  constraint ck_invoices__paid check ((status = 'paid') = (paid_at is not null) and (status <> 'paid' or amount_paid_minor = total_minor)),
  constraint ck_invoices__void_reason check (void_reason is null or char_length(void_reason) <= 1000),
  constraint ck_invoices__void check ((status = 'void') = (voided_at is not null and void_reason is not null)),
  constraint ck_invoices__hosted_invoice_url check (hosted_invoice_url is null or hosted_invoice_url ~ '^https://'),
  constraint ck_invoices__pdf_sha256 check (pdf_sha256 is null or pdf_sha256 ~ '^[0-9a-f]{64}$')
);
create index ix_invoices__lab_org_id__status on labs.invoices (lab_org_id, status);
create index ix_invoices__status__due_on on labs.invoices (status, due_on) where status = 'issued';
comment on table labs.invoices is 'Lab invoices and credit notes (13 §2.2, §3.16). class:mutable while draft; after issue only status, amount_paid_minor, paid_at, voided_*, provider_*, hosted_invoice_url, pdf_* change (trigger invoices__immutable_after_issue); scope:tenant (finance); retention:finance_records';
create trigger invoices__set_audit_columns before insert or update on labs.invoices
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- labs.invoice_lines (mutable while the invoice is a draft; no practitioner column, X10)
-- ---------------------------------------------------------------------------------------------------------
create table labs.invoice_lines (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  invoice_id uuid not null,
  project_id uuid not null,
  engagement_id uuid,
  line_type text not null,
  description text not null,
  quantity bigint not null,
  quantity_unit text not null,
  unit_price_minor bigint not null,
  amount_minor bigint not null,
  currency char(3) not null,
  sow_version_id uuid not null,
  sow_clause_key text,
  practitioner_count_band text,
  is_zero_cost boolean not null default false,
  sort_order int not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pk_invoice_lines primary key (id),
  constraint uq_invoice_lines__lab_org_id_id unique (lab_org_id, id),
  constraint fk_invoice_lines__invoice foreign key (lab_org_id, invoice_id) references labs.invoices (lab_org_id, id),
  constraint fk_invoice_lines__project foreign key (lab_org_id, project_id) references labs.projects (lab_org_id, id),
  constraint fk_invoice_lines__engagement foreign key (lab_org_id, engagement_id) references labs.engagements (lab_org_id, id),
  constraint fk_invoice_lines__sow_version foreign key (lab_org_id, sow_version_id) references labs.sow_versions (lab_org_id, id),
  constraint ck_invoice_lines__line_type check (line_type in ('production_items','production_hours','referee_review','pilot','calibration',
    'qualification','standards_authoring','wind_down','rework_zero_cost','minimum_commitment_true_up','adjustment')),
  constraint ck_invoice_lines__description check (char_length(description) between 1 and 300),
  constraint ck_invoice_lines__quantity check (quantity >= 0),
  constraint ck_invoice_lines__quantity_unit check (quantity_unit in ('item','hour_milli','batch','fixed')),
  constraint ck_invoice_lines__amounts check (unit_price_minor >= 0 and amount_minor >= 0),
  constraint ck_invoice_lines__zero_cost check ((line_type <> 'rework_zero_cost' or amount_minor = 0)
    and (line_type <> 'rework_zero_cost' or is_zero_cost) and (not is_zero_cost or amount_minor = 0)),
  constraint ck_invoice_lines__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_invoice_lines__sow_clause_key check ((line_type <> 'wind_down' or sow_clause_key is not null)
    and (sow_clause_key is null or sow_clause_key ~ '^[a-z0-9][a-z0-9_.-]{0,80}$')),
  -- D-19 small-n: wind-down lines show a count band, never a count or a person.
  constraint ck_invoice_lines__practitioner_count_band check (practitioner_count_band is null
    or (practitioner_count_band in ('fewer_than_5','5_to_19','20_plus') and line_type = 'wind_down'))
);
create index ix_invoice_lines__invoice_id on labs.invoice_lines (invoice_id, sort_order);
comment on table labs.invoice_lines is 'Invoice lines, no per-practitioner data (13 §2.2, X10). class:mutable while the invoice is a draft (trigger invoice_lines__parent_draft_only); scope:tenant (finance); retention:finance_records';
create trigger invoice_lines__set_audit_columns before insert or update on labs.invoice_lines
  for each row execute function labs.set_document_audit_columns();

-- ---------------------------------------------------------------------------------------------------------
-- labs.usage_records (append-only; one source per line, no double count, 35 R-094)
-- ---------------------------------------------------------------------------------------------------------
create table labs.usage_records (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid not null,
  engagement_id uuid,
  line_type text not null,
  source_type text not null,
  source_id uuid not null,
  source_event_id uuid,
  quantity bigint not null,
  quantity_unit text not null,
  amount_minor bigint,
  currency char(3),
  occurred_at timestamptz not null,
  billing_period_on date not null,
  decision_record_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_usage_records primary key (id),
  constraint uq_usage_records__lab_org_id_id unique (lab_org_id, id),
  constraint uq_usage_records__source unique (source_type, source_id, line_type),
  constraint fk_usage_records__project foreign key (lab_org_id, project_id) references labs.projects (lab_org_id, id),
  constraint fk_usage_records__engagement foreign key (lab_org_id, engagement_id) references labs.engagements (lab_org_id, id),
  constraint ck_usage_records__line_type check (line_type in ('production_items','production_hours','referee_review','pilot','calibration',
    'qualification','standards_authoring','wind_down','rework_zero_cost','minimum_commitment_true_up','adjustment')),
  constraint ck_usage_records__source_type check (source_type in ('work_session_closed','time_correction','item_finalised','batch_accepted',
    'batch_rework_requested','batch_superseded','pay_line_accepted','milestone','manual')),
  constraint ck_usage_records__quantity check (quantity >= 0),
  constraint ck_usage_records__quantity_unit check (quantity_unit in ('item','second','batch','fixed')),
  constraint ck_usage_records__amount check ((amount_minor is null or amount_minor >= 0)
    and (amount_minor is null) = (currency is null) and (currency is null or currency ~ '^[A-Z]{3}$')),
  constraint ck_usage_records__billing_period_on check (extract(day from billing_period_on) = 1),
  constraint ck_usage_records__manual check (source_type <> 'manual' or decision_record_id is not null),
  -- R-094: wind-down is billed only from the accepted wind_down pay line, at the amount owed.
  constraint ck_usage_records__wind_down check (line_type <> 'wind_down'
    or (source_type = 'pay_line_accepted' and engagement_id is not null and amount_minor is not null))
);
create index ix_usage_records__project_id__billing_period_on on labs.usage_records (project_id, billing_period_on);
comment on table labs.usage_records is 'Billable usage (13 §2.2, §4.13). class:append_only; scope:staff only (rows may reference per-practitioner sources); retention:finance_records';
create trigger usage_records__append_only before update or delete on labs.usage_records
  for each row execute function platform.forbid_mutation();
create trigger usage_records__no_truncate before truncate on labs.usage_records
  for each statement execute function platform.forbid_mutation();

-- D-33, R-104: a lab is charged wind-down only when its engagement (copied from the signed SOW) says billed_at_cost.
create function labs.usage_records_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.line_type = 'wind_down' and not exists (
       select 1 from labs.engagements e
        where e.id = new.engagement_id and e.lab_org_id = new.lab_org_id and e.wind_down_billing = 'billed_at_cost') then
    raise exception 'LABS.WIND_DOWN_NOT_BILLABLE: the engagement absorbs wind-down cost (D-33)' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger usage_records__wind_down_billing before insert on labs.usage_records
  for each row execute function labs.usage_records_guard();

-- ---------------------------------------------------------------------------------------------------------
-- labs.usage_allocations (append-only; L18 each usage record billed at most once)
-- [decided in build] 13 §2.2 declares `usage_record_id` unique but §4.13 step 7 releases voided usage through
-- reversal allocations so it can be billed again. Both hold with `allocation_kind` (`bill`, `release`) and
-- `reverses_allocation_id`: a usage record has at most one `bill` allocation that no `release` reverses
-- (trigger usage_allocations__billed_once, serialised per usage record), and each bill is released at most once.
-- ---------------------------------------------------------------------------------------------------------
create table labs.usage_allocations (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  usage_record_id uuid not null,
  invoice_line_id uuid not null,
  allocation_kind text not null default 'bill',
  reverses_allocation_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_usage_allocations primary key (id),
  constraint uq_usage_allocations__lab_org_id_id unique (lab_org_id, id),
  constraint uq_usage_allocations__reverses_allocation_id unique (reverses_allocation_id),
  constraint fk_usage_allocations__usage_record foreign key (lab_org_id, usage_record_id) references labs.usage_records (lab_org_id, id),
  constraint fk_usage_allocations__invoice_line foreign key (lab_org_id, invoice_line_id) references labs.invoice_lines (lab_org_id, id),
  constraint fk_usage_allocations__reverses foreign key (lab_org_id, reverses_allocation_id) references labs.usage_allocations (lab_org_id, id),
  constraint ck_usage_allocations__allocation_kind check (allocation_kind in ('bill','release')),
  constraint ck_usage_allocations__reverses check ((allocation_kind = 'release') = (reverses_allocation_id is not null))
);
create index ix_usage_allocations__usage_record_id on labs.usage_allocations (usage_record_id);
comment on table labs.usage_allocations is 'Usage billed once (13 §2.2, L18). class:append_only; scope:staff only; retention:finance_records';
create trigger usage_allocations__append_only before update or delete on labs.usage_allocations
  for each row execute function platform.forbid_mutation();
create trigger usage_allocations__no_truncate before truncate on labs.usage_allocations
  for each statement execute function platform.forbid_mutation();

create function labs.usage_allocations_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_reversed labs.usage_allocations;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('labs.usage_allocations:' || new.usage_record_id::text, 0));
  if new.allocation_kind = 'bill' then
    if exists (select 1 from labs.usage_allocations b
                where b.usage_record_id = new.usage_record_id and b.allocation_kind = 'bill'
                  and not exists (select 1 from labs.usage_allocations r where r.reverses_allocation_id = b.id)) then
      raise exception 'LABS.USAGE_ALREADY_BILLED: usage record % is on an invoice', new.usage_record_id using errcode = 'P0001';
    end if;
  else
    select * into v_reversed from labs.usage_allocations a where a.id = new.reverses_allocation_id;
    if v_reversed.allocation_kind is distinct from 'bill' or v_reversed.usage_record_id <> new.usage_record_id then
      raise exception 'LABS.USAGE_RELEASE_INVALID: a release reverses a bill allocation of the same usage' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger usage_allocations__billed_once before insert on labs.usage_allocations
  for each row execute function labs.usage_allocations_guard();

-- ---------------------------------------------------------------------------------------------------------
-- labs.invoice_payments (append-only)
-- ---------------------------------------------------------------------------------------------------------
create table labs.invoice_payments (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  invoice_id uuid not null,
  amount_minor bigint not null,
  currency char(3) not null,
  method text not null,
  provider_payment_ref text,
  webhook_inbox_id uuid,
  received_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_invoice_payments primary key (id),
  constraint uq_invoice_payments__lab_org_id_id unique (lab_org_id, id),
  constraint uq_invoice_payments__provider_payment_ref unique (provider_payment_ref),
  constraint fk_invoice_payments__invoice foreign key (lab_org_id, invoice_id) references labs.invoices (lab_org_id, id),
  constraint ck_invoice_payments__amount_minor check (amount_minor > 0),
  constraint ck_invoice_payments__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_invoice_payments__method check (method in ('ach_debit','card','bank_transfer','credit_note')),
  constraint ck_invoice_payments__provider_payment_ref check (provider_payment_ref is null or char_length(provider_payment_ref) <= 200)
);
create index ix_invoice_payments__invoice_id on labs.invoice_payments (invoice_id);
comment on table labs.invoice_payments is 'Payments received on lab invoices (13 §2.2). class:append_only; scope:tenant (finance); retention:finance_records';
create trigger invoice_payments__append_only before update or delete on labs.invoice_payments
  for each row execute function platform.forbid_mutation();
create trigger invoice_payments__no_truncate before truncate on labs.invoice_payments
  for each statement execute function platform.forbid_mutation();

create function labs.invoice_payments_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_invoice labs.invoices;
begin
  select * into v_invoice from labs.invoices i where i.id = new.invoice_id and i.lab_org_id = new.lab_org_id for update;
  if v_invoice.status not in ('issued','overdue') then
    raise exception 'LABS.INVOICE_NOT_PAYABLE: invoice is %', v_invoice.status using errcode = 'P0001';
  end if;
  if v_invoice.currency <> new.currency then
    raise exception 'LABS.INVOICE_CURRENCY_MISMATCH: % payment on a % invoice', new.currency, v_invoice.currency using errcode = 'P0001';
  end if;
  if coalesce((select sum(p.amount_minor) from labs.invoice_payments p where p.invoice_id = new.invoice_id), 0) + new.amount_minor
     > v_invoice.total_minor then
    raise exception 'LABS.OVERPAYMENT: payments would exceed the invoice total' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger invoice_payments__payable before insert on labs.invoice_payments
  for each row execute function labs.invoice_payments_guard();

-- ---------------------------------------------------------------------------------------------------------
-- Invoice guards (L18): issue assigns the gapless number, checks lines and totals; after issue only status,
-- payment, void, provider and PDF facts change along 13 §3.16; invoices are never deleted.
-- ---------------------------------------------------------------------------------------------------------
create function labs.invoices_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_entity uuid;
  v_year int;
  v_number int;
  v_lines_total bigint;
  v_lines int;
begin
  if tg_op = 'DELETE' then
    raise exception 'LABS.INVOICE_IMMUTABLE: invoices are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' or new.invoice_number is not null or new.contracting_entity_id is not null then
      raise exception 'LABS.INVOICE_TRANSITION_INVALID: an invoice starts as an unnumbered draft' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.lab_org_id, new.billing_account_id, new.kind) is distinct from (old.lab_org_id, old.billing_account_id, old.kind) then
    raise exception 'LABS.INVOICE_IMMUTABLE: tenant, account and kind never change' using errcode = 'restrict_violation';
  end if;
  if old.status = 'draft' then
    if new.status = 'draft' then
      if new.invoice_number is not null or new.issued_at is not null or new.contracting_entity_id is not null then
        raise exception 'LABS.INVOICE_TRANSITION_INVALID: numbers are assigned on issue' using errcode = 'P0001';
      end if;
      return new;
    elsif new.status = 'void' then
      return new;
    elsif new.status <> 'issued' then
      raise exception 'LABS.INVOICE_TRANSITION_INVALID: draft -> %', new.status using errcode = 'P0001';
    end if;
    select count(*), coalesce(sum(l.amount_minor), 0) into v_lines, v_lines_total
      from labs.invoice_lines l where l.invoice_id = new.id and l.lab_org_id = new.lab_org_id;
    if v_lines = 0 then
      raise exception 'LABS.NOTHING_TO_INVOICE: an invoice needs at least one line' using errcode = 'P0001';
    end if;
    if new.subtotal_minor <> v_lines_total or new.total_minor <> new.subtotal_minor + new.tax_minor then
      raise exception 'LABS.INVOICE_TOTALS_INCONSISTENT: subtotal % vs lines %', new.subtotal_minor, v_lines_total using errcode = 'P0001';
    end if;
    new.issued_at := coalesce(new.issued_at, pg_catalog.now());
    select b.contracting_entity_id into v_entity from labs.billing_accounts b
     where b.id = new.billing_account_id and b.lab_org_id = new.lab_org_id;
    v_year := extract(year from new.issued_at at time zone 'UTC')::int;
    insert into labs.invoice_number_sequences as s (contracting_entity_id, year, last_number)
    values (v_entity, v_year, 1)
    on conflict (contracting_entity_id, year) do update set last_number = s.last_number + 1
    returning s.last_number into v_number;
    new.contracting_entity_id := v_entity;
    new.invoice_number := 'INV-' || v_year::text || '-' || pg_catalog.lpad(v_number::text, 6, '0');
    return new;
  end if;
  if not (new.status = old.status
          or (old.status, new.status) in (('issued','paid'), ('issued','overdue'), ('overdue','paid'),
                                          ('issued','void'), ('overdue','void'))) then
    raise exception 'LABS.INVOICE_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if new.status = 'void' and old.status <> 'void'
     and (old.amount_paid_minor > 0 or exists (select 1 from labs.invoice_payments p where p.invoice_id = new.id)) then
    raise exception 'LABS.INVOICE_HAS_PAYMENTS: issue a credit note instead' using errcode = 'P0001';
  end if;
  if (pg_catalog.to_jsonb(new) - array['status','amount_paid_minor','paid_at','voided_at','void_reason','provider_invoice_ref',
                                       'hosted_invoice_url','pdf_file_id','pdf_sha256','updated_at','updated_by','lock_version'])
     is distinct from
     (pg_catalog.to_jsonb(old) - array['status','amount_paid_minor','paid_at','voided_at','void_reason','provider_invoice_ref',
                                       'hosted_invoice_url','pdf_file_id','pdf_sha256','updated_at','updated_by','lock_version']) then
    raise exception 'LABS.INVOICE_IMMUTABLE: invoice % is %', old.invoice_number, old.status using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger invoices__immutable_after_issue before insert or update or delete on labs.invoices
  for each row execute function labs.invoices_guard();
create trigger invoices__no_truncate before truncate on labs.invoices
  for each statement execute function platform.forbid_mutation();

create function labs.invoice_lines_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_invoice labs.invoices;
begin
  select * into v_invoice from labs.invoices i
   where i.id = case when tg_op = 'DELETE' then old.invoice_id else new.invoice_id end;
  if v_invoice.status is distinct from 'draft' then
    raise exception 'LABS.INVOICE_IMMUTABLE: lines change only while the invoice is a draft' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if tg_op = 'UPDATE' and new.invoice_id <> old.invoice_id then
    raise exception 'LABS.INVOICE_IMMUTABLE: a line never moves between invoices' using errcode = 'restrict_violation';
  end if;
  if new.currency <> v_invoice.currency then
    raise exception 'LABS.INVOICE_CURRENCY_MISMATCH: line % on a % invoice', new.currency, v_invoice.currency using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger invoice_lines__parent_draft_only before insert or update or delete on labs.invoice_lines
  for each row execute function labs.invoice_lines_guard();
create trigger invoice_lines__no_truncate before truncate on labs.invoice_lines
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- RLS (13 §6.2)
-- ---------------------------------------------------------------------------------------------------------
alter table labs.billing_accounts enable row level security;
alter table labs.billing_accounts force row level security;
alter table labs.invoice_number_sequences enable row level security;
alter table labs.invoice_number_sequences force row level security;
alter table labs.invoices enable row level security;
alter table labs.invoices force row level security;
alter table labs.invoice_lines enable row level security;
alter table labs.invoice_lines force row level security;
alter table labs.usage_records enable row level security;
alter table labs.usage_records force row level security;
alter table labs.usage_allocations enable row level security;
alter table labs.usage_allocations force row level security;
alter table labs.invoice_payments enable row level security;
alter table labs.invoice_payments force row level security;

revoke all on labs.billing_accounts, labs.invoice_number_sequences, labs.invoices, labs.invoice_lines, labs.usage_records,
  labs.usage_allocations, labs.invoice_payments from public, anon, authenticated, app_system, app_retention;

grant select on labs.billing_accounts, labs.invoices, labs.invoice_lines, labs.invoice_payments, labs.usage_records,
  labs.usage_allocations, labs.invoice_number_sequences to authenticated, app_system, writer_labs;
grant insert, update on labs.billing_accounts, labs.invoices, labs.invoice_lines, labs.invoice_number_sequences to writer_labs;
grant delete on labs.invoice_lines to writer_labs;
grant insert on labs.usage_records, labs.usage_allocations, labs.invoice_payments to writer_labs;

create policy billing_accounts__select__tenant on labs.billing_accounts for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'billing:read')));
create policy billing_accounts__select__staff on labs.billing_accounts for select to authenticated
  using ((select app.staff_can('billing:read', lab_org_id)));
create policy billing_accounts__select__writer on labs.billing_accounts for select to writer_labs using (true);
create policy billing_accounts__insert__writer on labs.billing_accounts for insert to writer_labs with check (true);
create policy billing_accounts__update__writer on labs.billing_accounts for update to writer_labs using (true) with check (true);
create policy billing_accounts__select__system on labs.billing_accounts for select to app_system using (true);

create policy invoice_number_sequences__select__staff on labs.invoice_number_sequences for select to authenticated
  using ((select app.staff_can('billing:read')));
create policy invoice_number_sequences__select__writer on labs.invoice_number_sequences for select to writer_labs using (true);
create policy invoice_number_sequences__insert__writer on labs.invoice_number_sequences for insert to writer_labs with check (true);
create policy invoice_number_sequences__update__writer on labs.invoice_number_sequences for update to writer_labs using (true) with check (true);
create policy invoice_number_sequences__select__system on labs.invoice_number_sequences for select to app_system using (true);

create policy invoices__select__tenant on labs.invoices for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'billing:read')));
create policy invoices__select__staff on labs.invoices for select to authenticated
  using ((select app.staff_can('billing:read', lab_org_id)));
create policy invoices__select__writer on labs.invoices for select to writer_labs using (true);
create policy invoices__insert__writer on labs.invoices for insert to writer_labs with check (true);
create policy invoices__update__writer on labs.invoices for update to writer_labs using (true) with check (true);
create policy invoices__select__system on labs.invoices for select to app_system using (true);

create policy invoice_lines__select__tenant on labs.invoice_lines for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'billing:read')));
create policy invoice_lines__select__staff on labs.invoice_lines for select to authenticated
  using ((select app.staff_can('billing:read', lab_org_id)));
create policy invoice_lines__select__writer on labs.invoice_lines for select to writer_labs using (true);
create policy invoice_lines__insert__writer on labs.invoice_lines for insert to writer_labs with check (true);
create policy invoice_lines__update__writer on labs.invoice_lines for update to writer_labs using (true) with check (true);
create policy invoice_lines__delete__writer on labs.invoice_lines for delete to writer_labs using (true);
create policy invoice_lines__select__system on labs.invoice_lines for select to app_system using (true);

create policy invoice_payments__select__tenant on labs.invoice_payments for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'billing:read')));
create policy invoice_payments__select__staff on labs.invoice_payments for select to authenticated
  using ((select app.staff_can('billing:read', lab_org_id)));
create policy invoice_payments__select__writer on labs.invoice_payments for select to writer_labs using (true);
create policy invoice_payments__insert__writer on labs.invoice_payments for insert to writer_labs with check (true);
create policy invoice_payments__select__system on labs.invoice_payments for select to app_system using (true);

-- usage: staff only, no tenant policy (L16).
create policy usage_records__select__staff on labs.usage_records for select to authenticated
  using ((select app.staff_can('billing:read', lab_org_id)));
create policy usage_records__select__writer on labs.usage_records for select to writer_labs using (true);
create policy usage_records__insert__writer on labs.usage_records for insert to writer_labs with check (true);
create policy usage_records__select__system on labs.usage_records for select to app_system using (true);
create policy usage_allocations__select__staff on labs.usage_allocations for select to authenticated
  using ((select app.staff_can('billing:read', lab_org_id)));
create policy usage_allocations__select__writer on labs.usage_allocations for select to writer_labs using (true);
create policy usage_allocations__insert__writer on labs.usage_allocations for insert to writer_labs with check (true);
create policy usage_allocations__select__system on labs.usage_allocations for select to app_system using (true);

select platform.tag_columns('labs.billing_accounts', 'tenant:confidential', '{"billing_contact_emails":"pii:direct","id":"internal","lab_org_id":"internal"}');
select platform.tag_columns('labs.invoice_number_sequences', 'internal');
select platform.tag_columns('labs.invoices', 'tenant:confidential', '{"issued_by":"pii:indirect"}');
select platform.tag_columns('labs.invoice_lines', 'tenant:confidential');
select platform.tag_columns('labs.usage_records', 'tenant:confidential');
select platform.tag_columns('labs.usage_allocations', 'tenant:confidential');
select platform.tag_columns('labs.invoice_payments', 'tenant:confidential');

-- ---------------------------------------------------------------------------------------------------------
-- Public listing read model (13 §6.2 engagements__select__public "through the view labs.public_engagement_facts"):
-- listing facts only, never lab_org_id, project, rate card or the client name unless permitted (C13).
-- ---------------------------------------------------------------------------------------------------------
create view labs.public_engagement_facts with (security_invoker = true, security_barrier = true) as
  select e.id as engagement_id, l.id as listing_id, l.slug, l.status as listing_status, e.status as engagement_status,
         e.title, e.summary, e.brief_type_codes, e.rate_minor, e.rate_unit, e.currency, e.hours_per_week_min, e.hours_per_week_max,
         e.expected_length_days, e.expected_start_on, e.expected_end_on, e.time_zone, e.notice_days, e.monitoring_policy,
         e.proctoring_scope, e.sector_label, labs.public_client_name(e.id) as client_display_name, e.eligible_country_codes,
         e.work_authorisation_required, e.visa_sponsorship_offered,
         case when l.show_places_count then e.places_count end as places_count,
         e.closes_on, e.is_protected, e.protected_categories, l.description, l.contract_summary, l.is_indexable,
         l.published_at, l.closed_at, e.opened_at
    from labs.engagements e
    join labs.engagement_listings l on l.engagement_id = e.id
   where l.status in ('live','closed');

-- ---------------------------------------------------------------------------------------------------------
-- Reporting views (35 R-008, 34 §6.1: security invoker and barrier, row grain, app_system only, no practitioner ids)
-- ---------------------------------------------------------------------------------------------------------
create view labs.rv_engagements with (security_invoker = true, security_barrier = true) as
  select e.id as engagement_id, e.lab_org_id, e.project_id, e.status, e.sector_label, e.client_name_shown, e.rate_unit,
         e.notice_days, e.expected_length_days, e.is_protected, e.monitoring_policy, e.wind_down_billing,
         e.opened_at, e.closed_at, e.ended_at, e.updated_at as recorded_at
    from labs.engagements e;

create view labs.rv_standard_releases with (security_invoker = true, security_barrier = true) as
  select r.id as standard_release_id, r.lab_org_id, s.project_id, r.standard_id, r.standard_version_id, r.change_type,
         r.published_at, r.effective_at, r.grace_ends_at, r.min_grace_days_applied, r.requires_retraining, r.status,
         r.withdrawn_at, r.created_at as recorded_at
    from labs.standard_releases r
    join labs.standards s on s.id = r.standard_id and s.lab_org_id = r.lab_org_id;

create view labs.rv_invoices with (security_invoker = true, security_barrier = true) as
  select l.id as invoice_line_id, l.invoice_id, l.lab_org_id, l.project_id, l.engagement_id, l.line_type, l.amount_minor,
         l.currency, l.is_zero_cost, i.kind, i.status, i.period_start_on, i.period_end_on, i.issued_at, i.paid_at, i.voided_at,
         i.updated_at as recorded_at
    from labs.invoice_lines l
    join labs.invoices i on i.id = l.invoice_id and i.lab_org_id = l.lab_org_id;

revoke all on labs.public_engagement_facts, labs.rv_engagements, labs.rv_standard_releases, labs.rv_invoices
  from public, anon, authenticated;
grant select on labs.public_engagement_facts to anon, authenticated, app_system, writer_labs;
grant select on labs.rv_engagements, labs.rv_standard_releases, labs.rv_invoices to app_system;

select platform.apply_schema_ownership('labs');

revoke all on function labs.usage_records_guard(), labs.usage_allocations_guard(), labs.invoice_payments_guard(),
  labs.invoices_guard(), labs.invoice_lines_guard() from public;
