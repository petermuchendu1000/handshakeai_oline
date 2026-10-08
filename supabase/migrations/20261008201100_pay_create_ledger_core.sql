-- module: pay
-- class: expand
-- forward-fix: ledgers are never edited by a migration; a faulty rule is replaced by a later expand migration, and a wrong row is corrected by a reversal entry or a superseding line written by a command (17 §4.11).
--
-- M2, module 17 (ledger core), part 2 of 2: the double-entry pay journal (accounting periods, chart of
-- accounts, journal entries and postings, balance projection) with its one path in, `pay.post_journal_entry`
-- (balanced per currency, period open, non-negative practitioner liabilities, idempotent), backed by deferred
-- constraint triggers at commit; and the entitlement layer (pay cycles, append-only pay lines, line events
-- including `superseded`, the line-state projection, adjustments, wind-down calculations) with the C5 and C17
-- database controls; queries GetPayOwed and GetBriefPayStatus (35 R-070, R-114).
-- Sources: 17 §2.2.3, §2.2.7, §3.1, §3.13, §4.2, §4.11, §5.2, §6.2, §10.1; 00 §7.1, §8; 31 §8; 35 R-024, R-115.
--
-- Not created here (later milestones; plain uuid columns until then, FKs added by the migration that creates
-- the table): holds, pay_runs, payout_attempts, pay_disputes, provider_accounts (M7).
--
-- The posting function is owned by pay_owner (platform.apply_schema_ownership assigns every pay function to
-- the schema owner), which plays the role 17 §2.2.7 gives `pay_journal_owner`: writer_pay has EXECUTE on it
-- and no INSERT on the journal tables.

-- ---------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------

-- `YYYY-MM` (UTC) of an instant: the accounting period key (17 §2.2.7).
create function pay.period_key_of(p_at timestamptz) returns text
language sql immutable strict parallel safe set search_path = '' as $$
  select pg_catalog.lpad(extract(year from p_at at time zone 'UTC')::int::text, 4, '0') || '-'
      || pg_catalog.lpad(extract(month from p_at at time zone 'UTC')::int::text, 2, '0')
$$;

-- Chart of accounts (17 §2.2.7), reference data held as code: accounts are opened lazily per currency and
-- sub-ledger by the posting function, which copies every attribute from this chart.
create function pay.gl_chart()
returns table (code text, name text, account_class text, normal_side text, is_contra boolean,
               allow_negative boolean, subledger_type text, line_type text)
language sql immutable parallel safe set search_path = '' as $$
  select * from (values
    ('1010', 'bank_operating',          'asset',     'debit',  false, true,  'contracting_entity', null::text),
    ('1020', 'provider_balance',        'asset',     'debit',  false, false, 'provider_account',   null),
    ('1030', 'payouts_in_transit',      'asset',     'debit',  false, false, 'provider_account',   null),
    ('1040', 'funding_in_transit',      'asset',     'debit',  false, false, 'provider_account',   null),
    ('1090', 'fx_clearing',             'asset',     'debit',  false, true,  'none',               null),
    ('2010', 'payable_pending_review',  'liability', 'credit', false, false, 'practitioner',       null),
    ('2020', 'payable_accepted',        'liability', 'credit', false, false, 'practitioner',       null),
    ('2030', 'payable_held',            'liability', 'credit', false, false, 'practitioner',       null),
    ('2040', 'payable_in_payment',      'liability', 'credit', false, false, 'practitioner',       null),
    ('2900', 'suspense_unmatched',      'liability', 'credit', false, true,  'provider_account',   null),
    ('3010', 'pay_funding',             'equity',    'credit', false, true,  'contracting_entity', null),
    ('4200', 'fx_gain',                 'income',    'credit', false, true,  'none',               null),
    ('5010', 'pay_expense_brief_time',          'expense', 'debit', false, true, 'none', 'brief_time'),
    ('5011', 'pay_expense_brief_unit',          'expense', 'debit', false, true, 'none', 'brief_unit'),
    ('5012', 'pay_expense_overrun_top_up',      'expense', 'debit', false, true, 'none', 'overrun_top_up'),
    ('5020', 'pay_expense_qualification_time',  'expense', 'debit', false, true, 'none', 'qualification_time'),
    ('5030', 'pay_expense_training_time',       'expense', 'debit', false, true, 'none', 'training_time'),
    ('5040', 'pay_expense_calibration_time',    'expense', 'debit', false, true, 'none', 'calibration_time'),
    ('5050', 'pay_expense_review_time',         'expense', 'debit', false, true, 'none', 'review_time'),
    ('5060', 'pay_expense_screening_time',      'expense', 'debit', false, true, 'none', 'screening_time'),
    ('5065', 'pay_expense_standby_time',        'expense', 'debit', false, true, 'none', 'standby_time'),
    ('5066', 'pay_expense_outage_credit',       'expense', 'debit', false, true, 'none', 'outage_credit'),
    ('5067', 'pay_expense_fixed_unit',          'expense', 'debit', false, true, 'none', 'fixed_unit'),
    ('5070', 'pay_expense_protected_premium',   'expense', 'debit', false, true, 'none', 'protected_premium'),
    ('5080', 'pay_expense_wind_down',           'expense', 'debit', false, true, 'none', 'wind_down'),
    ('5090', 'pay_expense_late_credit',         'expense', 'debit', false, true, 'none', 'late_credit'),
    ('5091', 'pay_expense_referral_bonus',      'expense', 'debit', false, true, 'none', 'referral_bonus'),
    ('5095', 'pay_expense_adjustment_credit',   'expense', 'debit', false, true, 'none', 'adjustment_credit'),
    ('5100', 'payout_fees',             'expense',   'debit',  false, true,  'provider_account',   null),
    ('5200', 'fx_loss',                 'expense',   'debit',  false, true,  'none',               null),
    ('5900', 'pay_forfeited',           'expense',   'credit', true,  true,  'none',               null)
  ) as c(code, name, account_class, normal_side, is_contra, allow_negative, subledger_type, line_type)
$$;

-- ---------------------------------------------------------------------------------------
-- pay.accounting_periods (17 §2.2.7, §3.13)
-- ---------------------------------------------------------------------------------------
create table pay.accounting_periods (
  id uuid not null default app.uuid_v7(),
  period_key text not null,
  status text not null default 'open',
  closed_by uuid,
  close_dr_id uuid,
  export_file_id uuid,
  trial_balance_sha256 char(64),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_accounting_periods primary key (id),
  constraint uq_accounting_periods__period_key unique (period_key),
  constraint ck_accounting_periods__period_key check (period_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  constraint ck_accounting_periods__status check (status in ('open','closing','closed')),
  constraint ck_accounting_periods__closed check (status <> 'closed'
    or (closed_by is not null and close_dr_id is not null and trial_balance_sha256 is not null)),
  constraint ck_accounting_periods__trial_balance_sha256 check (trial_balance_sha256 is null or trial_balance_sha256 ~ '^[0-9a-f]{64}$')
);
comment on table pay.accounting_periods is 'class:mutable (closed is terminal); scope:staff; retention:pay_tax_records. 17 names period_key as the key: it is the unique natural key beside the uuid id (00 §3.1)';
comment on column pay.accounting_periods.closed_by is 'pii:indirect';
create trigger accounting_periods__set_audit_columns before insert or update on pay.accounting_periods
  for each row execute function platform.set_audit_columns();

create function pay.accounting_periods_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'PAY.PERIOD_IMMUTABLE: accounting periods are never deleted' using errcode = 'restrict_violation';
  end if;
  if new.period_key <> old.period_key then
    raise exception 'PAY.PERIOD_IMMUTABLE: period_key never changes' using errcode = 'restrict_violation';
  end if;
  if old.status = 'closed' then
    raise exception 'PAY.PERIOD_CLOSED: period % is closed' , old.period_key using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('open','closing'), ('closing','open'), ('closing','closed')) then
    raise exception 'PAY.PERIOD_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger accounting_periods__guard before update or delete on pay.accounting_periods
  for each row execute function pay.accounting_periods_guard();
