-- module: pay
-- class: expand
-- forward-fix: report lines, matches and balance snapshots are append-only; a faulty guard is replaced with
-- create or replace in a later pay migration.
--
-- Module 17, reconciliation (17 §2.2.8, §3.14, §4.12, §10.1 PAY-I12, PAY-I25): reconciliation runs, provider
-- report lines, matches, exceptions and provider balance snapshots. Then the M2 placeholder columns that named
-- M7 tables as plain uuids become typed references now that the tables exist (fx_rates.pay_run_id,
-- gl_accounts.provider_account_id, journal_postings.payout_attempt_id, pay_line_events.hold_id / pay_run_id /
-- payout_attempt_id, pay_line_states.hold_id / pay_run_id, late_pay_incidents.pay_run_item_id,
-- pay_disputes.statement_id).
--
-- Build decision (reported): blocking reconciliation exception types follow 17 §10.1 PAY-I12 (six types:
-- duplicate_payout_suspected, balance_mismatch, ledger_unbalanced, projection_drift, subledger_mismatch,
-- statement_hash_mismatch), the wider of the two lists in 17 (§2.2.8 names the first three), so a drift never
-- passes as a warning.

-- ---------------------------------------------------------------------------------------
-- pay.reconciliation_runs
-- ---------------------------------------------------------------------------------------
create table pay.reconciliation_runs (
  id uuid not null default app.uuid_v7(),
  kind text not null,
  provider_account_id uuid,
  window_start_at timestamptz not null,
  window_end_at timestamptz not null,
  attempt int not null default 1,
  status text not null default 'running',
  matched_count int not null default 0,
  exception_count int not null default 0,
  job_run_id uuid,
  started_at timestamptz not null,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_reconciliation_runs primary key (id),
  constraint fk_reconciliation_runs__provider_account_id foreign key (provider_account_id) references pay.provider_accounts (id),
  constraint ck_reconciliation_runs__kind check (kind in ('provider_transactions','provider_balance','ledger_integrity',
    'subledger_vs_lines','work_log_vs_lines','statement_rederivation')),
  constraint ck_reconciliation_runs__provider check ((kind in ('provider_transactions','provider_balance')) = (provider_account_id is not null)),
  constraint ck_reconciliation_runs__window check (window_end_at > window_start_at),
  constraint ck_reconciliation_runs__attempt check (attempt >= 1),
  constraint ck_reconciliation_runs__status check (status in ('running','completed','completed_with_exceptions','failed')),
  constraint ck_reconciliation_runs__finished check ((status = 'running') = (finished_at is null)),
  constraint ck_reconciliation_runs__counts check (matched_count >= 0 and exception_count >= 0)
);
create unique index uq_reconciliation_runs__window on pay.reconciliation_runs
  (kind, coalesce(provider_account_id, '00000000-0000-0000-0000-000000000000'::uuid), window_start_at, window_end_at, attempt);
comment on table pay.reconciliation_runs is 'class:mutable; scope:staff; retention:pay_operational. job_run_id names a 26 job run';
create trigger reconciliation_runs__set_audit_columns before insert or update on pay.reconciliation_runs
  for each row execute function platform.set_audit_columns();

create function pay.reconciliation_runs_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'PAY.RECONCILIATION_IMMUTABLE: reconciliation runs are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'running' then
      raise exception 'PAY.RECONCILIATION_TRANSITION_INVALID: a run starts running' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.kind, new.provider_account_id, new.window_start_at, new.window_end_at, new.attempt, new.started_at)
     is distinct from (old.kind, old.provider_account_id, old.window_start_at, old.window_end_at, old.attempt, old.started_at) then
    raise exception 'PAY.RECONCILIATION_IMMUTABLE: a run''s window never changes; re-runs increment attempt' using errcode = 'restrict_violation';
  end if;
  if old.status <> 'running' and new is distinct from old then
    raise exception 'PAY.RECONCILIATION_TRANSITION_INVALID: a finished run is final' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger reconciliation_runs__guard before insert or update or delete on pay.reconciliation_runs
  for each row execute function pay.reconciliation_runs_guard();

