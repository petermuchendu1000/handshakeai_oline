-- module: pay
-- class: expand
-- forward-fix: run items, attempt events and statements are append-only or guarded; a faulty guard is replaced
-- with create or replace in a later pay migration, never by editing rows.
--
-- Module 17, pay runs, payouts and statements (17 §2.2.5, §2.2.6, §3.5–§3.7, §4.3–§4.6, §6.2, §10.1 PAY-I5,
-- PAY-I12–PAY-I15, PAY-I21, PAY-I22): pay runs (two-person approval bound to the inputs hash), run items, the
-- lines bundled into an item, run exceptions, payout attempts (one live attempt per item, idempotency keys,
-- statement before money), payout attempt events, statements with their lines and documents, and the
-- practitioner's and masked readers' views.
--
-- Build decision (reported): the canonical statement document hashed into `statements.document_sha256` is
-- `pay.statement_canonical_json(statement_id)`: a jsonb object of the statement header (every column except id,
-- document_sha256, published_at, payout_display_hint, fx_rate_id) and its lines ordered by line_no (every column
-- except id and statement_id). 17 says "hash of the canonical statement JSON (header + lines)" without fixing the
-- serialisation; jsonb's text form is deterministic, so the deferred check and the nightly re-derivation use it.

-- ---------------------------------------------------------------------------------------
-- pay.pay_runs
-- ---------------------------------------------------------------------------------------
create table pay.pay_runs (
  id uuid not null default app.uuid_v7(),
  kind text not null,
  cycle_id uuid,
  ad_hoc_purpose text,
  scheduled_pay_on date not null,
  send_not_before_at timestamptz not null,
  status text not null default 'draft',
  prepared_at timestamptz,
  inputs_sha256 char(64),
  ready_by uuid,
  ready_at timestamptz,
  approved_by uuid,
  approved_at timestamptz,
  approval_dr_id uuid,
  sending_started_at timestamptz,
  sent_at timestamptz,
  settled_at timestamptz,
  was_late boolean not null default false,
  late_business_days int not null default 0,
  sla_clock_id uuid,
  checks jsonb not null default '{}',
  funding jsonb not null default '[]',
  totals jsonb not null default '[]',
  item_count int not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_pay_runs primary key (id),
  constraint fk_pay_runs__cycle_id foreign key (cycle_id) references pay.pay_cycles (id),
  constraint ck_pay_runs__kind check (kind in ('scheduled','ad_hoc')),
  constraint ck_pay_runs__cycle check ((kind = 'scheduled') = (cycle_id is not null)),
  constraint ck_pay_runs__ad_hoc_purpose check (
    (kind = 'ad_hoc') = (ad_hoc_purpose is not null)
    and (ad_hoc_purpose is null or ad_hoc_purpose in ('hold_release','retry','closure_final_pay','late_remediation'))),
  constraint ck_pay_runs__status check (status in ('draft','ready','approved','sending','sent','partially_failed','late','settled')),
  constraint ck_pay_runs__inputs_sha256 check (inputs_sha256 is null or inputs_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_pay_runs__ready check (status <> 'ready' or (ready_by is not null and ready_at is not null and inputs_sha256 is not null)),
  -- Two people (A-16, C5, PAY-I13): the approver is never the preparer who marked the run ready.
  constraint ck_pay_runs__two_person check (approved_by is null or approved_by <> ready_by),
  constraint ck_pay_runs__approved check (approved_by is null
    or (ready_by is not null and approved_at is not null and approval_dr_id is not null and inputs_sha256 is not null)),
  constraint ck_pay_runs__past_approval check (status not in ('approved','sending','sent','partially_failed','settled')
    or approved_by is not null),
  constraint ck_pay_runs__sending check (status not in ('sending','sent','partially_failed','settled') or sending_started_at is not null),
  constraint ck_pay_runs__sent check (status not in ('sent','partially_failed','settled') or sent_at is not null),
  constraint ck_pay_runs__settled check ((status = 'settled') = (settled_at is not null)),
  constraint ck_pay_runs__late check (status <> 'late' or was_late),
  constraint ck_pay_runs__late_business_days check (late_business_days >= 0 and (was_late or late_business_days = 0)),
  constraint ck_pay_runs__checks check (jsonb_typeof(checks) = 'object'),
  constraint ck_pay_runs__funding check (jsonb_typeof(funding) = 'array'),
  constraint ck_pay_runs__totals check (jsonb_typeof(totals) = 'array'),
  constraint ck_pay_runs__item_count check (item_count >= 0)
);
create unique index uq_pay_runs__scheduled_cycle on pay.pay_runs (cycle_id) where kind = 'scheduled';
create index ix_pay_runs__status_date on pay.pay_runs (status, scheduled_pay_on);
comment on table pay.pay_runs is 'class:mutable; scope:staff; retention:pay_tax_records. approval_dr_id names a 18 decision record (PAY-RUN/approve); sla_clock_id a platform SLA clock (SLA-PAY-RUN)';
create trigger pay_runs__set_audit_columns before insert or update on pay.pay_runs
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------
-- pay.pay_run_items, pay.pay_run_item_lines, pay.pay_run_exceptions
-- ---------------------------------------------------------------------------------------
create table pay.pay_run_items (
  id uuid not null default app.uuid_v7(),
  pay_run_id uuid not null,
  practitioner_id uuid not null,
  payout_method_id uuid,
  provider_account_id uuid,
  currency char(3) not null,
  credit_minor bigint not null,
  debit_minor bigint not null default 0,
  net_amount_minor bigint not null,
  line_count int not null,
  status text not null default 'proposed',
  exclusion_reason text,
  estimated_destination_amount_minor bigint,
  destination_currency char(3),
  fx_rate_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_pay_run_items primary key (id),
  constraint fk_pay_run_items__pay_run_id foreign key (pay_run_id) references pay.pay_runs (id),
  constraint fk_pay_run_items__payout_method_id foreign key (payout_method_id) references pay.payout_methods (id),
  constraint fk_pay_run_items__provider_account_id foreign key (provider_account_id) references pay.provider_accounts (id),
  constraint fk_pay_run_items__fx_rate_id foreign key (fx_rate_id) references pay.fx_rates (id),
  constraint ck_pay_run_items__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_pay_run_items__credit_minor check (credit_minor >= 0),
  -- C5: a debit is a fraud offset only, and never takes an item below zero.
  constraint ck_pay_run_items__debit_minor check (debit_minor >= 0 and debit_minor <= credit_minor),
  constraint ck_pay_run_items__net check (net_amount_minor = credit_minor - debit_minor),
  constraint ck_pay_run_items__line_count check (line_count >= 0),
  constraint ck_pay_run_items__status check (status in ('proposed','excluded','included','sending','in_transit','paid','failed','returned')),
  constraint ck_pay_run_items__exclusion_reason check ((status = 'excluded') = (exclusion_reason is not null)
    and (exclusion_reason is null or exclusion_reason in ('no_ready_method','method_change_hold','below_minimum','tax_profile_missing',
                                                          'exception_unresolved','payee_closed'))),
  constraint ck_pay_run_items__method check (status = 'excluded' or (payout_method_id is not null and provider_account_id is not null)),
  constraint ck_pay_run_items__destination check (
    (destination_currency is null or destination_currency ~ '^[A-Z]{3}$')
    and (estimated_destination_amount_minor is null or estimated_destination_amount_minor >= 0))
);
create unique index uq_pay_run_items__key on pay.pay_run_items
  (pay_run_id, practitioner_id, currency, coalesce(payout_method_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index ix_pay_run_items__practitioner on pay.pay_run_items (practitioner_id, status);
create index ix_pay_run_items__payout_method_id on pay.pay_run_items (payout_method_id);
comment on table pay.pay_run_items is 'class:mutable; scope:staff (practitioner reads own through pay.practitioner_payouts_v); retention:pay_tax_records';
create trigger pay_run_items__set_audit_columns before insert or update on pay.pay_run_items
  for each row execute function platform.set_audit_columns();

create table pay.pay_run_item_lines (
  id uuid not null default app.uuid_v7(),
  pay_run_item_id uuid not null,
  pay_line_id uuid not null,
  amount_minor bigint not null,
  direction text not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_pay_run_item_lines primary key (id),
  constraint fk_pay_run_item_lines__pay_run_item_id foreign key (pay_run_item_id) references pay.pay_run_items (id),
  constraint fk_pay_run_item_lines__pay_line_id foreign key (pay_line_id) references pay.pay_lines (id),
  constraint uq_pay_run_item_lines__item_line unique (pay_run_item_id, pay_line_id),
  constraint ck_pay_run_item_lines__amount_minor check (amount_minor > 0),
  constraint ck_pay_run_item_lines__direction check (direction in ('credit','debit'))
);
create index ix_pay_run_item_lines__pay_line_id on pay.pay_run_item_lines (pay_line_id);
comment on table pay.pay_run_item_lines is 'class:append_only; scope:staff; retention:pay_tax_records';
create trigger pay_run_item_lines__append_only before update or delete on pay.pay_run_item_lines
  for each row execute function platform.forbid_mutation();
create trigger pay_run_item_lines__no_truncate before truncate on pay.pay_run_item_lines
  for each statement execute function platform.forbid_mutation();

create table pay.pay_run_exceptions (
  id uuid not null default app.uuid_v7(),
  pay_run_id uuid not null,
  pay_run_item_id uuid,
  pay_line_id uuid,
  exception_type text not null,
  severity text not null,
  status text not null default 'open',
  resolution text,
  resolved_by uuid,
  resolved_at timestamptz,
  resolution_dr_id uuid,
  resolution_note text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_pay_run_exceptions primary key (id),
  constraint fk_pay_run_exceptions__pay_run_id foreign key (pay_run_id) references pay.pay_runs (id),
  constraint fk_pay_run_exceptions__pay_run_item_id foreign key (pay_run_item_id) references pay.pay_run_items (id),
  constraint fk_pay_run_exceptions__pay_line_id foreign key (pay_line_id) references pay.pay_lines (id),
  constraint ck_pay_run_exceptions__exception_type check (exception_type in ('time_edit_over_threshold','amount_over_median_multiple',
    'work_log_mismatch','rate_below_lock','method_not_ready','tax_profile_missing','below_minimum','hold_sla_at_risk',
    'funding_shortfall','reconciliation_blocking','fx_missing')),
  -- PAY-I12: the blocking types are fixed; warnings exclude the item and its lines wait.
  constraint ck_pay_run_exceptions__severity check (severity in ('blocking','warning')
    and (severity = 'blocking') = (exception_type in ('work_log_mismatch','rate_below_lock','time_edit_over_threshold',
      'amount_over_median_multiple','hold_sla_at_risk','funding_shortfall','reconciliation_blocking','fx_missing'))),
  constraint ck_pay_run_exceptions__status check (status in ('open','resolved')),
  -- A-17: an exception is never silently dropped; resolving it names the outcome and the person.
  constraint ck_pay_run_exceptions__resolution check ((status = 'resolved') = (resolution is not null)
    and (resolution is null or resolution in ('pay','hold_for_review','exclude_carry','explained'))
    and (status <> 'resolved' or (resolved_by is not null and resolved_at is not null))),
  constraint ck_pay_run_exceptions__resolution_dr check (resolution is null or resolution not in ('pay','hold_for_review')
    or resolution_dr_id is not null),
  constraint ck_pay_run_exceptions__resolution_note check (resolution_note is null or char_length(resolution_note) <= 1000)
);
create unique index uq_pay_run_exceptions__key on pay.pay_run_exceptions
  (pay_run_id, exception_type, coalesce(pay_line_id, pay_run_item_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index ix_pay_run_exceptions__run_open on pay.pay_run_exceptions (pay_run_id) where status = 'open';
comment on table pay.pay_run_exceptions is 'class:mutable; scope:staff; retention:pay_tax_records';
create trigger pay_run_exceptions__set_audit_columns before insert or update on pay.pay_run_exceptions
  for each row execute function platform.set_audit_columns();

-- ---------------------------------------------------------------------------------------
-- pay.payout_attempts and pay.payout_attempt_events
-- ---------------------------------------------------------------------------------------
create table pay.payout_attempts (
  id uuid not null default app.uuid_v7(),
  pay_run_item_id uuid not null,
  attempt_no int not null,
  idempotency_key text not null,
  provider_account_id uuid not null,
  rail text not null,
  provider_object_type text not null,
  provider_transfer_ref text,
  provider_payout_ref text,
  our_reference text not null,
  amount_minor bigint not null,
  currency char(3) not null,
  destination_amount_minor bigint,
  destination_currency char(3),
  provider_fx_rate numeric(20,10),
  fee_minor bigint,
  fee_currency char(3),
  status text not null default 'created',
  failure_code text,
  failure_class text,
  provider_failure_code text,
  next_retry_at timestamptz,
  submitted_at timestamptz,
  in_transit_at timestamptz,
  paid_at timestamptz,
  failed_at timestamptz,
  returned_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_payout_attempts primary key (id),
  constraint fk_payout_attempts__pay_run_item_id foreign key (pay_run_item_id) references pay.pay_run_items (id),
  constraint fk_payout_attempts__provider_account_id foreign key (provider_account_id) references pay.provider_accounts (id),
  constraint uq_payout_attempts__item_attempt unique (pay_run_item_id, attempt_no),
  constraint uq_payout_attempts__idem unique (idempotency_key),
  constraint ck_payout_attempts__attempt_no check (attempt_no >= 1),
  constraint ck_payout_attempts__idempotency_key check (idempotency_key ~ '^pyt_[0-9A-Za-z_-]{8,80}$'),
  constraint ck_payout_attempts__rail check (rail ~ '^[a-z][a-z0-9_]{1,40}$'),
  constraint ck_payout_attempts__provider_object_type check (provider_object_type in ('stripe_transfer','stripe_outbound_payment','wise_transfer')),
  constraint ck_payout_attempts__provider_refs check (
    (provider_transfer_ref is null or char_length(provider_transfer_ref) between 1 and 200)
    and (provider_payout_ref is null or char_length(provider_payout_ref) between 1 and 200)),
  constraint ck_payout_attempts__our_reference check (char_length(our_reference) between 1 and 100),
  constraint ck_payout_attempts__amount_minor check (amount_minor > 0),
  constraint ck_payout_attempts__currency check (currency ~ '^[A-Z]{3}$'
    and (destination_currency is null or destination_currency ~ '^[A-Z]{3}$')
    and (fee_currency is null or fee_currency ~ '^[A-Z]{3}$')),
  constraint ck_payout_attempts__destination_amount_minor check (destination_amount_minor is null or destination_amount_minor >= 0),
  constraint ck_payout_attempts__provider_fx_rate check (provider_fx_rate is null or provider_fx_rate > 0),
  constraint ck_payout_attempts__fee_minor check (fee_minor is null or fee_minor >= 0),
  constraint ck_payout_attempts__status check (status in ('created','submitting','unknown','submitted','in_transit','paid','failed',
                                                          'returned','cancelled')),
  constraint ck_payout_attempts__failure_code check (failure_code is null or failure_code in ('account_closed','invalid_account',
    'payee_restricted','insufficient_platform_balance','provider_outage','rate_limited','compliance_review','currency_unsupported','other')),
  constraint ck_payout_attempts__failure_class check (failure_class is null or failure_class in ('retryable','definitive','practitioner_action')),
  constraint ck_payout_attempts__failed check (status <> 'failed' or (failure_code is not null and failure_class is not null
    and failed_at is not null)),
  constraint ck_payout_attempts__provider_failure_code check (provider_failure_code is null or char_length(provider_failure_code) <= 200),
  constraint ck_payout_attempts__submitted check (status not in ('submitted','in_transit','paid','returned') or submitted_at is not null),
  constraint ck_payout_attempts__in_transit check (status not in ('in_transit','paid','returned') or in_transit_at is not null),
  constraint ck_payout_attempts__paid check (status not in ('paid','returned') or paid_at is not null),
  constraint ck_payout_attempts__returned check ((status = 'returned') = (returned_at is not null))
);
-- PAY-I15: at most one attempt per item that could still move money.
create unique index uq_payout_attempts__one_live on pay.payout_attempts (pay_run_item_id) where status not in ('failed','cancelled');
create unique index uq_payout_attempts__provider_transfer_ref on pay.payout_attempts (provider_account_id, provider_transfer_ref)
  where provider_transfer_ref is not null;
create index ix_payout_attempts__status_retry on pay.payout_attempts (status, next_retry_at);
comment on table pay.payout_attempts is 'class:mutable (guarded transitions; history in payout_attempt_events); scope:staff; retention:pay_operational';
create trigger payout_attempts__set_audit_columns before insert or update on pay.payout_attempts
  for each row execute function platform.set_audit_columns();

create table pay.payout_attempt_events (
  id uuid not null default app.uuid_v7(),
  payout_attempt_id uuid not null,
  from_status text,
  to_status text not null,
  source text not null,
  webhook_inbox_id uuid,
  provider_event_ref text,
  journal_entry_id uuid,
  occurred_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_payout_attempt_events primary key (id),
  constraint fk_payout_attempt_events__payout_attempt_id foreign key (payout_attempt_id) references pay.payout_attempts (id),
  constraint fk_payout_attempt_events__journal_entry_id foreign key (journal_entry_id) references pay.journal_entries (id),
  constraint ck_payout_attempt_events__statuses check (
    (from_status is null or from_status in ('created','submitting','unknown','submitted','in_transit','paid','failed','returned','cancelled'))
    and to_status in ('created','submitting','unknown','submitted','in_transit','paid','failed','returned','cancelled')),
  constraint ck_payout_attempt_events__source check (source in ('command','webhook','poll','reconciliation')),
  constraint ck_payout_attempt_events__provider_event_ref check (provider_event_ref is null or char_length(provider_event_ref) between 1 and 200)
);
create unique index uq_payout_attempt_events__provider_event_ref on pay.payout_attempt_events (payout_attempt_id, provider_event_ref)
  where provider_event_ref is not null;
create index ix_payout_attempt_events__payout_attempt_id on pay.payout_attempt_events (payout_attempt_id, occurred_at);
create index ix_payout_attempt_events__journal_entry_id on pay.payout_attempt_events (journal_entry_id);
comment on table pay.payout_attempt_events is 'class:append_only; scope:staff; retention:pay_operational. webhook_inbox_id names a 26 inbox row (raw payload)';
create trigger payout_attempt_events__append_only before update or delete on pay.payout_attempt_events
  for each row execute function platform.forbid_mutation();
create trigger payout_attempt_events__no_truncate before truncate on pay.payout_attempt_events
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- pay.statements, pay.statement_lines, pay.statement_documents (C5, C6)
-- ---------------------------------------------------------------------------------------
create table pay.statements (
  id uuid not null default app.uuid_v7(),
  ref text not null,
  practitioner_id uuid not null,
  kind text not null,
  cycle_id uuid,
  pay_run_id uuid not null,
  corrects_statement_id uuid,
  contracting_entity_id uuid not null,
  rate_method_version_id uuid not null,
  payout_method_id uuid,
  payout_display_hint text,
  tax_profile_id uuid,
  currency char(3) not null,
  gross_minor bigint not null,
  credits_minor bigint not null,
  held_minor bigint not null,
  debits_minor bigint not null,
  net_minor bigint not null,
  line_count int not null,
  fx_rate_id uuid,
  content_schema_version int not null default 1,
  document_sha256 char(64) not null,
  published_at timestamptz not null,
  recorded_by uuid,
  constraint pk_statements primary key (id),
  constraint uq_statements__ref unique (ref),
  constraint fk_statements__cycle_id foreign key (cycle_id) references pay.pay_cycles (id),
  constraint fk_statements__pay_run_id foreign key (pay_run_id) references pay.pay_runs (id),
  constraint fk_statements__corrects_statement_id foreign key (corrects_statement_id) references pay.statements (id),
  constraint fk_statements__contracting_entity_id foreign key (contracting_entity_id) references pay.contracting_entities (id),
  constraint fk_statements__rate_method_version_id foreign key (rate_method_version_id) references pay.rate_method_versions (id),
  constraint fk_statements__payout_method_id foreign key (payout_method_id) references pay.payout_methods (id),
  constraint fk_statements__tax_profile_id foreign key (tax_profile_id) references pay.tax_profiles (id),
  constraint fk_statements__fx_rate_id foreign key (fx_rate_id) references pay.fx_rates (id),
  constraint ck_statements__ref check (ref ~ '^ST-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_statements__kind check (kind in ('cycle','supplementary','correction')),
  constraint ck_statements__corrects check ((kind = 'correction') = (corrects_statement_id is not null)),
  constraint ck_statements__payout_display_hint check (payout_display_hint is null or char_length(payout_display_hint) <= 80),
  constraint ck_statements__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_statements__amounts check (gross_minor >= 0 and credits_minor >= 0 and held_minor >= 0 and debits_minor >= 0),
  constraint ck_statements__net check (net_minor = gross_minor + credits_minor - debits_minor),
  constraint ck_statements__line_count check (line_count >= 0),
  constraint ck_statements__content_schema_version check (content_schema_version >= 1),
  constraint ck_statements__document_sha256 check (document_sha256 ~ '^[0-9a-f]{64}$')
);
create unique index uq_statements__run_practitioner on pay.statements (pay_run_id, practitioner_id, currency) where kind <> 'correction';
create index ix_statements__practitioner_published on pay.statements (practitioner_id, published_at desc);
comment on table pay.statements is 'class:append_only; scope:practitioner-private; retention:pay_tax_records. Published in the run approval transaction (17 §4.4); document_sha256 = sha256 of pay.statement_canonical_json (checked at commit)';
create trigger statements__append_only before update or delete on pay.statements
  for each row execute function platform.forbid_mutation();
create trigger statements__no_truncate before truncate on pay.statements
  for each statement execute function platform.forbid_mutation();

create table pay.statement_lines (
  id uuid not null default app.uuid_v7(),
  statement_id uuid not null,
  line_no int not null,
  pay_line_id uuid not null,
  presentation_group text not null,
  line_type text not null,
  status_at_publication text not null,
  amount_minor bigint not null,
  direction text not null,
  logged_seconds int,
  paid_seconds int,
  cap_seconds int,
  estimate_min_seconds int,
  estimate_max_seconds int,
  rate_minor bigint,
  rate_unit text,
  explanation_code text,
  related_statement_id uuid,
  constraint pk_statement_lines primary key (id),
  constraint fk_statement_lines__statement_id foreign key (statement_id) references pay.statements (id),
  constraint fk_statement_lines__pay_line_id foreign key (pay_line_id) references pay.pay_lines (id),
  constraint fk_statement_lines__related_statement_id foreign key (related_statement_id) references pay.statements (id),
  constraint uq_statement_lines__statement_line_no unique (statement_id, line_no),
  constraint ck_statement_lines__line_no check (line_no >= 1),
  constraint ck_statement_lines__presentation_group check (char_length(presentation_group) between 1 and 100),
  constraint ck_statement_lines__line_type check (line_type ~ '^[a-z][a-z0-9_]{1,40}$'),
  constraint ck_statement_lines__status_at_publication check (status_at_publication in ('paid','held','released','carried_forward','pending')),
  constraint ck_statement_lines__amount_minor check (amount_minor >= 0),
  constraint ck_statement_lines__direction check (direction in ('credit','debit')),
  constraint ck_statement_lines__seconds check (
    (logged_seconds is null or logged_seconds >= 0) and (paid_seconds is null or paid_seconds >= 0)
    and (cap_seconds is null or cap_seconds >= 0) and (estimate_min_seconds is null or estimate_min_seconds >= 0)
    and (estimate_max_seconds is null or estimate_max_seconds >= coalesce(estimate_min_seconds, 0))),
  constraint ck_statement_lines__rate check ((rate_minor is null or rate_minor >= 0)
    and (rate_unit is null or rate_unit in ('hour','item','fixed'))),
  constraint ck_statement_lines__explanation_code check (explanation_code is null or explanation_code ~ '^[a-z][a-z0-9_.]{1,80}$')
);
create index ix_statement_lines__pay_line_id on pay.statement_lines (pay_line_id);
comment on table pay.statement_lines is 'class:append_only; scope:practitioner-private; retention:pay_tax_records';
create trigger statement_lines__append_only before update or delete on pay.statement_lines
  for each row execute function platform.forbid_mutation();
create trigger statement_lines__no_truncate before truncate on pay.statement_lines
  for each statement execute function platform.forbid_mutation();

create table pay.statement_documents (
  id uuid not null default app.uuid_v7(),
  statement_id uuid not null,
  format text not null,
  file_id uuid not null,
  file_sha256 char(64) not null,
  content_sha256 char(64) not null,
  renderer_version text not null,
  rendered_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_statement_documents primary key (id),
  constraint fk_statement_documents__statement_id foreign key (statement_id) references pay.statements (id),
  constraint fk_statement_documents__file_id foreign key (file_id) references platform.files (id),
  constraint uq_statement_documents__statement_format_renderer unique (statement_id, format, renderer_version),
  constraint ck_statement_documents__format check (format in ('pdf','csv')),
  constraint ck_statement_documents__hashes check (file_sha256 ~ '^[0-9a-f]{64}$' and content_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_statement_documents__renderer_version check (renderer_version ~ '^[0-9A-Za-z._-]{1,40}$')
);
comment on table pay.statement_documents is 'class:append_only; scope:practitioner-private; retention:pay_tax_records. file_id is a platform.files row in bucket statements';
create trigger statement_documents__append_only before update or delete on pay.statement_documents
  for each row execute function platform.forbid_mutation();
create trigger statement_documents__no_truncate before truncate on pay.statement_documents
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- Canonical statement document (C6, PAY-I21)
-- ---------------------------------------------------------------------------------------
create function pay.statement_canonical_json(p_statement_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
           'statement', pg_catalog.to_jsonb(s) - array['id','document_sha256','published_at','payout_display_hint','fx_rate_id','recorded_by'],
           'lines', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(l) - array['id','statement_id'] order by l.line_no)
                                from pay.statement_lines l where l.statement_id = s.id), '[]'::jsonb))
    from pay.statements s
   where s.id = p_statement_id
$$;
comment on function pay.statement_canonical_json(uuid) is 'The canonical statement document (header + lines by line_no) whose sha256 is statements.document_sha256 (C6).';

create function pay.statement_document_sha256(p_statement_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pay.statement_canonical_json(p_statement_id)::text, 'UTF8')), 'hex')
$$;

-- Nightly re-derivation (pay.drill.statements_rederive_sample, C6): statements whose stored hash no longer re-derives.
create function pay.statements_failing_rederivation(p_since timestamptz default '-infinity')
returns table (statement_id uuid, stored_sha256 text, derived_sha256 text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.document_sha256::text, pay.statement_document_sha256(s.id)
    from pay.statements s
   where s.published_at >= p_since
     and s.document_sha256::text is distinct from pay.statement_document_sha256(s.id)
$$;

-- Insert guard: a statement is published in its run's approval transaction, for lines of that practitioner.
create function pay.statements_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run pay.pay_runs;
  v_corrected pay.statements;
begin
  select * into v_run from pay.pay_runs r where r.id = new.pay_run_id;
  -- Published in the approval transaction: published_at is that transaction's time, which also lets the line guard
  -- refuse any line added by a later transaction.
  if new.published_at <> pg_catalog.now() then
    raise exception 'PAY.STATEMENT_OUTSIDE_APPROVAL: published_at is the publishing transaction''s time' using errcode = 'P0001';
  end if;
  if v_run.status not in ('ready','late','approved') then
    raise exception 'PAY.STATEMENT_OUTSIDE_APPROVAL: statements are published in the run approval transaction (run is %)', v_run.status
      using errcode = 'P0001';
  end if;
  if new.kind = 'cycle' and (v_run.kind <> 'scheduled' or new.cycle_id is distinct from v_run.cycle_id) then
    raise exception 'PAY.STATEMENT_KIND_MISMATCH: a cycle statement belongs to its scheduled run' using errcode = 'P0001';
  end if;
  if new.corrects_statement_id is not null then
    select * into v_corrected from pay.statements s where s.id = new.corrects_statement_id;
    if v_corrected.practitioner_id <> new.practitioner_id then
      raise exception 'PAY.STATEMENT_KIND_MISMATCH: a correction corrects the same practitioner''s statement' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger statements__guard before insert on pay.statements
  for each row execute function pay.statements_guard();

-- At commit: the stored hash re-derives from the lines, and line_count matches (PAY-I21).
create function pay.statements_hash_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lines int;
begin
  select count(*)::int into v_lines from pay.statement_lines l where l.statement_id = new.id;
  if v_lines <> new.line_count then
    raise exception 'PAY.STATEMENT_HASH_MISMATCH: statement % has % lines, header says %', new.ref, v_lines, new.line_count
      using errcode = 'P0001';
  end if;
  if new.document_sha256::text <> pay.statement_document_sha256(new.id) then
    raise exception 'PAY.STATEMENT_HASH_MISMATCH: statement % does not re-derive from its lines', new.ref using errcode = 'P0001';
  end if;
  return null;
end;
$$;
create constraint trigger statements__hash_check after insert on pay.statements
  deferrable initially deferred
  for each row execute function pay.statements_hash_check();

create function pay.statement_lines_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_statement pay.statements;
  v_line_owner uuid;
begin
  select * into v_statement from pay.statements s where s.id = new.statement_id;
  select l.practitioner_id into v_line_owner from pay.pay_lines l where l.id = new.pay_line_id;
  if v_line_owner is distinct from v_statement.practitioner_id then
    raise exception 'PAY.STATEMENT_LINE_FOREIGN: a statement shows only its practitioner''s lines' using errcode = 'P0001';
  end if;
  -- A line is added only in the transaction that published its statement (its published_at is that transaction's
  -- time; the statement is frozen once published and the deferred hash check of that transaction covers every line).
  if v_statement.published_at <> pg_catalog.now() then
    raise exception 'PAY.STATEMENT_IMMUTABLE: a published statement is never extended' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger statement_lines__guard before insert on pay.statement_lines
  for each row execute function pay.statement_lines_guard();

-- A rendering is of the published content: content_sha256 = statements.document_sha256 (C6).
create function pay.statement_documents_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from pay.statements s where s.id = new.statement_id and s.document_sha256 = new.content_sha256) then
    raise exception 'PAY.STATEMENT_CONTENT_MISMATCH: a rendering carries its statement''s document_sha256' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger statement_documents__guard before insert on pay.statement_documents
  for each row execute function pay.statement_documents_guard();

-- ---------------------------------------------------------------------------------------
-- Guards: runs (§3.5), items (§3.6), item lines (PAY-I5), exceptions, attempts (§3.7)
-- ---------------------------------------------------------------------------------------
create function pay.pay_run_open_blocking_exceptions(p_pay_run_id uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from pay.pay_run_exceptions e
   where e.pay_run_id = p_pay_run_id and e.status = 'open' and e.severity = 'blocking'
$$;

create function pay.pay_runs_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'PAY.RUN_IMMUTABLE: pay runs are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' or new.ready_by is not null or new.approved_by is not null then
      raise exception 'PAY.RUN_TRANSITION_INVALID: a run starts as a draft' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.id, new.kind, new.cycle_id, new.ad_hoc_purpose) is distinct from (old.id, old.kind, old.cycle_id, old.ad_hoc_purpose) then
    raise exception 'PAY.RUN_IMMUTABLE: a run''s kind and cycle never change' using errcode = 'restrict_violation';
  end if;
  if old.was_late and not new.was_late then
    raise exception 'PAY.RUN_LATE_IS_STICKY: was_late is never cleared' using errcode = 'P0001';
  end if;
  if old.approved_by is not null and (new.approved_by, new.approved_at, new.approval_dr_id, new.ready_by, new.inputs_sha256)
       is distinct from (old.approved_by, old.approved_at, old.approval_dr_id, old.ready_by, old.inputs_sha256) then
    raise exception 'PAY.RUN_IMMUTABLE: an approved run''s approval and inputs never change' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (
       ('draft','ready'), ('ready','draft'), ('ready','approved'), ('approved','sending'), ('sending','sent'),
       ('sending','partially_failed'), ('draft','late'), ('ready','late'), ('approved','late'), ('sending','late'),
       ('late','ready'), ('late','approved'), ('late','sending'), ('sent','settled'), ('partially_failed','settled')) then
    raise exception 'PAY.RUN_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  -- PAY-I13: inputs that change after a run was marked ready send it back to draft for a fresh review.
  if old.ready_by is not null and new.status in ('ready','approved','late') and new.inputs_sha256 is distinct from old.inputs_sha256 then
    raise exception 'PAY.RUN_INPUTS_CHANGED: the run''s inputs changed since it was marked ready; prepare and review again'
      using errcode = 'P0001';
  end if;
  if new.status = 'draft' and old.status = 'ready' then
    new.ready_by := null;
    new.ready_at := null;
  end if;
  -- PAY-I12: no ready or approval with an open blocking exception.
  if new.status in ('ready','approved') and new.status <> old.status
     and pay.pay_run_open_blocking_exceptions(new.id) > 0 then
    raise exception 'PAY.RUN_HAS_BLOCKING_EXCEPTIONS: resolve every blocking exception first' using errcode = 'P0001';
  end if;
  if new.status = 'ready' and new.status <> old.status and app.is_system() then
    raise exception 'PAY.RUN_HUMAN_REQUIRED: a person marks a run ready' using errcode = 'P0001';
  end if;
  if new.status = 'approved' and new.status <> old.status then
    if old.status = 'late' and old.ready_by is null then
      raise exception 'PAY.RUN_TRANSITION_INVALID: a late run is approved only after it was marked ready' using errcode = 'P0001';
    end if;
    if new.approved_by is null or new.approved_by = new.ready_by then
      raise exception 'PAY.SECOND_APPROVER_REQUIRED: the approver is a second person, not the preparer' using errcode = 'P0001';
    end if;
    if app.is_system() then
      raise exception 'PAY.RUN_HUMAN_REQUIRED: a person approves a run' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger pay_runs__guard before insert or update or delete on pay.pay_runs
  for each row execute function pay.pay_runs_guard();

create function pay.pay_run_items_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status not in ('proposed','excluded') then
      raise exception 'PAY.RUN_ITEM_IMMUTABLE: an included item is never deleted' using errcode = 'restrict_violation';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.status not in ('proposed','excluded') then
      raise exception 'PAY.RUN_ITEM_TRANSITION_INVALID: an item starts proposed or excluded' using errcode = 'P0001';
    end if;
    if new.status = 'proposed' and new.net_amount_minor <= 0 then
      raise exception 'PAY.RUN_ITEM_TRANSITION_INVALID: a proposed item pays more than zero' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if old.status not in ('proposed','excluded') and (new.pay_run_id, new.practitioner_id, new.payout_method_id, new.provider_account_id,
       new.currency, new.credit_minor, new.debit_minor, new.net_amount_minor, new.line_count)
     is distinct from (old.pay_run_id, old.practitioner_id, old.payout_method_id, old.provider_account_id,
       old.currency, old.credit_minor, old.debit_minor, old.net_amount_minor, old.line_count) then
    raise exception 'PAY.RUN_ITEM_IMMUTABLE: an included item''s amounts and destination never change' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (
       ('proposed','excluded'), ('excluded','proposed'), ('proposed','included'), ('included','sending'),
       ('sending','in_transit'), ('sending','failed'), ('in_transit','paid'), ('in_transit','failed'), ('paid','returned')) then
    raise exception 'PAY.RUN_ITEM_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger pay_run_items__guard before insert or update or delete on pay.pay_run_items
  for each row execute function pay.pay_run_items_guard();

-- PAY-I5: a line is in at most one live run item; only a failed or returned item frees it.
create function pay.pay_run_item_lines_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item pay.pay_run_items;
  v_line pay.pay_lines;
begin
  select * into v_item from pay.pay_run_items i where i.id = new.pay_run_item_id;
  select * into v_line from pay.pay_lines l where l.id = new.pay_line_id;
  if v_item.status not in ('proposed','included') then
    raise exception 'PAY.RUN_ITEM_IMMUTABLE: lines are bundled into an item at approval' using errcode = 'P0001';
  end if;
  if v_line.practitioner_id <> v_item.practitioner_id or v_line.currency <> v_item.currency then
    raise exception 'PAY.LINE_FOREIGN: an item bundles its practitioner''s lines in its currency' using errcode = 'P0001';
  end if;
  if exists (select 1 from pay.pay_run_item_lines x
               join pay.pay_run_items i on i.id = x.pay_run_item_id
              where x.pay_line_id = new.pay_line_id and x.pay_run_item_id <> new.pay_run_item_id
                and i.status not in ('failed','returned','excluded')) then
    raise exception 'PAY.LINE_ALREADY_INCLUDED: line % is in another live run item', new.pay_line_id using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger pay_run_item_lines__guard before insert on pay.pay_run_item_lines
  for each row execute function pay.pay_run_item_lines_guard();

create function pay.pay_run_exceptions_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'PAY.EXCEPTION_IMMUTABLE: run exceptions are never deleted (A-17)' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'open' then
      raise exception 'PAY.EXCEPTION_TRANSITION_INVALID: an exception starts open' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.pay_run_id, new.pay_run_item_id, new.pay_line_id, new.exception_type, new.severity)
     is distinct from (old.pay_run_id, old.pay_run_item_id, old.pay_line_id, old.exception_type, old.severity) then
    raise exception 'PAY.EXCEPTION_IMMUTABLE: an exception''s subject and type never change' using errcode = 'restrict_violation';
  end if;
  if old.status = 'resolved' and new is distinct from old then
    raise exception 'PAY.EXCEPTION_TRANSITION_INVALID: a resolved exception is final' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger pay_run_exceptions__guard before insert or update or delete on pay.pay_run_exceptions
  for each row execute function pay.pay_run_exceptions_guard();

-- PAY-I14 and PAY-I22: money moves only for an item whose lines are on a published statement of the run, to a
-- ready, unfrozen method whose change hold has passed.
create function pay.assert_payout_sendable(p_pay_run_item_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_item pay.pay_run_items;
  v_method pay.payout_methods;
  v_missing int;
begin
  select * into v_item from pay.pay_run_items i where i.id = p_pay_run_item_id;
  if not exists (select 1 from pay.pay_run_item_lines x where x.pay_run_item_id = v_item.id) then
    raise exception 'PAY.STATEMENT_REQUIRED: the item has no lines on a published statement' using errcode = 'P0001';
  end if;
  select count(*)::int into v_missing
    from pay.pay_run_item_lines x
   where x.pay_run_item_id = v_item.id
     and not exists (select 1 from pay.statement_lines sl
                       join pay.statements s on s.id = sl.statement_id
                      where sl.pay_line_id = x.pay_line_id and s.pay_run_id = v_item.pay_run_id
                        and s.practitioner_id = v_item.practitioner_id);
  if v_missing > 0 then
    raise exception 'PAY.STATEMENT_REQUIRED: % line(s) of the item are not on a published statement (C5: statement before money)', v_missing
      using errcode = 'P0001';
  end if;
  select * into v_method from pay.payout_methods m where m.id = v_item.payout_method_id;
  if v_method.id is null or v_method.status <> 'ready' or v_method.eligible_from_at > pg_catalog.now() then
    raise exception 'PAY.PAYOUT_METHOD_NOT_ELIGIBLE: the payout method is not ready or its change hold has not passed'
      using errcode = 'P0001';
  end if;
  if v_method.frozen_by_lock_id is not null then
    raise exception 'PAY.PAYOUT_METHOD_FROZEN: payouts to this recently changed method wait for the lock review (R-043)'
      using errcode = 'P0001';
  end if;
end;
$$;

create function pay.payout_attempts_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item pay.pay_run_items;
begin
  if tg_op = 'DELETE' then
    raise exception 'PAY.PAYOUT_ATTEMPT_IMMUTABLE: payout attempts are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    select * into v_item from pay.pay_run_items i where i.id = new.pay_run_item_id;
    if new.status <> 'created' then
      raise exception 'PAY.PAYOUT_TRANSITION_INVALID: an attempt starts created' using errcode = 'P0001';
    end if;
    if v_item.status not in ('included','sending') then
      raise exception 'PAY.PAYOUT_TRANSITION_INVALID: the item is %', v_item.status using errcode = 'P0001';
    end if;
    if new.amount_minor <> v_item.net_amount_minor or new.currency <> v_item.currency
       or new.provider_account_id <> v_item.provider_account_id then
      raise exception 'PAY.PAYOUT_AMOUNT_MISMATCH: an attempt pays exactly the item''s net to its provider account' using errcode = 'P0001';
    end if;
    if exists (select 1 from pay.payout_attempts a where a.pay_run_item_id = new.pay_run_item_id and a.status not in ('failed','cancelled')) then
      raise exception 'PAY.PAYOUT_ATTEMPT_LIVE: a new attempt is created only after the previous one is confirmed failed'
        using errcode = 'P0001';
    end if;
    perform pay.assert_payout_sendable(new.pay_run_item_id);
    return new;
  end if;
  if (new.id, new.pay_run_item_id, new.attempt_no, new.idempotency_key, new.provider_account_id, new.rail,
      new.provider_object_type, new.our_reference, new.amount_minor, new.currency)
     is distinct from (old.id, old.pay_run_item_id, old.attempt_no, old.idempotency_key, old.provider_account_id, old.rail,
      old.provider_object_type, old.our_reference, old.amount_minor, old.currency) then
    raise exception 'PAY.PAYOUT_ATTEMPT_IMMUTABLE: an attempt''s instruction never changes' using errcode = 'restrict_violation';
  end if;
  if old.provider_transfer_ref is not null and new.provider_transfer_ref is distinct from old.provider_transfer_ref then
    raise exception 'PAY.PAYOUT_ATTEMPT_IMMUTABLE: a provider reference is set once' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (
       ('created','submitting'), ('created','cancelled'), ('submitting','submitted'), ('submitting','unknown'),
       ('submitting','failed'), ('unknown','submitted'), ('unknown','failed'), ('submitted','in_transit'), ('submitted','failed'),
       ('in_transit','paid'), ('in_transit','failed'), ('paid','returned')) then
    raise exception 'PAY.PAYOUT_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status in ('failed','cancelled','returned') and new is distinct from old then
    raise exception 'PAY.PAYOUT_TRANSITION_INVALID: % is final', old.status using errcode = 'P0001';
  end if;
  -- ExecutePayoutAttempt re-checks the method at the moment money is instructed (PAY-I22, R-043).
  if old.status = 'created' and new.status = 'submitting' then
    perform pay.assert_payout_sendable(new.pay_run_item_id);
  end if;
  return new;
end;
$$;
create trigger payout_attempts__guard before insert or update or delete on pay.payout_attempts
  for each row execute function pay.payout_attempts_guard();

-- ---------------------------------------------------------------------------------------
-- Views: practitioner payouts, masked statements, masked dispute messages (17 §6.2)
-- ---------------------------------------------------------------------------------------
create function pay.practitioner_payouts_rows()
returns table (pay_run_item_id uuid, pay_run_id uuid, scheduled_pay_on date, item_status text, net_amount_minor bigint,
               currency char(3), rail text, latest_attempt_status text, submitted_at timestamptz, in_transit_at timestamptz,
               paid_at timestamptz, failed_at timestamptz, returned_at timestamptz, failure_class text, exclusion_reason text)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.pay_run_id, r.scheduled_pay_on, i.status, i.net_amount_minor, i.currency, a.rail, a.status,
         a.submitted_at, a.in_transit_at, a.paid_at, a.failed_at, a.returned_at, a.failure_class, i.exclusion_reason
    from pay.pay_run_items i
    join pay.pay_runs r on r.id = i.pay_run_id
    left join lateral (select x.* from pay.payout_attempts x where x.pay_run_item_id = i.id order by x.attempt_no desc limit 1) a on true
   where i.practitioner_id = app.practitioner_id()
     and r.status not in ('draft','ready')
$$;
comment on function pay.practitioner_payouts_rows() is 'The caller''s own run items and latest attempt status (17 §6.2); never provider refs or raw failure codes.';
create view pay.practitioner_payouts_v with (security_invoker = true, security_barrier = true) as
  select * from pay.practitioner_payouts_rows();

create function pay.statements_masked_rows()
returns table (id uuid, ref text, practitioner_id uuid, kind text, cycle_id uuid, pay_run_id uuid, currency char(3),
               gross_minor bigint, credits_minor bigint, held_minor bigint, debits_minor bigint, net_minor bigint,
               line_count int, payout_display_hint text, document_sha256 char(64), published_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.ref, s.practitioner_id, s.kind, s.cycle_id, s.pay_run_id, s.currency, s.gross_minor, s.credits_minor,
         s.held_minor, s.debits_minor, s.net_minor, s.line_count,
         case when app.pay_staff_full(s.practitioner_id) then s.payout_display_hint else null end,
         s.document_sha256, s.published_at
    from pay.statements s
   where app.pay_staff_full(s.practitioner_id) or app.pay_staff_case(s.practitioner_id)
      or (app.staff_can('pay:read_masked') and s.practitioner_id is distinct from app.practitioner_id_for_user(app.uid()))
$$;
create view pay.statements_masked_v with (security_invoker = true, security_barrier = true) as
  select * from pay.statements_masked_rows();

create function pay.pay_dispute_messages_masked_rows()
returns table (id uuid, pay_dispute_id uuid, author_kind text, kind text, attachment_count int, recorded_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.pay_dispute_id, m.author_kind, m.kind, cardinality(m.attachment_file_ids), m.recorded_at
    from pay.pay_dispute_messages m
   where app.staff_can('pay:read_masked')
     and app.pay_dispute_owner(m.pay_dispute_id) is distinct from app.practitioner_id_for_user(app.uid())
$$;
create view pay.pay_dispute_messages_masked_v with (security_invoker = true, security_barrier = true) as
  select * from pay.pay_dispute_messages_masked_rows();

-- ---------------------------------------------------------------------------------------
-- PII tags
-- ---------------------------------------------------------------------------------------
select platform.tag_columns('pay.pay_runs', 'internal', '{"ready_by":"pii:indirect","approved_by":"pii:indirect"}');
select platform.tag_columns('pay.pay_run_items', 'internal', '{"practitioner_id":"pii:indirect"}');
select platform.tag_columns('pay.pay_run_item_lines', 'internal');
select platform.tag_columns('pay.pay_run_exceptions', 'internal', '{"resolved_by":"pii:indirect","resolution_note":"pii:indirect"}');
select platform.tag_columns('pay.payout_attempts', 'internal');
select platform.tag_columns('pay.payout_attempt_events', 'internal');
select platform.tag_columns('pay.statements', 'internal', '{"practitioner_id":"pii:indirect","payout_display_hint":"pii:indirect"}');
select platform.tag_columns('pay.statement_lines', 'internal');
select platform.tag_columns('pay.statement_documents', 'internal');

-- ---------------------------------------------------------------------------------------
-- RLS (17 §6.2)
-- ---------------------------------------------------------------------------------------
do $rls$
declare t text;
begin
  foreach t in array array['pay_runs','pay_run_items','pay_run_item_lines','pay_run_exceptions','payout_attempts',
    'payout_attempt_events','statements','statement_lines','statement_documents'] loop
    execute format('alter table pay.%I enable row level security', t);
    execute format('alter table pay.%I force row level security', t);
    execute format('create policy %I on pay.%I for select to app_system using (true)', t || '__select__system', t);
    execute format('create policy %I on pay.%I for select to writer_pay using (true)', t || '__select__writer', t);
    execute format('create policy %I on pay.%I for select to pay_owner using (true)', t || '__select__kernel', t);
    execute format('create policy %I on pay.%I for insert to writer_pay with check (true)', t || '__insert__writer', t);
  end loop;
  foreach t in array array['pay_runs','pay_run_items','pay_run_item_lines','pay_run_exceptions','payout_attempts',
    'payout_attempt_events'] loop
    execute format('create policy %I on pay.%I for select to authenticated using ((select app.staff_can(''pay:read'')))',
                   t || '__select__staff', t);
  end loop;
  foreach t in array array['pay_runs','pay_run_items','pay_run_exceptions','payout_attempts'] loop
    execute format('create policy %I on pay.%I for update to writer_pay using (true) with check (true)', t || '__update__writer', t);
  end loop;
end
$rls$;

-- Proposed and excluded items are recomputed by PreparePayRun (§3.5 "recompute").
create policy pay_run_items__delete__writer on pay.pay_run_items for delete to writer_pay using (status in ('proposed','excluded'));

create policy statements__select__owner on pay.statements
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy statements__select__staff on pay.statements
  for select to authenticated using ((select app.pay_staff_full(practitioner_id)) or (select app.pay_staff_case(practitioner_id)));
create policy statement_lines__select__owner on pay.statement_lines
  for select to authenticated
  using (exists (select 1 from pay.statements s where s.id = statement_id and s.practitioner_id = (select app.practitioner_id())));
create policy statement_lines__select__staff on pay.statement_lines
  for select to authenticated
  using (exists (select 1 from pay.statements s where s.id = statement_id
                  and ((select app.pay_staff_full(s.practitioner_id)) or (select app.pay_staff_case(s.practitioner_id)))));
create policy statement_documents__select__owner on pay.statement_documents
  for select to authenticated
  using (exists (select 1 from pay.statements s where s.id = statement_id and s.practitioner_id = (select app.practitioner_id())));
create policy statement_documents__select__staff on pay.statement_documents
  for select to authenticated
  using (exists (select 1 from pay.statements s where s.id = statement_id
                  and ((select app.pay_staff_full(s.practitioner_id)) or (select app.pay_staff_case(s.practitioner_id)))));

-- ---------------------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------------------
revoke all on pay.pay_runs, pay.pay_run_items, pay.pay_run_item_lines, pay.pay_run_exceptions, pay.payout_attempts,
  pay.payout_attempt_events, pay.statements, pay.statement_lines, pay.statement_documents
  from public, anon, authenticated, app_system, app_retention;
grant select on pay.pay_runs, pay.pay_run_items, pay.pay_run_item_lines, pay.pay_run_exceptions, pay.payout_attempts,
  pay.payout_attempt_events, pay.statements, pay.statement_lines, pay.statement_documents
  to authenticated, app_system, writer_pay;
grant insert, update on pay.pay_runs, pay.pay_run_items, pay.pay_run_exceptions, pay.payout_attempts to writer_pay;
grant delete on pay.pay_run_items to writer_pay;
grant insert on pay.pay_run_item_lines, pay.payout_attempt_events, pay.statements, pay.statement_lines, pay.statement_documents
  to writer_pay;
revoke all on pay.practitioner_payouts_v, pay.statements_masked_v, pay.pay_dispute_messages_masked_v from public, anon;
grant select on pay.practitioner_payouts_v, pay.statements_masked_v, pay.pay_dispute_messages_masked_v to authenticated, app_system;

select platform.apply_schema_ownership('pay');

revoke all on function pay.statement_canonical_json(uuid) from public;
revoke all on function pay.statement_document_sha256(uuid) from public;
revoke all on function pay.statements_failing_rederivation(timestamptz) from public;
revoke all on function pay.statements_guard() from public;
revoke all on function pay.statements_hash_check() from public;
revoke all on function pay.statement_lines_guard() from public;
revoke all on function pay.statement_documents_guard() from public;
revoke all on function pay.pay_run_open_blocking_exceptions(uuid) from public;
revoke all on function pay.pay_runs_guard() from public;
revoke all on function pay.pay_run_items_guard() from public;
revoke all on function pay.pay_run_item_lines_guard() from public;
revoke all on function pay.pay_run_exceptions_guard() from public;
revoke all on function pay.assert_payout_sendable(uuid) from public;
revoke all on function pay.payout_attempts_guard() from public;
revoke all on function pay.practitioner_payouts_rows() from public;
revoke all on function pay.statements_masked_rows() from public;
revoke all on function pay.pay_dispute_messages_masked_rows() from public;
grant execute on function pay.statement_canonical_json(uuid), pay.statement_document_sha256(uuid),
  pay.statements_failing_rederivation(timestamptz), pay.pay_run_open_blocking_exceptions(uuid) to app_system, writer_pay;
grant execute on function pay.practitioner_payouts_rows(), pay.statements_masked_rows(), pay.pay_dispute_messages_masked_rows()
  to authenticated, app_system;