create trigger accounting_periods__no_truncate before truncate on pay.accounting_periods
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- pay.gl_accounts (chart and sub-ledger accounts; append + status only)
-- ---------------------------------------------------------------------------------------
create table pay.gl_accounts (
  id uuid not null default app.uuid_v7(),
  code text not null,
  name text not null,
  account_class text not null,
  normal_side text not null,
  is_contra boolean not null default false,
  allow_negative boolean not null,
  subledger_type text not null,
  practitioner_id uuid,
  provider_account_id uuid,
  contracting_entity_id uuid,
  currency char(3) not null,
  status text not null default 'open',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_gl_accounts primary key (id),
  constraint fk_gl_accounts__contracting_entity_id foreign key (contracting_entity_id) references pay.contracting_entities (id),
  constraint ck_gl_accounts__code check (code ~ '^[0-9]{4}$'),
  constraint ck_gl_accounts__account_class check (account_class in ('asset','liability','equity','income','expense')),
  constraint ck_gl_accounts__normal_side check (normal_side in ('debit','credit')),
  constraint ck_gl_accounts__subledger_type check (subledger_type in ('none','practitioner','provider_account','contracting_entity')),
  constraint ck_gl_accounts__practitioner check ((subledger_type = 'practitioner') = (practitioner_id is not null)),
  constraint ck_gl_accounts__provider_account check ((subledger_type = 'provider_account') = (provider_account_id is not null)),
  constraint ck_gl_accounts__contracting_entity check ((subledger_type = 'contracting_entity') = (contracting_entity_id is not null)),
  constraint ck_gl_accounts__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_gl_accounts__status check (status in ('open','closed'))
);
create unique index uq_gl_accounts__key on pay.gl_accounts (code, currency,
  coalesce(practitioner_id, provider_account_id, contracting_entity_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index ix_gl_accounts__practitioner_id on pay.gl_accounts (practitioner_id) where practitioner_id is not null;
comment on table pay.gl_accounts is 'class:mutable_reference (append + status only); scope:staff (practitioners read their own sub-ledger accounts); retention:pay_tax_records. provider_account_id references pay.provider_accounts once M7 creates it';
comment on column pay.gl_accounts.practitioner_id is 'pii:indirect';
create trigger gl_accounts__set_audit_columns before insert or update on pay.gl_accounts
  for each row execute function platform.set_audit_columns();

-- Accounts carry exactly the chart's attributes; afterwards only status moves (open -> closed at zero).
create function pay.gl_accounts_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  c record;
  v_balance bigint;
begin
  if tg_op = 'DELETE' then
    raise exception 'APPEND_ONLY_VIOLATION: DELETE on pay.gl_accounts is not allowed' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    select * into c from pay.gl_chart() g where g.code = new.code;
    if not found then
      raise exception 'PAY.ACCOUNT_INVALID: % is not in the chart of accounts', new.code using errcode = 'P0001';
    end if;
    if (new.name, new.account_class, new.normal_side, new.is_contra, new.allow_negative, new.subledger_type)
       is distinct from (c.name, c.account_class, c.normal_side, c.is_contra, c.allow_negative, c.subledger_type) then
      raise exception 'PAY.ACCOUNT_INVALID: % does not match the chart of accounts', new.code using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.id, new.code, new.name, new.account_class, new.normal_side, new.is_contra, new.allow_negative, new.subledger_type,
      new.practitioner_id, new.provider_account_id, new.contracting_entity_id, new.currency)
     is distinct from
     (old.id, old.code, old.name, old.account_class, old.normal_side, old.is_contra, old.allow_negative, old.subledger_type,
      old.practitioner_id, old.provider_account_id, old.contracting_entity_id, old.currency) then
    raise exception 'APPEND_ONLY_VIOLATION: only status may change on pay.gl_accounts' using errcode = 'restrict_violation';
  end if;
  if old.status = 'closed' and new.status <> 'closed' then
    raise exception 'PAY.ACCOUNT_CLOSED: a closed account stays closed' using errcode = 'P0001';
  end if;
  if old.status = 'open' and new.status = 'closed' then
    select b.balance_minor into v_balance from pay.gl_account_balances b where b.gl_account_id = old.id;
    if coalesce(v_balance, 0) <> 0 then
      raise exception 'PAY.ACCOUNT_NOT_ZERO: an account closes only at zero balance' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger gl_accounts__guard before insert or update or delete on pay.gl_accounts
  for each row execute function pay.gl_accounts_guard();
create trigger gl_accounts__no_truncate before truncate on pay.gl_accounts
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- Pay cycles (D-25)
-- ---------------------------------------------------------------------------------------
create table pay.pay_cycles (
  id uuid not null default app.uuid_v7(),
  cadence text not null,
  period_start_at timestamptz not null,
  cutoff_at timestamptz not null,
  scheduled_pay_on date not null,
  send_not_before_at timestamptz not null,
  schedule_parameter_version_id uuid not null,
  status text not null default 'open',
  closed_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_pay_cycles primary key (id),
  constraint uq_pay_cycles__pay_on unique (scheduled_pay_on),
  constraint ck_pay_cycles__cadence check (cadence in ('weekly','biweekly')),
  constraint ck_pay_cycles__cutoff_at check (cutoff_at > period_start_at),
  constraint ck_pay_cycles__status check (status in ('open','closed','paid')),
  constraint ck_pay_cycles__closed_at check (status = 'open' or closed_at is not null),
  constraint ck_pay_cycles__paid_at check (status <> 'paid' or paid_at is not null),
  constraint ex_pay_cycles__no_overlap exclude using gist (tstzrange(period_start_at, cutoff_at, '[)') with &&)
);
create unique index uq_pay_cycles__one_open on pay.pay_cycles ((true)) where status = 'open';
comment on table pay.pay_cycles is 'class:mutable; scope:public (schedule only); retention:pay_tax_records. scheduled_pay_on is a civil date in pay.reference_time_zone (default UTC)';
create trigger pay_cycles__set_audit_columns before insert or update on pay.pay_cycles
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------
-- Pay lines (append-only) and the journal (append-only, one path in)
-- ---------------------------------------------------------------------------------------
create table pay.pay_lines (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  line_type text not null,
  direction text not null,
  source_type text not null,
  source_id uuid not null,
  revision int not null default 0,
  corrects_line_id uuid,
  cycle_id uuid not null,
  work_date_on date not null,
  placement_id uuid,
  engagement_id uuid,
  project_id uuid,
  lab_org_id uuid,
  brief_id uuid,
  field_id uuid,
  level text,
  rate_source text not null,
  rate_card_id uuid,
  rate_method_version_id uuid not null,
  rate_minor bigint,
  rate_unit text,
  logged_seconds int,
  paid_seconds int,
  cap_seconds int,
  estimate_min_seconds int,
  estimate_max_seconds int,
  units int,
  premium_bps int,
  base_line_id uuid,
  amount_minor bigint not null,
  currency char(3) not null,
  billable_class text not null,
  explanation_code text,
  decision_record_id uuid,
  fraud_finding_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_pay_lines primary key (id),
  constraint fk_pay_lines__corrects_line_id foreign key (corrects_line_id) references pay.pay_lines (id),
  constraint fk_pay_lines__cycle_id foreign key (cycle_id) references pay.pay_cycles (id),
  constraint fk_pay_lines__rate_card_id foreign key (rate_card_id) references pay.rate_cards (id),
  constraint fk_pay_lines__rate_method_version_id foreign key (rate_method_version_id) references pay.rate_method_versions (id),
  constraint fk_pay_lines__base_line_id foreign key (base_line_id) references pay.pay_lines (id),
  constraint ck_pay_lines__line_type check (line_type in ('brief_time','brief_unit','overrun_top_up','qualification_time',
    'training_time','calibration_time','review_time','screening_time','standby_time','outage_credit','fixed_unit',
    'protected_premium','wind_down','late_credit','referral_bonus','adjustment_credit','adjustment_debit')),
  constraint ck_pay_lines__direction check (direction in ('credit','debit') and ((direction = 'debit') = (line_type = 'adjustment_debit'))),
  constraint ck_pay_lines__source_type check (source_type in ('work_session','brief','calibration_round','training_module','review',
    'ending_notice','referral','late_compensation','adjustment','hold_release','background_check','reference_letter',
    'welfare_referral','contribution')),
  constraint ck_pay_lines__revision check (revision >= 0 and ((revision = 0) = (corrects_line_id is null))),
  constraint ck_pay_lines__level check (level is null or level in ('practitioner','senior_practitioner','referee','standards_author','panel_lead')),
  constraint ck_pay_lines__rate_source check (rate_source in ('placement_locked','rate_card','fixed_amount','formula')),
  constraint ck_pay_lines__placement check (rate_source <> 'placement_locked' or placement_id is not null),
  constraint ck_pay_lines__rate_minor check (rate_minor is null or rate_minor > 0),
  constraint ck_pay_lines__rate_unit check (rate_unit is null or rate_unit in ('hour','brief','item','review','module','unit')),
  constraint ck_pay_lines__seconds check ((logged_seconds is null or logged_seconds >= 0)
    and (paid_seconds is null or (paid_seconds >= 0 and (logged_seconds is null or paid_seconds <= logged_seconds)))),
  constraint ck_pay_lines__cap_seconds check (cap_seconds is null or paid_seconds is null or paid_seconds <= cap_seconds),
  constraint ck_pay_lines__units check (units is null or units > 0),
  constraint ck_pay_lines__premium_bps check (premium_bps is null or premium_bps > 0),
  constraint ck_pay_lines__amount_minor check (amount_minor >= 0),
  constraint ck_pay_lines__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_pay_lines__billable_class check (billable_class in ('billable','non_billable','billed_at_cost','absorbed')),
  -- 00 §7.1 integer rounding, enforced in the database (17 §2.2.3).
  constraint ck_pay_lines__hourly_amount check (rate_unit is distinct from 'hour'
    or line_type in ('wind_down','overrun_top_up','protected_premium')
    or (rate_minor is not null and paid_seconds is not null and amount_minor = (rate_minor * paid_seconds + 1800) / 3600)),
  -- C5, X3: a debit exists only with a human fraud finding and its Decision Record.
  constraint ck_pay_lines__debit_needs_fraud check (line_type <> 'adjustment_debit'
    or (fraud_finding_id is not null and decision_record_id is not null)),
  constraint ck_pay_lines__decision_record check (line_type not in ('adjustment_credit','adjustment_debit','wind_down')
    or decision_record_id is not null)
);
create unique index uq_pay_lines__source on pay.pay_lines (source_type, source_id, line_type, revision);
create index ix_pay_lines__practitioner_cycle on pay.pay_lines (practitioner_id, cycle_id);
create index ix_pay_lines__lab_project on pay.pay_lines (lab_org_id, project_id, work_date_on) where lab_org_id is not null;
create index ix_pay_lines__corrects on pay.pay_lines (corrects_line_id);
create index ix_pay_lines__brief_id on pay.pay_lines (brief_id) where brief_id is not null;
comment on table pay.pay_lines is 'class:append_only; scope:practitioner-private; retention:pay_tax_records. lab_org_id is a billing attribute, not a tenant key: labs never read pay tables (17 §6.1)';
comment on column pay.pay_lines.practitioner_id is 'pii:indirect';

create table pay.journal_entries (
  id uuid not null default app.uuid_v7(),
  entry_type text not null,
  effective_at timestamptz not null,
  period_key text not null,
  corrects_period_key text,
  source_type text not null,
  source_id uuid not null,
  reverses_entry_id uuid,
  decision_record_id uuid,
  idempotency_key text not null,
  description_code text not null,
  posting_count int not null,
  row_sha256 char(64) not null,
  prev_sha256 char(64),
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_journal_entries primary key (id),
  constraint uq_journal_entries__idem unique (idempotency_key),
  constraint uq_journal_entries__reverses unique (reverses_entry_id),
  constraint fk_journal_entries__period_key foreign key (period_key) references pay.accounting_periods (period_key),
  constraint fk_journal_entries__corrects_period_key foreign key (corrects_period_key) references pay.accounting_periods (period_key),
  constraint fk_journal_entries__reverses_entry_id foreign key (reverses_entry_id) references pay.journal_entries (id),
  constraint ck_journal_entries__entry_type check (entry_type in ('accrual','acceptance','hold','release','inclusion','payout_sent',
    'payout_settled','payout_failed','payout_returned','forfeiture','reversal','fee','funding','fx_conversion','correction')),
  constraint ck_journal_entries__period_key check (period_key = pay.period_key_of(effective_at)),
  constraint ck_journal_entries__source_type check (source_type in ('pay_line_event','payout_attempt_event','provider_report_line',
    'reconciliation_exception','manual')),
  -- A reversal of one entry names it; a supersession's `reversal` entry reverses a line's position, which may
  -- span several entries, so it names none (17 §2.2.7 posting rules, §4.11).
  constraint ck_journal_entries__reversal check (reverses_entry_id is null or entry_type = 'reversal'),
  constraint ck_journal_entries__decision_record check (decision_record_id is not null
    or (entry_type not in ('forfeiture','correction') and source_type <> 'manual')),
  constraint ck_journal_entries__idempotency_key check (char_length(idempotency_key) between 1 and 200),
  constraint ck_journal_entries__description_code check (description_code ~ '^[a-z][a-z0-9_.]{1,99}$'),
  constraint ck_journal_entries__posting_count check (posting_count >= 2),
  constraint ck_journal_entries__hashes check (row_sha256 ~ '^[0-9a-f]{64}$' and (prev_sha256 is null or prev_sha256 ~ '^[0-9a-f]{64}$'))
);
create index ix_journal_entries__source on pay.journal_entries (source_type, source_id);
create index ix_journal_entries__period on pay.journal_entries (period_key, effective_at);
comment on table pay.journal_entries is 'class:append_only; scope:staff; retention:pay_tax_records. row_sha256 = sha256 of the RFC 8785 canonical entry + postings (17 §2.2.7 rule 8); prev_sha256 daily chain in v1 (35 R-115(a))';

create table pay.journal_postings (
  id uuid not null default app.uuid_v7(),
  journal_entry_id uuid not null,
  line_no int not null,
  gl_account_id uuid not null,
  direction text not null,
  amount_minor bigint not null,
  currency char(3) not null,
  pay_line_id uuid,
  practitioner_id uuid,
  payout_attempt_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_journal_postings primary key (id),
  constraint fk_journal_postings__journal_entry_id foreign key (journal_entry_id) references pay.journal_entries (id),
  constraint fk_journal_postings__gl_account_id foreign key (gl_account_id) references pay.gl_accounts (id),
  constraint fk_journal_postings__pay_line_id foreign key (pay_line_id) references pay.pay_lines (id),
  constraint uq_journal_postings__entry_line_no unique (journal_entry_id, line_no),
  constraint ck_journal_postings__line_no check (line_no >= 1),
  constraint ck_journal_postings__direction check (direction in ('debit','credit')),
  constraint ck_journal_postings__amount_minor check (amount_minor > 0),
  constraint ck_journal_postings__currency check (currency ~ '^[A-Z]{3}$')
);
create index ix_journal_postings__account on pay.journal_postings (gl_account_id, journal_entry_id);
create index ix_journal_postings__line on pay.journal_postings (pay_line_id);
create index ix_journal_postings__practitioner on pay.journal_postings (practitioner_id, currency);
comment on table pay.journal_postings is 'class:append_only; scope:staff; retention:pay_tax_records. payout_attempt_id references pay.payout_attempts once M7 creates it';
comment on column pay.journal_postings.practitioner_id is 'pii:indirect';

create table pay.gl_account_balances (
  id uuid not null default app.uuid_v7(),
  gl_account_id uuid not null,
  debit_total_minor bigint not null default 0,
  credit_total_minor bigint not null default 0,
  balance_minor bigint not null default 0,
  last_journal_entry_id uuid,
  updated_at timestamptz not null default now(),
  constraint pk_gl_account_balances primary key (id),
  constraint uq_gl_account_balances__gl_account_id unique (gl_account_id),
  constraint fk_gl_account_balances__gl_account_id foreign key (gl_account_id) references pay.gl_accounts (id),
  constraint fk_gl_account_balances__last_journal_entry_id foreign key (last_journal_entry_id) references pay.journal_entries (id),
  constraint ck_gl_account_balances__totals check (debit_total_minor >= 0 and credit_total_minor >= 0)
);
comment on table pay.gl_account_balances is 'class:projection (updated by pay.post_journal_entry; rebuilt and compared by pay.rebuild_projections); scope:staff, practitioners read their own sub-ledger balances';

-- Balance projection guard: the fold is consistent and no allow_negative = false account is below zero
-- (PAY-I3). The posting function checks first and raises with the domain code; this is the backstop.
create function pay.gl_account_balances_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  a pay.gl_accounts;
begin
  select * into a from pay.gl_accounts g where g.id = new.gl_account_id;
  if new.balance_minor <> (case when a.normal_side = 'debit' then new.debit_total_minor - new.credit_total_minor
                                else new.credit_total_minor - new.debit_total_minor end) then
    raise exception 'PAY.BALANCE_PROJECTION_INCONSISTENT: account %', a.code using errcode = 'P0001';
  end if;
  if not a.allow_negative and new.balance_minor < 0 then
    raise exception 'PAY.BALANCE_WOULD_GO_NEGATIVE: account % (%) would be %', a.code, a.currency, new.balance_minor
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger gl_account_balances__guard before insert or update on pay.gl_account_balances
  for each row execute function pay.gl_account_balances_guard();

-- Commit-time backstop (17 §2.2.7, §4.2 item 3, PAY-I2): every entry has posting_count >= 2 postings, each in
-- its account's currency, and per currency debits equal credits. Deferred, so a bypass of the posting
-- function fails at commit. (17 says "per statement"; Postgres constraint triggers are row-level only, so it
-- runs per inserted row and re-checks that row's entry.)
create function pay.assert_journal_entry_balanced(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
  v_expected int;
begin
  select e.posting_count into v_expected from pay.journal_entries e where e.id = p_entry_id;
  select count(*)::int into v_count from pay.journal_postings p where p.journal_entry_id = p_entry_id;
  if v_expected is null or v_count < 2 or v_count <> v_expected then
    raise exception 'PAY.JOURNAL_UNBALANCED: entry % has % postings, header says %', p_entry_id, v_count, v_expected
      using errcode = 'P0001';
  end if;
  if exists (select 1 from pay.journal_postings p join pay.gl_accounts a on a.id = p.gl_account_id
              where p.journal_entry_id = p_entry_id and p.currency <> a.currency) then
    raise exception 'PAY.ACCOUNT_CURRENCY_MISMATCH: entry %', p_entry_id using errcode = 'P0001';
  end if;
  if exists (select 1 from pay.journal_postings p
              where p.journal_entry_id = p_entry_id
              group by p.currency
             having sum(case when p.direction = 'debit' then p.amount_minor else 0 end)
                 <> sum(case when p.direction = 'credit' then p.amount_minor else 0 end)) then
    raise exception 'PAY.JOURNAL_UNBALANCED: entry % does not balance per currency', p_entry_id using errcode = 'P0001';
  end if;
end;
$$;

create function pay.journal_postings_balanced()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pay.assert_journal_entry_balanced(new.journal_entry_id);
  return null;
end;
$$;

create function pay.journal_entries_have_postings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pay.assert_journal_entry_balanced(new.id);
  return null;
end;
$$;

create constraint trigger journal_postings__balanced
  after insert on pay.journal_postings
  deferrable initially deferred
  for each row execute function pay.journal_postings_balanced();
create constraint trigger journal_entries__balanced
  after insert on pay.journal_entries
  deferrable initially deferred
  for each row execute function pay.journal_entries_have_postings();

-- ---------------------------------------------------------------------------------------
-- pay.post_journal_entry: the one path into the journal (17 §2.2.7 rule 3, §4.2; 31 §8.2 M5)
--   p_entry    { entryType, effectiveAt, correctsPeriodKey, sourceType, sourceId, reversesEntryId,
--                decisionRecordId, idempotencyKey, descriptionCode }
--   p_postings [{ glAccountId | account: { code, currency, practitionerId, providerAccountId,
--                 contractingEntityId }, direction, amountMinor, currency, payLineId, payoutAttemptId }]
-- Validates balance per currency, account currency and status, period status, the reversal mirror, the
-- 5900 rule (fraud-finding DR), idempotency; locks balance rows in gl_account_id order; refuses any
-- allow_negative = false account going below zero; writes entry, postings, balances and row_sha256.
-- ---------------------------------------------------------------------------------------
create function pay.post_journal_entry(p_entry jsonb, p_postings jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing uuid;
  v_entry_id uuid := app.uuid_v7();
  v_effective timestamptz := coalesce(nullif(p_entry ->> 'effectiveAt', '')::timestamptz, pg_catalog.now());
  v_period text := pay.period_key_of(v_effective);
  v_period_status text;
  v_corrects text := nullif(p_entry ->> 'correctsPeriodKey', '');
  v_entry_type text := p_entry ->> 'entryType';
  v_reverses uuid := nullif(p_entry ->> 'reversesEntryId', '')::uuid;
  v_target pay.journal_entries;
  v_dr uuid := nullif(p_entry ->> 'decisionRecordId', '')::uuid;
  v_idem text := p_entry ->> 'idempotencyKey';
  v_n int;
  v_p jsonb;
  v_i int := 0;
  v_acc pay.gl_accounts;
  v_chart record;
  v_spec jsonb;
  v_amount bigint;
  v_currency text;
  v_rows jsonb := '[]'::jsonb;
  r record;
  v_canonical jsonb;
begin
  if v_idem is null or v_idem = '' then
    raise exception 'PAY.IDEMPOTENCY_KEY_REQUIRED' using errcode = 'P0001';
  end if;
  select e.id into v_existing from pay.journal_entries e where e.idempotency_key = v_idem;
  if found then
    return v_existing;
  end if;

  if pg_catalog.jsonb_typeof(p_postings) is distinct from 'array' then
    raise exception 'PAY.JOURNAL_UNBALANCED: postings must be an array' using errcode = 'P0001';
  end if;
  v_n := pg_catalog.jsonb_array_length(p_postings);
  if v_n < 2 then
    raise exception 'PAY.JOURNAL_UNBALANCED: an entry needs at least two postings' using errcode = 'P0001';
  end if;

  -- Period: effective_at in an open period; a correction of a closed period names it (rule 6).
  select ap.status into v_period_status from pay.accounting_periods ap where ap.period_key = v_period;
  if v_period_status is null then
    raise exception 'PAY.PERIOD_NOT_OPEN: no accounting period % is open', v_period using errcode = 'P0001';
  elsif v_period_status <> 'open' then
    raise exception 'PAY.PERIOD_CLOSED: period % is %; correct it in the current period with correctsPeriodKey', v_period, v_period_status
      using errcode = 'P0001';
  end if;
  if v_corrects is not null and not exists (select 1 from pay.accounting_periods ap where ap.period_key = v_corrects and ap.status = 'closed') then
    raise exception 'PAY.CORRECTS_PERIOD_INVALID: % is not a closed period', v_corrects using errcode = 'P0001';
  end if;

  -- Resolve (or lazily open) each account and normalise the postings.
  for v_p in select * from pg_catalog.jsonb_array_elements(p_postings) loop
    v_i := v_i + 1;
    v_amount := (v_p ->> 'amountMinor')::bigint;
    v_currency := v_p ->> 'currency';
    if v_amount is null or v_amount <= 0 or v_p ->> 'direction' not in ('debit', 'credit') or v_currency !~ '^[A-Z]{3}$' then
      raise exception 'PAY.JOURNAL_UNBALANCED: posting % needs a positive amount, a side and a currency', v_i using errcode = 'P0001';
    end if;
    if v_p ? 'glAccountId' then
      select * into v_acc from pay.gl_accounts a where a.id = (v_p ->> 'glAccountId')::uuid;
      if not found then
        raise exception 'PAY.ACCOUNT_INVALID: posting %', v_i using errcode = 'P0001';
      end if;
    else
      v_spec := v_p -> 'account';
      select * into v_chart from pay.gl_chart() g where g.code = v_spec ->> 'code';
      if not found then
        raise exception 'PAY.ACCOUNT_INVALID: % is not in the chart of accounts', v_spec ->> 'code' using errcode = 'P0001';
      end if;
      select * into v_acc from pay.gl_accounts a
       where a.code = v_chart.code and a.currency = coalesce(v_spec ->> 'currency', v_currency)
         and a.practitioner_id is not distinct from nullif(v_spec ->> 'practitionerId', '')::uuid
         and a.provider_account_id is not distinct from nullif(v_spec ->> 'providerAccountId', '')::uuid
         and a.contracting_entity_id is not distinct from nullif(v_spec ->> 'contractingEntityId', '')::uuid;
      if not found then
        insert into pay.gl_accounts (code, name, account_class, normal_side, is_contra, allow_negative, subledger_type,
                                     practitioner_id, provider_account_id, contracting_entity_id, currency)
        values (v_chart.code, v_chart.name, v_chart.account_class, v_chart.normal_side, v_chart.is_contra, v_chart.allow_negative,
                v_chart.subledger_type, nullif(v_spec ->> 'practitionerId', '')::uuid,
                nullif(v_spec ->> 'providerAccountId', '')::uuid, nullif(v_spec ->> 'contractingEntityId', '')::uuid,
                coalesce(v_spec ->> 'currency', v_currency))
        on conflict do nothing;
        select * into v_acc from pay.gl_accounts a
         where a.code = v_chart.code and a.currency = coalesce(v_spec ->> 'currency', v_currency)
           and a.practitioner_id is not distinct from nullif(v_spec ->> 'practitionerId', '')::uuid
           and a.provider_account_id is not distinct from nullif(v_spec ->> 'providerAccountId', '')::uuid
           and a.contracting_entity_id is not distinct from nullif(v_spec ->> 'contractingEntityId', '')::uuid;
      end if;
    end if;
    if v_acc.currency <> v_currency then
      raise exception 'PAY.ACCOUNT_CURRENCY_MISMATCH: posting % is % on a % account', v_i, v_currency, v_acc.currency using errcode = 'P0001';
    end if;
    if v_acc.status <> 'open' then
      raise exception 'PAY.ACCOUNT_CLOSED: account % (%)', v_acc.code, v_acc.currency using errcode = 'P0001';
    end if;
    if v_acc.code = '5900' and (v_dr is null or v_entry_type not in ('forfeiture', 'inclusion', 'reversal')) then
      raise exception 'PAY.FORFEIT_REQUIRES_FRAUD_FINDING: only entries carrying a fraud-finding DR post to 5900' using errcode = 'P0001';
    end if;
    v_rows := v_rows || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'line_no', v_i, 'gl_account_id', v_acc.id, 'direction', v_p ->> 'direction', 'amount_minor', v_amount::text,
      'currency', v_currency, 'pay_line_id', nullif(v_p ->> 'payLineId', ''), 'practitioner_id', v_acc.practitioner_id,
      'payout_attempt_id', nullif(v_p ->> 'payoutAttemptId', ''), 'normal_side', v_acc.normal_side));
  end loop;

  -- Balanced per currency (rule 1).
  if exists (select 1 from pg_catalog.jsonb_array_elements(v_rows) x
              group by x ->> 'currency'
             having sum(case when x ->> 'direction' = 'debit' then (x ->> 'amount_minor')::bigint else 0 end)
                 <> sum(case when x ->> 'direction' = 'credit' then (x ->> 'amount_minor')::bigint else 0 end)) then
    raise exception 'PAY.JOURNAL_UNBALANCED: debits and credits differ in a currency' using errcode = 'P0001';
  end if;

  -- Reversal: the exact mirror of an entry that is not itself a reversal and is reversed at most once (rule 5).
  if v_reverses is not null then
    select * into v_target from pay.journal_entries e where e.id = v_reverses;
    if not found then
      raise exception 'PAY.REVERSAL_TARGET_INVALID: entry % not found', v_reverses using errcode = 'P0001';
    end if;
    if v_target.reverses_entry_id is not null then
      raise exception 'PAY.REVERSAL_NOT_REVERSIBLE: a reversal is never reversed; post the correct entry fresh' using errcode = 'P0001';
    end if;
    if exists (select 1 from pay.journal_entries e where e.reverses_entry_id = v_reverses) then
      raise exception 'PAY.ENTRY_ALREADY_REVERSED: entry %', v_reverses using errcode = 'P0001';
    end if;
    if exists (
         (select p.gl_account_id::text, case p.direction when 'debit' then 'credit' else 'debit' end, p.amount_minor::text, p.currency::text
            from pay.journal_postings p where p.journal_entry_id = v_reverses
          except all
          select x ->> 'gl_account_id', x ->> 'direction', x ->> 'amount_minor', x ->> 'currency'
            from pg_catalog.jsonb_array_elements(v_rows) x)
         union all
         (select x ->> 'gl_account_id', x ->> 'direction', x ->> 'amount_minor', x ->> 'currency'
            from pg_catalog.jsonb_array_elements(v_rows) x
          except all
          select p.gl_account_id::text, case p.direction when 'debit' then 'credit' else 'debit' end, p.amount_minor::text, p.currency::text
            from pay.journal_postings p where p.journal_entry_id = v_reverses)) then
      raise exception 'PAY.REVERSAL_NOT_MIRROR: a reversal posts the mirror image of its target' using errcode = 'P0001';
    end if;
  end if;

  -- Lock balance rows in gl_account_id order (deadlock-free), then apply and check each delta (rules 3, 7).
  insert into pay.gl_account_balances (gl_account_id)
  select distinct (x ->> 'gl_account_id')::uuid from pg_catalog.jsonb_array_elements(v_rows) x
  on conflict (gl_account_id) do nothing;
  perform 1 from pay.gl_account_balances b
   where b.gl_account_id in (select distinct (x ->> 'gl_account_id')::uuid from pg_catalog.jsonb_array_elements(v_rows) x)
   order by b.gl_account_id
   for update;

  -- Entry first (postings reference it), hash over the canonical entry + postings.
  v_canonical := pg_catalog.jsonb_build_object(
    'id', v_entry_id, 'entry_type', v_entry_type, 'effective_at', pg_catalog.to_char(v_effective at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'period_key', v_period, 'corrects_period_key', v_corrects, 'source_type', p_entry ->> 'sourceType',
    'source_id', p_entry ->> 'sourceId', 'reverses_entry_id', v_reverses, 'decision_record_id', v_dr,
    'idempotency_key', v_idem, 'description_code', p_entry ->> 'descriptionCode',
    'postings', (select pg_catalog.jsonb_agg(x - 'normal_side' order by (x ->> 'line_no')::int) from pg_catalog.jsonb_array_elements(v_rows) x));
  insert into pay.journal_entries (id, entry_type, effective_at, period_key, corrects_period_key, source_type, source_id,
                                   reverses_entry_id, decision_record_id, idempotency_key, description_code, posting_count,
                                   row_sha256, recorded_by)
  values (v_entry_id, v_entry_type, v_effective, v_period, v_corrects, p_entry ->> 'sourceType', (p_entry ->> 'sourceId')::uuid,
          v_reverses, v_dr, v_idem, p_entry ->> 'descriptionCode', v_n,
          standing.sha256_hex(standing.jcs(v_canonical)), app.uid());

  insert into pay.journal_postings (journal_entry_id, line_no, gl_account_id, direction, amount_minor, currency,
                                    pay_line_id, practitioner_id, payout_attempt_id, recorded_by)
  select v_entry_id, (x ->> 'line_no')::int, (x ->> 'gl_account_id')::uuid, x ->> 'direction', (x ->> 'amount_minor')::bigint,
         x ->> 'currency', nullif(x ->> 'pay_line_id', '')::uuid, nullif(x ->> 'practitioner_id', '')::uuid,
         nullif(x ->> 'payout_attempt_id', '')::uuid, app.uid()
    from pg_catalog.jsonb_array_elements(v_rows) x;

  for r in
    select (x ->> 'gl_account_id')::uuid as gl_account_id,
           sum(case when x ->> 'direction' = 'debit' then (x ->> 'amount_minor')::bigint else 0 end) as d,
           sum(case when x ->> 'direction' = 'credit' then (x ->> 'amount_minor')::bigint else 0 end) as c,
           min(x ->> 'normal_side') as normal_side
      from pg_catalog.jsonb_array_elements(v_rows) x
     group by 1
     order by 1
  loop
    update pay.gl_account_balances b
       set debit_total_minor = b.debit_total_minor + r.d,
           credit_total_minor = b.credit_total_minor + r.c,
           balance_minor = case when r.normal_side = 'debit'
                                then (b.debit_total_minor + r.d) - (b.credit_total_minor + r.c)
                                else (b.credit_total_minor + r.c) - (b.debit_total_minor + r.d) end,
           last_journal_entry_id = v_entry_id,
           updated_at = pg_catalog.now()
     where b.gl_account_id = r.gl_account_id;
  end loop;

  return v_entry_id;
end;
$$;
comment on function pay.post_journal_entry(jsonb, jsonb) is 'The one path into the pay journal (17 §2.2.7 rule 3, §4.2): balanced, period open, non-negative practitioner liabilities, idempotent.';

-- Corrections by reversal (17 §2.2.7 rule 5, §4.11 item 2): posts the mirror image of an entry.
create function pay.reverse_journal_entry(p_entry_id uuid, p_idempotency_key text, p_decision_record_id uuid,
                                          p_description_code text default 'journal.reversal', p_effective_at timestamptz default now())
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target pay.journal_entries;
  v_postings jsonb;
begin
  select * into v_target from pay.journal_entries e where e.id = p_entry_id;
  if not found then
    raise exception 'PAY.REVERSAL_TARGET_INVALID: entry % not found', p_entry_id using errcode = 'P0001';
  end if;
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'glAccountId', p.gl_account_id, 'direction', case p.direction when 'debit' then 'credit' else 'debit' end,
           'amountMinor', p.amount_minor::text, 'currency', p.currency, 'payLineId', p.pay_line_id,
           'payoutAttemptId', p.payout_attempt_id) order by p.line_no)
    into v_postings
    from pay.journal_postings p where p.journal_entry_id = p_entry_id;
  return pay.post_journal_entry(pg_catalog.jsonb_build_object(
           'entryType', 'reversal', 'effectiveAt', p_effective_at,
           'correctsPeriodKey', case when exists (select 1 from pay.accounting_periods ap
                                                   where ap.period_key = v_target.period_key and ap.status = 'closed')
                                     then v_target.period_key end,
           'sourceType', v_target.source_type, 'sourceId', v_target.source_id, 'reversesEntryId', p_entry_id,
           'decisionRecordId', p_decision_record_id, 'idempotencyKey', p_idempotency_key, 'descriptionCode', p_description_code),
         v_postings);
end;
$$;
comment on function pay.reverse_journal_entry(uuid, text, uuid, text, timestamptz) is 'ReverseJournalEntry (17 §2.2.7 rule 5): posts the mirror image; an entry is reversed at most once and a reversal is never reversed.';

create trigger journal_entries__append_only before update or delete on pay.journal_entries
  for each row execute function platform.forbid_mutation();
create trigger journal_entries__no_truncate before truncate on pay.journal_entries
  for each statement execute function platform.forbid_mutation();
create trigger journal_postings__append_only before update or delete on pay.journal_postings
  for each row execute function platform.forbid_mutation();
create trigger journal_postings__no_truncate before truncate on pay.journal_postings
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- Line events and the line-state projection (17 §2.2.3, §3.1; 31 §8.2 M7)
-- ---------------------------------------------------------------------------------------
create table pay.pay_line_states (
  id uuid not null default app.uuid_v7(),
  pay_line_id uuid not null,
  practitioner_id uuid not null,
  line_type text not null,
  direction text not null,
  amount_minor bigint not null,
  currency char(3) not null,
  cycle_id uuid not null,
  status text not null,
  is_accepted boolean not null default false,
  hold_id uuid,
  pay_run_id uuid,
  last_seq int not null,
  updated_at timestamptz not null default now(),
  constraint pk_pay_line_states primary key (id),
  constraint uq_pay_line_states__pay_line_id unique (pay_line_id),
  constraint fk_pay_line_states__pay_line_id foreign key (pay_line_id) references pay.pay_lines (id),
  constraint ck_pay_line_states__status check (status in ('submitted','accepted','held','released','included','paid',
    'forfeited','carried_forward','superseded')),
  constraint ck_pay_line_states__last_seq check (last_seq >= 1)
);
create index ix_pay_line_states__payable on pay.pay_line_states (practitioner_id, currency) where status in ('accepted','released','carried_forward');
create index ix_pay_line_states__status on pay.pay_line_states (status);
comment on table pay.pay_line_states is 'class:projection (written only by pay_line_events__transition_check; rebuilt by pay.rebuild_projections); scope:practitioner-private. 17 names pay_line_id as the key: it is unique beside the uuid id (00 §3.1)';
comment on column pay.pay_line_states.practitioner_id is 'pii:indirect';

create table pay.pay_line_events (
  id uuid not null default app.uuid_v7(),
  pay_line_id uuid not null,
  seq int not null,
  event_type text not null,
  from_status text,
  to_status text not null,
  hold_id uuid,
  pay_run_id uuid,
  payout_attempt_id uuid,
  superseded_by_line_id uuid,
  decision_record_id uuid,
  journal_entry_id uuid,
  cause_event_id uuid,
  idempotency_key text not null,
  occurred_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_pay_line_events primary key (id),
  constraint fk_pay_line_events__pay_line_id foreign key (pay_line_id) references pay.pay_lines (id),
  constraint fk_pay_line_events__superseded_by_line_id foreign key (superseded_by_line_id) references pay.pay_lines (id),
  constraint fk_pay_line_events__journal_entry_id foreign key (journal_entry_id) references pay.journal_entries (id),
  constraint uq_pay_line_events__pay_line_id_seq unique (pay_line_id, seq),
  constraint uq_pay_line_events__idem unique (idempotency_key),
  constraint ck_pay_line_events__seq check (seq >= 1),
  constraint ck_pay_line_events__event_type check (event_type in ('submitted','accepted','held','released','included','paid',
    'forfeited','carried_forward','superseded')),
  constraint ck_pay_line_events__statuses check (
    (from_status is null or from_status in ('submitted','accepted','held','released','included','paid','forfeited','carried_forward','superseded'))
    and to_status in ('submitted','accepted','held','released','included','paid','forfeited','carried_forward','superseded')),
  constraint ck_pay_line_events__journal_entry check (journal_entry_id is not null or (event_type = 'accepted' and from_status = 'held')),
  constraint ck_pay_line_events__hold check (event_type not in ('held','released','forfeited') or hold_id is not null),
  constraint ck_pay_line_events__pay_run check (event_type not in ('included','paid') or pay_run_id is not null),
  constraint ck_pay_line_events__payout_attempt check (event_type <> 'paid' or payout_attempt_id is not null),
  constraint ck_pay_line_events__superseded check ((event_type = 'superseded') = (superseded_by_line_id is not null)),
  constraint ck_pay_line_events__decision_record check (event_type not in ('held','forfeited') or decision_record_id is not null),
  constraint ck_pay_line_events__idempotency_key check (char_length(idempotency_key) between 1 and 200)
);
create index ix_pay_line_events__journal_entry_id on pay.pay_line_events (journal_entry_id);
comment on table pay.pay_line_events is 'class:append_only; scope:practitioner-private; retention:pay_tax_records. hold_id, pay_run_id and payout_attempt_id reference M7 tables once they exist';

-- Validates each event against the projection and the §3.1 transition table, numbers it gaplessly, checks
-- that its journal entry was posted for this event, and updates pay_line_states in the same statement (M7).
create function pay.pay_line_events_transition_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  s pay.pay_line_states;
  l pay.pay_lines;
  v_from text;
  v_to text;
  v_accepted boolean;
  v_entry pay.journal_entries;
begin
  select * into s from pay.pay_line_states x where x.pay_line_id = new.pay_line_id for update;
  if not found then
    select * into l from pay.pay_lines x where x.id = new.pay_line_id;
    if new.event_type not in ('submitted', 'accepted') then
      raise exception 'PAY.LINE_TRANSITION_INVALID: the first event of a line is submitted or accepted, not %', new.event_type
        using errcode = 'P0001';
    end if;
    v_from := null;
    v_accepted := new.event_type = 'accepted';
  else
    v_from := s.status;
    v_accepted := s.is_accepted;
  end if;

  v_to := case
    when v_from is null then new.event_type
    when new.event_type = 'accepted' and v_from = 'submitted' then 'accepted'
    when new.event_type = 'accepted' and v_from = 'held' then 'held'
    when new.event_type = 'held' and v_from in ('submitted', 'accepted', 'released', 'carried_forward') then 'held'
    when new.event_type = 'released' and v_from = 'held' then case when v_accepted then 'released' else 'submitted' end
    when new.event_type = 'forfeited' and v_from = 'held' then 'forfeited'
    when new.event_type = 'included' and v_from in ('accepted', 'released', 'carried_forward') then 'included'
    when new.event_type = 'paid' and v_from = 'included' then 'paid'
    when new.event_type = 'carried_forward' and v_from in ('included', 'paid') then 'carried_forward'
    when new.event_type = 'superseded' and v_from in ('submitted', 'accepted', 'released', 'carried_forward') then 'superseded'
    else null end;
  if v_to is null then
    raise exception 'PAY.LINE_TRANSITION_INVALID: % -> % is not allowed', coalesce(v_from, 'none'), new.event_type
      using errcode = 'P0001';
  end if;
  if new.from_status is distinct from v_from or new.to_status is distinct from v_to then
    raise exception 'PAY.LINE_TRANSITION_INVALID: expected % -> %, got % -> %', coalesce(v_from, 'none'), v_to,
      coalesce(new.from_status, 'none'), new.to_status using errcode = 'P0001';
  end if;
  if new.seq <> coalesce(s.last_seq, 0) + 1 then
    raise exception 'PAY.LINE_SEQ_GAP: expected seq %, got %', coalesce(s.last_seq, 0) + 1, new.seq using errcode = 'P0001';
  end if;
  if new.journal_entry_id is not null then
    select * into v_entry from pay.journal_entries e where e.id = new.journal_entry_id;
    if v_entry.source_type is distinct from 'pay_line_event' or v_entry.source_id is distinct from new.id then
      raise exception 'PAY.LINE_EVENT_ENTRY_MISMATCH: journal entry % was not posted for this event', new.journal_entry_id
        using errcode = 'P0001';
    end if;
  end if;

  if s.id is null then
    insert into pay.pay_line_states (pay_line_id, practitioner_id, line_type, direction, amount_minor, currency, cycle_id,
                                     status, is_accepted, last_seq, updated_at)
    values (l.id, l.practitioner_id, l.line_type, l.direction, l.amount_minor, l.currency, l.cycle_id,
            v_to, v_accepted, new.seq, pg_catalog.now());
  else
    update pay.pay_line_states x
       set status = v_to,
           is_accepted = x.is_accepted or new.event_type = 'accepted',
           hold_id = case when v_to = 'held' then coalesce(new.hold_id, x.hold_id) when new.event_type in ('released', 'forfeited') then null else x.hold_id end,
           pay_run_id = coalesce(new.pay_run_id, x.pay_run_id),
           last_seq = new.seq,
           updated_at = pg_catalog.now()
     where x.id = s.id;
  end if;
  return new;
end;
$$;
create trigger pay_line_events__transition_check before insert on pay.pay_line_events
  for each row execute function pay.pay_line_events_transition_check();
create trigger pay_line_events__append_only before update or delete on pay.pay_line_events
  for each row execute function platform.forbid_mutation();
create trigger pay_line_events__no_truncate before truncate on pay.pay_line_events
  for each statement execute function platform.forbid_mutation();

-- C17 (PAY-I24): only a published (or since superseded) method version prices a line.
create function pay.pay_lines_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  select v.status into v_status from pay.rate_method_versions v where v.id = new.rate_method_version_id;
  if v_status is null or v_status not in ('published', 'superseded') then
    raise exception 'PAY.METHOD_NOT_PUBLISHED: a draft or in-review pay method never prices a line (C17)' using errcode = 'P0001';
  end if;
  if new.rate_card_id is not null
     and not exists (select 1 from pay.rate_cards c where c.id = new.rate_card_id and c.rate_method_version_id = new.rate_method_version_id) then
    raise exception 'PAY.METHOD_NOT_PUBLISHED: the rate card belongs to another method version' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger pay_lines__guard before insert on pay.pay_lines
  for each row execute function pay.pay_lines_guard();
create trigger pay_lines__append_only before update or delete on pay.pay_lines
  for each row execute function platform.forbid_mutation();
create trigger pay_lines__no_truncate before truncate on pay.pay_lines
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- Adjustments and wind-down calculations (append-only)
-- ---------------------------------------------------------------------------------------
create table pay.adjustments (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  direction text not null,
  amount_minor bigint not null,
  currency char(3) not null,
  reason_code text not null,
  related_line_id uuid,
  pay_dispute_id uuid,
  remedy_id uuid,
  fraud_finding_id uuid,
  decision_record_id uuid not null,
  requested_by uuid not null,
  approved_by uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_adjustments primary key (id),
  constraint fk_adjustments__related_line_id foreign key (related_line_id) references pay.pay_lines (id),
  constraint ck_adjustments__direction check (direction in ('credit','debit')),
  constraint ck_adjustments__amount_minor check (amount_minor > 0),
  constraint ck_adjustments__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_adjustments__reason_code check (reason_code in ('time_underpaid','rate_underpaid','work_missing',
    'remedy_compensation','dispute_outcome','fraud_offset')),
  -- C5, X3: a debit needs a human fraud finding, its own reason code and a second person.
  constraint ck_adjustments__debit_needs_fraud check (direction = 'credit'
    or (fraud_finding_id is not null and reason_code = 'fraud_offset' and approved_by is not null)),
  constraint ck_adjustments__approved_by check (approved_by is null or approved_by <> requested_by)
);
create index ix_adjustments__practitioner_id on pay.adjustments (practitioner_id);
comment on table pay.adjustments is 'class:append_only; scope:practitioner-private; retention:pay_tax_records. reason_code is a code of family PAY-ADJ; pay_dispute_id references pay.pay_disputes once M7 creates it';
comment on column pay.adjustments.practitioner_id is 'pii:indirect';
comment on column pay.adjustments.requested_by is 'pii:indirect';
comment on column pay.adjustments.approved_by is 'pii:indirect';
create trigger adjustments__append_only before update or delete on pay.adjustments
  for each row execute function platform.forbid_mutation();
create trigger adjustments__no_truncate before truncate on pay.adjustments
  for each statement execute function platform.forbid_mutation();

create table pay.wind_down_calculations (
  id uuid not null default app.uuid_v7(),
  ending_notice_id uuid not null,
  placement_id uuid not null,
  practitioner_id uuid not null,
  revision int not null,
  as_of_at timestamptz not null,
  notice_days_required int not null,
  notice_days_given int not null,
  shortfall_days int not null,
  hours_reduction_bps int,
  expected_hours_rule text not null,
  expected_hours_rule_version int not null,
  offer_seconds_per_week int not null,
  trailing_seconds_per_week int not null,
  expected_seconds_per_week int not null,
  shortfall_expected_seconds bigint not null,
  locked_rate_minor bigint not null,
  currency char(3) not null,
  amount_minor bigint not null,
  formula_version text not null,
  calculation_sha256 char(64) not null,
  promised_amount_minor bigint,
  mismatch boolean not null default false,
  practitioner_agreement_dr_id uuid,
  accrued_line_id uuid,
  billable_class text not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_wind_down_calculations primary key (id),
  constraint uq_wind_down_calculations__ending_notice_id_revision unique (ending_notice_id, revision),
  constraint fk_wind_down_calculations__accrued_line_id foreign key (accrued_line_id) references pay.pay_lines (id),
  constraint ck_wind_down_calculations__revision check (revision >= 0),
  constraint ck_wind_down_calculations__notice_days check (notice_days_required >= 0 and notice_days_given >= 0),
  constraint ck_wind_down_calculations__shortfall_days check (shortfall_days = greatest(notice_days_required - notice_days_given, 0)),
  constraint ck_wind_down_calculations__hours_reduction_bps check (hours_reduction_bps is null or hours_reduction_bps between 1 and 10000),
  constraint ck_wind_down_calculations__expected_hours_rule check (expected_hours_rule in ('offer_hours','trailing_4_week_average','higher_of')),
  constraint ck_wind_down_calculations__seconds check (offer_seconds_per_week >= 0 and trailing_seconds_per_week >= 0
    and expected_seconds_per_week >= 0 and shortfall_expected_seconds >= 0),
  constraint ck_wind_down_calculations__locked_rate_minor check (locked_rate_minor > 0),
  constraint ck_wind_down_calculations__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_wind_down_calculations__amount_minor check (amount_minor >= 0
    and amount_minor = (locked_rate_minor * shortfall_expected_seconds + 1800) / 3600),
  constraint ck_wind_down_calculations__formula_version check (formula_version in ('wd_v1')),
  constraint ck_wind_down_calculations__calculation_sha256 check (calculation_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_wind_down_calculations__promised check (promised_amount_minor is null or promised_amount_minor >= 0),
  constraint ck_wind_down_calculations__billable_class check (billable_class in ('billed_at_cost','absorbed'))
);
create index ix_wind_down_calculations__practitioner_id on pay.wind_down_calculations (practitioner_id);
comment on table pay.wind_down_calculations is 'class:append_only; scope:practitioner-private; retention:pay_tax_records';
comment on column pay.wind_down_calculations.practitioner_id is 'pii:indirect';
create trigger wind_down_calculations__append_only before update or delete on pay.wind_down_calculations
  for each row execute function platform.forbid_mutation();
create trigger wind_down_calculations__no_truncate before truncate on pay.wind_down_calculations
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- Queries
-- ---------------------------------------------------------------------------------------

-- Practitioner balances (E-29 tiles) from their own sub-ledger accounts; the journal itself stays staff-only.
create view pay.my_balances_v with (security_invoker = true, security_barrier = true) as
  select a.id as gl_account_id, a.code, a.name, a.currency, b.balance_minor, b.updated_at
    from pay.gl_accounts a
    join pay.gl_account_balances b on b.gl_account_id = a.id
   where a.subledger_type = 'practitioner'
     and a.practitioner_id = (select app.practitioner_id());
comment on view pay.my_balances_v is 'Practitioner-derived figures from their own sub-ledger accounts (17 §6.2).';

-- pay.GetPayOwed (17 §5.2, 35 R-114): everything not yet paid that could become payable, per currency,
-- from the practitioner's 2010/2020/2030/2040 balances. Open pay queries and active holds join the answer
-- when their tables land (M7). Callers: system, the practitioner, staff with pay:read, module commands.
create function pay.get_pay_owed(p_practitioner_id uuid)
returns table (currency char(3), submitted_minor bigint, accepted_minor bigint, held_minor bigint,
               in_payment_minor bigint, owed_minor bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (app.is_system()
          or app.calling_role() like 'writer\_%'
          or (p_practitioner_id is not null and p_practitioner_id = app.practitioner_id())
          or app.staff_can('pay:read')) then
    raise exception 'PAY.FORBIDDEN: GetPayOwed is for the practitioner, staff with pay:read and system callers'
      using errcode = '42501';
  end if;
  return query
    select a.currency,
           coalesce(sum(b.balance_minor) filter (where a.code = '2010'), 0)::bigint,
           coalesce(sum(b.balance_minor) filter (where a.code = '2020'), 0)::bigint,
           coalesce(sum(b.balance_minor) filter (where a.code = '2030'), 0)::bigint,
           coalesce(sum(b.balance_minor) filter (where a.code = '2040'), 0)::bigint,
           coalesce(sum(b.balance_minor), 0)::bigint
      from pay.gl_accounts a
      join pay.gl_account_balances b on b.gl_account_id = a.id
     where a.practitioner_id = p_practitioner_id
       and a.code in ('2010', '2020', '2030', '2040')
     group by a.currency
    having coalesce(sum(b.balance_minor), 0) <> 0;
end;
$$;
comment on function pay.get_pay_owed(uuid) is 'pay.GetPayOwed (17 §5.2, 35 R-114): submitted, accepted, held and in-payment balances per currency.';

-- pay.GetBriefPayStatus (17 §5.2, 35 R-070): paid minutes, amount and line status for one brief of the caller.
-- Security invoker: RLS returns only the caller's own lines. statement_ref is null until statements (M7).
create function pay.get_brief_pay_status(p_brief_id uuid)
returns table (pay_line_id uuid, line_type text, revision int, status text, is_accepted boolean,
               paid_seconds int, amount_minor bigint, currency char(3), statement_ref text)
language sql
stable
set search_path = ''
as $$
  select l.id, l.line_type, l.revision, s.status, coalesce(s.is_accepted, false), l.paid_seconds, l.amount_minor, l.currency,
         null::text
    from pay.pay_lines l
    left join pay.pay_line_states s on s.pay_line_id = l.id
   where l.brief_id = p_brief_id
     and l.practitioner_id = (select app.practitioner_id())
     and coalesce(s.status, '') <> 'superseded'
   order by l.line_type, l.revision
$$;
comment on function pay.get_brief_pay_status(uuid) is 'pay.GetBriefPayStatus (35 R-070): one brief of the calling practitioner.';

-- ---------------------------------------------------------------------------------------
-- RLS (17 §6.2). Staff read with pay:read, never their own pay (17 §6.1 separation of duties). The case-
-- scoped reader (pay:read_masked + assigned case, app.is_assigned_to_case) joins when 18's account reviews
-- land (M8); journal tables are read with pay_journal:read.
-- ---------------------------------------------------------------------------------------
alter table pay.accounting_periods enable row level security;
alter table pay.accounting_periods force row level security;
alter table pay.gl_accounts enable row level security;
alter table pay.gl_accounts force row level security;
alter table pay.journal_entries enable row level security;
alter table pay.journal_entries force row level security;
alter table pay.journal_postings enable row level security;
alter table pay.journal_postings force row level security;
alter table pay.gl_account_balances enable row level security;
alter table pay.gl_account_balances force row level security;
alter table pay.pay_cycles enable row level security;
alter table pay.pay_cycles force row level security;
alter table pay.pay_lines enable row level security;
alter table pay.pay_lines force row level security;
alter table pay.pay_line_events enable row level security;
alter table pay.pay_line_events force row level security;
alter table pay.pay_line_states enable row level security;
alter table pay.pay_line_states force row level security;
alter table pay.adjustments enable row level security;
alter table pay.adjustments force row level security;
alter table pay.wind_down_calculations enable row level security;
alter table pay.wind_down_calculations force row level security;

-- Journal: staff with pay_journal:read; rows enter only through the posting function (pay_owner).
create policy accounting_periods__select__staff on pay.accounting_periods
  for select to authenticated using ((select app.staff_can('pay_journal:read')));
create policy accounting_periods__select__system on pay.accounting_periods
  for select to app_system using (true);
create policy accounting_periods__select__writer on pay.accounting_periods
  for select to writer_pay using (true);
create policy accounting_periods__insert__writer on pay.accounting_periods
  for insert to writer_pay with check (true);
create policy accounting_periods__update__writer on pay.accounting_periods
  for update to writer_pay using (true) with check (true);
create policy accounting_periods__select__kernel on pay.accounting_periods
  for select to pay_owner using (true);

create policy gl_accounts__select__staff on pay.gl_accounts
  for select to authenticated using ((select app.staff_can('pay_journal:read')));
create policy gl_accounts__select__owner on pay.gl_accounts
  for select to authenticated using (subledger_type = 'practitioner' and practitioner_id = (select app.practitioner_id()));
create policy gl_accounts__select__system on pay.gl_accounts
  for select to app_system using (true);
create policy gl_accounts__select__writer on pay.gl_accounts
  for select to writer_pay using (true);
create policy gl_accounts__update__writer on pay.gl_accounts
  for update to writer_pay using (true) with check (true);
create policy gl_accounts__select__kernel on pay.gl_accounts
  for select to pay_owner using (true);
create policy gl_accounts__insert__kernel on pay.gl_accounts
  for insert to pay_owner with check (true);

create policy journal_entries__select__staff on pay.journal_entries
  for select to authenticated using ((select app.staff_can('pay_journal:read')));
create policy journal_entries__select__system on pay.journal_entries
  for select to app_system using (true);
create policy journal_entries__select__writer on pay.journal_entries
  for select to writer_pay using (true);
create policy journal_entries__select__kernel on pay.journal_entries
  for select to pay_owner using (true);
create policy journal_entries__insert__journal_owner on pay.journal_entries
  for insert to pay_owner with check (true);

create policy journal_postings__select__staff on pay.journal_postings
  for select to authenticated using ((select app.staff_can('pay_journal:read')));
create policy journal_postings__select__system on pay.journal_postings
  for select to app_system using (true);
create policy journal_postings__select__writer on pay.journal_postings
  for select to writer_pay using (true);
create policy journal_postings__select__kernel on pay.journal_postings
  for select to pay_owner using (true);
create policy journal_postings__insert__journal_owner on pay.journal_postings
  for insert to pay_owner with check (true);

create policy gl_account_balances__select__staff on pay.gl_account_balances
  for select to authenticated using ((select app.staff_can('pay_journal:read')));
create policy gl_account_balances__select__owner on pay.gl_account_balances
  for select to authenticated
  using (exists (select 1 from pay.gl_accounts a where a.id = gl_account_balances.gl_account_id
                  and a.subledger_type = 'practitioner' and a.practitioner_id = (select app.practitioner_id())));
create policy gl_account_balances__select__system on pay.gl_account_balances
  for select to app_system using (true);
create policy gl_account_balances__select__writer on pay.gl_account_balances
  for select to writer_pay using (true);
create policy gl_account_balances__select__kernel on pay.gl_account_balances
  for select to pay_owner using (true);
create policy gl_account_balances__insert__journal_owner on pay.gl_account_balances
  for insert to pay_owner with check (true);
create policy gl_account_balances__update__journal_owner on pay.gl_account_balances
  for update to pay_owner using (true) with check (true);

-- Cycles: the schedule is public (M-10).
create policy pay_cycles__select__public on pay.pay_cycles
  for select to anon, authenticated using (true);
create policy pay_cycles__select__system on pay.pay_cycles
  for select to app_system using (true);
create policy pay_cycles__select__writer on pay.pay_cycles
  for select to writer_pay using (true);
create policy pay_cycles__insert__writer on pay.pay_cycles
  for insert to writer_pay with check (true);
create policy pay_cycles__update__writer on pay.pay_cycles
  for update to writer_pay using (true) with check (true);

-- Entitlement layer: owner reads own rows; staff with pay:read, never their own pay.
create policy pay_lines__select__owner on pay.pay_lines
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy pay_lines__select__staff on pay.pay_lines
  for select to authenticated
  using ((select app.staff_can('pay:read')) and practitioner_id is distinct from (select app.practitioner_id_for_user((select app.uid()))));
create policy pay_lines__select__system on pay.pay_lines
  for select to app_system using (true);
create policy pay_lines__select__writer on pay.pay_lines
  for select to writer_pay using (true);
create policy pay_lines__insert__writer on pay.pay_lines
  for insert to writer_pay with check (true);
create policy pay_lines__select__kernel on pay.pay_lines
  for select to pay_owner using (true);

create policy pay_line_events__select__owner on pay.pay_line_events
  for select to authenticated
  using (exists (select 1 from pay.pay_lines l where l.id = pay_line_events.pay_line_id
                  and l.practitioner_id = (select app.practitioner_id())));
create policy pay_line_events__select__staff on pay.pay_line_events
  for select to authenticated
  using ((select app.staff_can('pay:read'))
         and exists (select 1 from pay.pay_lines l where l.id = pay_line_events.pay_line_id
                      and l.practitioner_id is distinct from (select app.practitioner_id_for_user((select app.uid())))));
create policy pay_line_events__select__system on pay.pay_line_events
  for select to app_system using (true);
create policy pay_line_events__select__writer on pay.pay_line_events
  for select to writer_pay using (true);
create policy pay_line_events__insert__writer on pay.pay_line_events
  for insert to writer_pay with check (true);

create policy pay_line_states__select__owner on pay.pay_line_states
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy pay_line_states__select__staff on pay.pay_line_states
  for select to authenticated
  using ((select app.staff_can('pay:read')) and practitioner_id is distinct from (select app.practitioner_id_for_user((select app.uid()))));
create policy pay_line_states__select__system on pay.pay_line_states
  for select to app_system using (true);
create policy pay_line_states__select__writer on pay.pay_line_states
  for select to writer_pay using (true);
create policy pay_line_states__all__writer on pay.pay_line_states
  for all to writer_pay using (true) with check (true);

create policy adjustments__select__owner on pay.adjustments
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy adjustments__select__staff on pay.adjustments
  for select to authenticated
  using ((select app.staff_can('pay:read')) and practitioner_id is distinct from (select app.practitioner_id_for_user((select app.uid()))));
create policy adjustments__select__system on pay.adjustments
  for select to app_system using (true);
create policy adjustments__select__writer on pay.adjustments
  for select to writer_pay using (true);
create policy adjustments__insert__writer on pay.adjustments
  for insert to writer_pay with check (true);

create policy wind_down_calculations__select__owner on pay.wind_down_calculations
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy wind_down_calculations__select__staff on pay.wind_down_calculations
  for select to authenticated
  using ((select app.staff_can('pay:read')) and practitioner_id is distinct from (select app.practitioner_id_for_user((select app.uid()))));
create policy wind_down_calculations__select__system on pay.wind_down_calculations
  for select to app_system using (true);
create policy wind_down_calculations__select__writer on pay.wind_down_calculations
  for select to writer_pay using (true);
create policy wind_down_calculations__insert__writer on pay.wind_down_calculations
  for insert to writer_pay with check (true);

-- ---------------------------------------------------------------------------------------
-- Privileges: no UPDATE, DELETE or TRUNCATE on any ledger for any request or job role; writer_pay has no
-- INSERT on the journal (EXECUTE on the posting function instead).
-- ---------------------------------------------------------------------------------------
revoke all on pay.accounting_periods, pay.gl_accounts, pay.journal_entries, pay.journal_postings, pay.gl_account_balances,
  pay.pay_cycles, pay.pay_lines, pay.pay_line_events, pay.pay_line_states, pay.adjustments, pay.wind_down_calculations
  from public, anon, authenticated, app_system, app_retention;
grant select on pay.accounting_periods, pay.gl_accounts, pay.journal_entries, pay.journal_postings, pay.gl_account_balances,
  pay.pay_cycles, pay.pay_lines, pay.pay_line_events, pay.pay_line_states, pay.adjustments, pay.wind_down_calculations,
  pay.my_balances_v
  to authenticated, app_system, writer_pay;
grant select on pay.pay_cycles to anon;
grant insert, update on pay.accounting_periods, pay.pay_cycles to writer_pay;
grant update (status) on pay.gl_accounts to writer_pay;
grant insert on pay.pay_lines, pay.pay_line_events, pay.adjustments, pay.wind_down_calculations to writer_pay;
grant insert, update, truncate on pay.pay_line_states to writer_pay;

select platform.apply_schema_ownership('pay');

revoke all on function pay.period_key_of(timestamptz) from public;
revoke all on function pay.gl_chart() from public;
revoke all on function pay.accounting_periods_guard() from public;
revoke all on function pay.gl_accounts_guard() from public;
revoke all on function pay.gl_account_balances_guard() from public;
revoke all on function pay.assert_journal_entry_balanced(uuid) from public;
revoke all on function pay.journal_postings_balanced() from public;
revoke all on function pay.journal_entries_have_postings() from public;
revoke all on function pay.post_journal_entry(jsonb, jsonb) from public;
revoke all on function pay.reverse_journal_entry(uuid, text, uuid, text, timestamptz) from public;
revoke all on function pay.pay_line_events_transition_check() from public;
revoke all on function pay.pay_lines_guard() from public;
revoke all on function pay.get_pay_owed(uuid) from public;
revoke all on function pay.get_brief_pay_status(uuid) from public;

grant execute on function pay.period_key_of(timestamptz), pay.gl_chart() to authenticated, app_system, writer_pay;
grant execute on function pay.post_journal_entry(jsonb, jsonb), pay.reverse_journal_entry(uuid, text, uuid, text, timestamptz) to writer_pay;
grant execute on function pay.get_pay_owed(uuid) to authenticated, app_system, writer_pay;
grant execute on function pay.get_brief_pay_status(uuid) to authenticated;