-- ---------------------------------------------------------------------------------------
-- pay.provider_report_lines, pay.reconciliation_matches, pay.provider_balance_snapshots (append-only)
-- ---------------------------------------------------------------------------------------
create table pay.provider_report_lines (
  id uuid not null default app.uuid_v7(),
  provider_account_id uuid not null,
  report_source text not null,
  external_id text not null,
  entry_type text not null,
  direction text not null,
  amount_minor bigint not null,
  fee_minor bigint not null default 0,
  net_minor bigint not null,
  currency char(3) not null,
  provider_object_ref text,
  our_reference text,
  occurred_at timestamptz not null,
  available_on date,
  raw_sha256 char(64) not null,
  ingested_by_run_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_provider_report_lines primary key (id),
  constraint fk_provider_report_lines__provider_account_id foreign key (provider_account_id) references pay.provider_accounts (id),
  constraint fk_provider_report_lines__ingested_by_run_id foreign key (ingested_by_run_id) references pay.reconciliation_runs (id),
  -- PAY-I25: every provider report line is ingested once.
  constraint uq_provider_report_lines__external_id unique (provider_account_id, external_id),
  constraint ck_provider_report_lines__report_source check (report_source in ('stripe_balance_transactions','stripe_connected_payouts',
    'stripe_outbound_payments','wise_balance_statement')),
  constraint ck_provider_report_lines__external_id check (char_length(external_id) between 1 and 200),
  constraint ck_provider_report_lines__entry_type check (entry_type in ('transfer','transfer_reversal','payout','payout_failure',
    'outbound_payment','outbound_return','fee','topup','fx_conversion','adjustment','other')),
  constraint ck_provider_report_lines__direction check (direction in ('debit','credit')),
  constraint ck_provider_report_lines__amount_minor check (amount_minor >= 0 and fee_minor >= 0),
  constraint ck_provider_report_lines__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_provider_report_lines__refs check ((provider_object_ref is null or char_length(provider_object_ref) between 1 and 200)
    and (our_reference is null or char_length(our_reference) between 1 and 100)),
  constraint ck_provider_report_lines__raw_sha256 check (raw_sha256 ~ '^[0-9a-f]{64}$')
);
create index ix_provider_report_lines__ref on pay.provider_report_lines (provider_account_id, provider_object_ref);
create index ix_provider_report_lines__our_ref on pay.provider_report_lines (our_reference);
create index ix_provider_report_lines__ingested_by_run_id on pay.provider_report_lines (ingested_by_run_id);
comment on table pay.provider_report_lines is 'class:append_only; scope:staff; retention:pay_operational. Raw rows kept in storage s/pay/provider_reports/';
create trigger provider_report_lines__append_only before update or delete on pay.provider_report_lines
  for each row execute function platform.forbid_mutation();
create trigger provider_report_lines__no_truncate before truncate on pay.provider_report_lines
  for each statement execute function platform.forbid_mutation();

create table pay.reconciliation_matches (
  id uuid not null default app.uuid_v7(),
  reconciliation_run_id uuid not null,
  provider_report_line_id uuid not null,
  payout_attempt_id uuid,
  journal_entry_id uuid,
  match_method text not null,
  confirmed_by uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_reconciliation_matches primary key (id),
  constraint fk_reconciliation_matches__reconciliation_run_id foreign key (reconciliation_run_id) references pay.reconciliation_runs (id),
  constraint fk_reconciliation_matches__provider_report_line_id foreign key (provider_report_line_id) references pay.provider_report_lines (id),
  constraint fk_reconciliation_matches__payout_attempt_id foreign key (payout_attempt_id) references pay.payout_attempts (id),
  constraint fk_reconciliation_matches__journal_entry_id foreign key (journal_entry_id) references pay.journal_entries (id),
  constraint uq_reconciliation_matches__run_line unique (reconciliation_run_id, provider_report_line_id),
  constraint ck_reconciliation_matches__target check (payout_attempt_id is not null or journal_entry_id is not null),
  constraint ck_reconciliation_matches__match_method check (match_method in ('provider_ref','our_reference','amount_date_fuzzy','manual')),
  -- A manual match is a person's; a fuzzy match counts only once a person confirms it (a new row, append-only).
  constraint ck_reconciliation_matches__confirmed check (match_method <> 'manual' or confirmed_by is not null)
);
create index ix_reconciliation_matches__payout_attempt_id on pay.reconciliation_matches (payout_attempt_id);
create index ix_reconciliation_matches__journal_entry_id on pay.reconciliation_matches (journal_entry_id);
create index ix_reconciliation_matches__provider_report_line_id on pay.reconciliation_matches (provider_report_line_id);
comment on table pay.reconciliation_matches is 'class:append_only; scope:staff; retention:pay_operational';
create trigger reconciliation_matches__append_only before update or delete on pay.reconciliation_matches
  for each row execute function platform.forbid_mutation();
create trigger reconciliation_matches__no_truncate before truncate on pay.reconciliation_matches
  for each statement execute function platform.forbid_mutation();

create table pay.provider_balance_snapshots (
  id uuid not null default app.uuid_v7(),
  provider_account_id uuid not null,
  as_of_at timestamptz not null,
  available_minor bigint not null,
  pending_minor bigint not null default 0,
  ledger_balance_minor bigint not null,
  difference_minor bigint not null,
  reconciliation_run_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_provider_balance_snapshots primary key (id),
  constraint fk_provider_balance_snapshots__provider_account_id foreign key (provider_account_id) references pay.provider_accounts (id),
  constraint fk_provider_balance_snapshots__reconciliation_run_id foreign key (reconciliation_run_id) references pay.reconciliation_runs (id),
  constraint uq_provider_balance_snapshots__account_as_of unique (provider_account_id, as_of_at),
  constraint ck_provider_balance_snapshots__difference check (difference_minor = available_minor + pending_minor - ledger_balance_minor)
);
create index ix_provider_balance_snapshots__reconciliation_run_id on pay.provider_balance_snapshots (reconciliation_run_id);
comment on table pay.provider_balance_snapshots is 'class:append_only; scope:staff; retention:pay_operational';
create trigger provider_balance_snapshots__append_only before update or delete on pay.provider_balance_snapshots
  for each row execute function platform.forbid_mutation();
create trigger provider_balance_snapshots__no_truncate before truncate on pay.provider_balance_snapshots
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- pay.reconciliation_exceptions (§3.14)
-- ---------------------------------------------------------------------------------------
create table pay.reconciliation_exceptions (
  id uuid not null default app.uuid_v7(),
  reconciliation_run_id uuid not null,
  exception_type text not null,
  severity text not null,
  dedupe_key text not null,
  provider_account_id uuid,
  payout_attempt_id uuid,
  provider_report_line_id uuid,
  practitioner_id uuid,
  expected_minor bigint,
  actual_minor bigint,
  currency char(3),
  status text not null default 'open',
  resolution text,
  correcting_journal_entry_id uuid,
  resolution_dr_id uuid,
  resolved_by uuid,
  resolution_note text,
  expected_resolution_on date,
  first_seen_at timestamptz not null,
  last_seen_at timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_reconciliation_exceptions primary key (id),
  constraint uq_reconciliation_exceptions__dedupe unique (dedupe_key),
  constraint fk_reconciliation_exceptions__reconciliation_run_id foreign key (reconciliation_run_id) references pay.reconciliation_runs (id),
  constraint fk_reconciliation_exceptions__provider_account_id foreign key (provider_account_id) references pay.provider_accounts (id),
  constraint fk_reconciliation_exceptions__payout_attempt_id foreign key (payout_attempt_id) references pay.payout_attempts (id),
  constraint fk_reconciliation_exceptions__provider_report_line_id foreign key (provider_report_line_id) references pay.provider_report_lines (id),
  constraint fk_reconciliation_exceptions__correcting_journal_entry_id foreign key (correcting_journal_entry_id) references pay.journal_entries (id),
  constraint ck_reconciliation_exceptions__exception_type check (exception_type in ('unmatched_provider_line','unmatched_attempt',
    'amount_mismatch','currency_mismatch','status_mismatch','balance_mismatch','unbooked_fee','duplicate_payout_suspected',
    'ledger_unbalanced','projection_drift','subledger_mismatch','work_log_missing_accrual','statement_hash_mismatch')),
  constraint ck_reconciliation_exceptions__severity check (severity in ('blocking','warning')
    and (exception_type not in ('duplicate_payout_suspected','balance_mismatch','ledger_unbalanced','projection_drift',
                                'subledger_mismatch','statement_hash_mismatch') or severity = 'blocking')),
  constraint ck_reconciliation_exceptions__dedupe_key check (char_length(dedupe_key) between 3 and 300),
  constraint ck_reconciliation_exceptions__currency check (currency is null or currency ~ '^[A-Z]{3}$'),
  constraint ck_reconciliation_exceptions__status check (status in ('open','investigating','resolved','explained')),
  constraint ck_reconciliation_exceptions__resolution check (
    (resolution is null or resolution in ('auto_matched','journal_correction_posted','provider_claim_opened','timing_difference','explained_other'))
    and ((status in ('resolved','explained')) = (resolution is not null))
    and (status <> 'resolved' or resolution in ('auto_matched','journal_correction_posted'))
    and (status <> 'explained' or resolution in ('provider_claim_opened','timing_difference','explained_other'))),
  -- Money moves only with a correcting entry and a DR (§3.14).
  constraint ck_reconciliation_exceptions__correction check (resolution is distinct from 'journal_correction_posted'
    or (correcting_journal_entry_id is not null and resolution_dr_id is not null and resolved_by is not null)),
  constraint ck_reconciliation_exceptions__explained check (status <> 'explained' or (resolution_note is not null and resolved_by is not null)),
  constraint ck_reconciliation_exceptions__timing check (resolution is distinct from 'timing_difference' or expected_resolution_on is not null),
  constraint ck_reconciliation_exceptions__resolution_note check (resolution_note is null or char_length(resolution_note) <= 1000),
  constraint ck_reconciliation_exceptions__seen check (last_seen_at >= first_seen_at)
);
create index ix_reconciliation_exceptions__status on pay.reconciliation_exceptions (status, severity);
create index ix_reconciliation_exceptions__provider_account_id on pay.reconciliation_exceptions (provider_account_id) where status <> 'resolved';
create index ix_reconciliation_exceptions__practitioner_id on pay.reconciliation_exceptions (practitioner_id) where status <> 'resolved';
comment on table pay.reconciliation_exceptions is 'class:mutable; scope:staff; retention:pay_operational. resolution_dr_id names a 18 decision record';
create trigger reconciliation_exceptions__set_audit_columns before insert or update on pay.reconciliation_exceptions
  for each row execute function platform.set_audit_columns();

create function pay.reconciliation_exceptions_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'PAY.RECONCILIATION_IMMUTABLE: reconciliation exceptions are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'open' then
      raise exception 'PAY.RECONCILIATION_TRANSITION_INVALID: an exception starts open' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.reconciliation_run_id, new.exception_type, new.severity, new.dedupe_key, new.first_seen_at)
     is distinct from (old.reconciliation_run_id, old.exception_type, old.severity, old.dedupe_key, old.first_seen_at) then
    raise exception 'PAY.RECONCILIATION_IMMUTABLE: an exception''s type and first sighting never change' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('open','investigating'), ('open','resolved'),
       ('investigating','resolved'), ('investigating','explained'), ('explained','resolved')) then
    raise exception 'PAY.RECONCILIATION_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if new.status = 'resolved' and old.status in ('open','explained') and new.resolution <> 'auto_matched' then
    raise exception 'PAY.RECONCILIATION_TRANSITION_INVALID: only a later run''s match resolves an unassigned exception'
      using errcode = 'P0001';
  end if;
  if old.status = 'resolved' and new is distinct from old then
    raise exception 'PAY.RECONCILIATION_TRANSITION_INVALID: a resolved exception is final' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger reconciliation_exceptions__guard before insert or update or delete on pay.reconciliation_exceptions
  for each row execute function pay.reconciliation_exceptions_guard();

-- PAY-I12: blocking reconciliation exceptions that stop a run's approval (on its provider accounts or practitioners).
create function pay.open_blocking_reconciliation_exceptions(p_pay_run_id uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int
    from pay.reconciliation_exceptions e
   where e.severity = 'blocking'
     and (e.status in ('open','investigating')
          or (e.status = 'explained' and (e.resolution <> 'timing_difference' or e.expected_resolution_on < current_date)))
     and exists (select 1 from pay.pay_run_items i
                  where i.pay_run_id = p_pay_run_id and i.status <> 'excluded'
                    and (i.provider_account_id = e.provider_account_id or i.practitioner_id = e.practitioner_id))
$$;

-- ---------------------------------------------------------------------------------------
-- Typed references for the M2 placeholders (17 §2.2.3, §2.2.5, §2.2.7)
-- ---------------------------------------------------------------------------------------
alter table pay.fx_rates add constraint fk_fx_rates__pay_run_id foreign key (pay_run_id) references pay.pay_runs (id);
create index ix_fx_rates__pay_run_id on pay.fx_rates (pay_run_id);
comment on table pay.fx_rates is 'class:append_only; scope:staff; retention:pay_operational';
alter table pay.gl_accounts add constraint fk_gl_accounts__provider_account_id
  foreign key (provider_account_id) references pay.provider_accounts (id);
comment on table pay.gl_accounts is 'class:mutable_reference (append + status only); scope:staff (practitioners read their own sub-ledger accounts); retention:pay_tax_records';
alter table pay.journal_postings add constraint fk_journal_postings__payout_attempt_id
  foreign key (payout_attempt_id) references pay.payout_attempts (id);
create index ix_journal_postings__payout_attempt_id on pay.journal_postings (payout_attempt_id);
comment on table pay.journal_postings is 'class:append_only; scope:staff; retention:pay_tax_records';
alter table pay.pay_line_events add constraint fk_pay_line_events__hold_id foreign key (hold_id) references pay.holds (id);
alter table pay.pay_line_events add constraint fk_pay_line_events__pay_run_id foreign key (pay_run_id) references pay.pay_runs (id);
alter table pay.pay_line_events add constraint fk_pay_line_events__payout_attempt_id
  foreign key (payout_attempt_id) references pay.payout_attempts (id);
create index ix_pay_line_events__hold_id on pay.pay_line_events (hold_id);
create index ix_pay_line_events__pay_run_id on pay.pay_line_events (pay_run_id);
comment on table pay.pay_line_events is 'class:append_only; scope:practitioner-private; retention:pay_tax_records';
alter table pay.pay_line_states add constraint fk_pay_line_states__hold_id foreign key (hold_id) references pay.holds (id);
alter table pay.pay_line_states add constraint fk_pay_line_states__pay_run_id foreign key (pay_run_id) references pay.pay_runs (id);
alter table pay.late_pay_incidents add constraint fk_late_pay_incidents__pay_run_item_id
  foreign key (pay_run_item_id) references pay.pay_run_items (id);
alter table pay.pay_disputes add constraint fk_pay_disputes__statement_id foreign key (statement_id) references pay.statements (id);

-- ---------------------------------------------------------------------------------------
-- PII tags, RLS, privileges
-- ---------------------------------------------------------------------------------------
select platform.tag_columns('pay.reconciliation_runs', 'internal');
select platform.tag_columns('pay.provider_report_lines', 'internal');
select platform.tag_columns('pay.reconciliation_matches', 'internal', '{"confirmed_by":"pii:indirect"}');
select platform.tag_columns('pay.provider_balance_snapshots', 'internal');
select platform.tag_columns('pay.reconciliation_exceptions', 'internal',
  '{"practitioner_id":"pii:indirect","resolved_by":"pii:indirect","resolution_note":"pii:indirect"}');

do $rls$
declare t text;
begin
  foreach t in array array['reconciliation_runs','provider_report_lines','reconciliation_matches','provider_balance_snapshots',
    'reconciliation_exceptions'] loop
    execute format('alter table pay.%I enable row level security', t);
    execute format('alter table pay.%I force row level security', t);
    execute format('create policy %I on pay.%I for select to app_system using (true)', t || '__select__system', t);
    execute format('create policy %I on pay.%I for select to writer_pay using (true)', t || '__select__writer', t);
    execute format('create policy %I on pay.%I for select to pay_owner using (true)', t || '__select__kernel', t);
    execute format('create policy %I on pay.%I for insert to writer_pay with check (true)', t || '__insert__writer', t);
    execute format('create policy %I on pay.%I for select to authenticated using ((select app.staff_can(''pay_journal:read'')) or (select app.staff_can(''pay_reconciliation:decide'')))',
                   t || '__select__staff', t);
  end loop;
end
$rls$;
create policy reconciliation_runs__update__writer on pay.reconciliation_runs for update to writer_pay using (true) with check (true);
create policy reconciliation_exceptions__update__writer on pay.reconciliation_exceptions
  for update to writer_pay using (true) with check (true);

revoke all on pay.reconciliation_runs, pay.provider_report_lines, pay.reconciliation_matches, pay.provider_balance_snapshots,
  pay.reconciliation_exceptions from public, anon, authenticated, app_system, app_retention;
grant select on pay.reconciliation_runs, pay.provider_report_lines, pay.reconciliation_matches, pay.provider_balance_snapshots,
  pay.reconciliation_exceptions to authenticated, app_system, writer_pay;
grant insert, update on pay.reconciliation_runs, pay.reconciliation_exceptions to writer_pay;
grant insert on pay.provider_report_lines, pay.reconciliation_matches, pay.provider_balance_snapshots to writer_pay;

select platform.apply_schema_ownership('pay');

revoke all on function pay.reconciliation_runs_guard() from public;
revoke all on function pay.reconciliation_exceptions_guard() from public;
revoke all on function pay.open_blocking_reconciliation_exceptions(uuid) from public;
grant execute on function pay.open_blocking_reconciliation_exceptions(uuid) to app_system, writer_pay;

-- PAY-I12: a run is not marked ready or approved while a blocking reconciliation exception touches its provider
-- accounts or practitioners (MarkPayRunReady and ApprovePayRun guards).
create function pay.pay_runs_reconciliation_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status in ('ready','approved') and new.status <> old.status
     and pay.open_blocking_reconciliation_exceptions(new.id) > 0 then
    raise exception 'PAY.RUN_HAS_BLOCKING_EXCEPTIONS: a blocking reconciliation exception touches this run' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger pay_runs__reconciliation_guard before update on pay.pay_runs
  for each row execute function pay.pay_runs_reconciliation_guard();
alter function pay.pay_runs_reconciliation_guard() owner to pay_owner;
revoke all on function pay.pay_runs_reconciliation_guard() from public;
