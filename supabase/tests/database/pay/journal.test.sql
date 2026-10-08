-- The pay journal (17 §2.2.7, §4.2, §10.1 PAY-I2, PAY-I3, PAY-I6, PAY-I7, PAY-I30) and the 90 §4.2 gate tests
-- pay.journal.practitioner_liability_never_negative, pay.journal.bypass_function_fails_at_commit and
-- pay.journal.no_posting_into_closed_period.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(40);

select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc2 \gset
insert into pay.accounting_periods (period_key) values (pay.period_key_of(now()));

-- Posts an entry as writer_pay (the one path in). p_extra overrides header fields.
create function pg_temp.je(p_type text, p_postings jsonb, p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v uuid;
begin
  perform set_config('role', 'writer_pay', true);
  v := pay.post_journal_entry(jsonb_build_object('entryType', p_type, 'sourceType', 'pay_line_event', 'sourceId', gen_random_uuid(),
         'idempotencyKey', 'test:' || gen_random_uuid(), 'descriptionCode', 'test.entry') || p_extra, p_postings);
  perform set_config('role', 'none', true);
  return v;
end $$;
-- One posting.
create function pg_temp.p(p_code text, p_dir text, p_amount bigint, p_prc uuid default null, p_ccy text default 'USD') returns jsonb
language sql as $$
  select jsonb_build_object('account', jsonb_strip_nulls(jsonb_build_object('code', p_code, 'currency', p_ccy, 'practitionerId', p_prc)),
                            'direction', p_dir, 'amountMinor', p_amount::text, 'currency', p_ccy)
$$;
create function pg_temp.balance(p_code text, p_prc uuid, p_ccy text default 'USD') returns bigint language sql as $$
  select coalesce((select b.balance_minor from pay.gl_accounts a join pay.gl_account_balances b on b.gl_account_id = a.id
                    where a.code = p_code and a.currency = p_ccy and a.practitioner_id is not distinct from p_prc), 0)
$$;
grant execute on all functions in schema pg_temp to public;

-- PAY-I2: balanced per currency, at least two postings, account currency.
select throws_like(format($$ select pg_temp.je('accrual', jsonb_build_array(pg_temp.p('5010','debit',100), pg_temp.p('2020','credit',90,%L))) $$, :'prc'),
                   'PAY.JOURNAL_UNBALANCED%', 'pay.journal.entry_balanced_per_currency: debits must equal credits');
select throws_like($$ select pg_temp.je('accrual', jsonb_build_array(pg_temp.p('5010','debit',100))) $$,
                   'PAY.JOURNAL_UNBALANCED%', 'pay.journal.entry_balanced_per_currency: an entry needs at least two postings');
select throws_like(format($$ select pg_temp.je('accrual', jsonb_build_array(pg_temp.p('5010','debit',100), pg_temp.p('2020','credit',100,%L,'EUR'))) $$, :'prc'),
                   'PAY.JOURNAL_UNBALANCED%', 'pay.journal.entry_balanced_per_currency: balance is per currency, not across currencies');
select lives_ok(format($$ select pg_temp.je('accrual', jsonb_build_array(pg_temp.p('5010','debit',100), pg_temp.p('2020','credit',100,%1$L),
                                                                          pg_temp.p('5010','debit',70,null,'EUR'), pg_temp.p('2020','credit',70,%1$L,'EUR'))) $$, :'prc'),
                'pay.journal.entry_balanced_per_currency: two balanced currency legs post');
select throws_like(format($$ select pg_temp.je('accrual', jsonb_build_array(
                     jsonb_build_object('glAccountId', (select id from pay.gl_accounts where code = '2020' and currency = 'USD' and practitioner_id = %L),
                                        'direction', 'credit', 'amountMinor', '5', 'currency', 'EUR'),
                     pg_temp.p('5010','debit',5,null,'EUR'))) $$, :'prc'),
                   'PAY.ACCOUNT_CURRENCY_MISMATCH%', 'pay.journal.entry_balanced_per_currency: a posting is in its account''s currency');
select throws_like($$ select pg_temp.je('accrual', jsonb_build_array(pg_temp.p('7777','debit',1), pg_temp.p('5010','credit',1))) $$,
                   'PAY.ACCOUNT_INVALID%', 'pay.journal.entry_balanced_per_currency: accounts come from the chart only');
select throws_like($$ select pg_temp.je('accrual', jsonb_build_array(pg_temp.p('2020','credit',1), pg_temp.p('5010','debit',1))) $$,
                   '%ck_gl_accounts__practitioner%', 'pay.journal.entry_balanced_per_currency: a practitioner liability names its practitioner');

-- Idempotency.
select pg_temp.je('accrual', jsonb_build_array(pg_temp.p('5010','debit',900), pg_temp.p('2020','credit',900,:'prc')),
                  '{"idempotencyKey":"ple:fixed-key"}') as je1 \gset
select is(pg_temp.je('accrual', jsonb_build_array(pg_temp.p('5010','debit',900), pg_temp.p('2020','credit',900,:'prc')),
                     '{"idempotencyKey":"ple:fixed-key"}'), :'je1'::uuid,
          'pay.journal.entry_balanced_per_currency: the idempotency key returns the posted entry');
select is(pg_temp.balance('2020', :'prc'), 1000::bigint, 'pay.journal.balance_projection_matches_postings: 2020 holds 100 + 900');

-- PAY-I3: practitioner liabilities never go negative.
select throws_like(format($$ select pg_temp.je('inclusion', jsonb_build_array(pg_temp.p('2020','debit',1500,%1$L), pg_temp.p('2040','credit',1500,%1$L))) $$, :'prc'),
                   'PAY.BALANCE_WOULD_GO_NEGATIVE%', 'pay.journal.practitioner_liability_never_negative: moving more than is owed is refused');
select throws_like(format($$ select pg_temp.je('acceptance', jsonb_build_array(pg_temp.p('2010','debit',1,%1$L), pg_temp.p('2020','credit',1,%1$L))) $$, :'prc2'),
                   'PAY.BALANCE_WOULD_GO_NEGATIVE%', 'pay.journal.practitioner_liability_never_negative: an empty 2010 cannot be debited');
select lives_ok(format($$ select pg_temp.je('inclusion', jsonb_build_array(pg_temp.p('2020','debit',1000,%1$L), pg_temp.p('2040','credit',1000,%1$L))) $$, :'prc'),
                'pay.journal.practitioner_liability_never_negative: moving exactly what is owed posts');
select results_eq(format($$ select pg_temp.balance('2020', %1$L), pg_temp.balance('2040', %1$L) $$, :'prc'), $$ values (0::bigint, 1000::bigint) $$,
                  'pay.journal.practitioner_liability_never_negative: balances after the move');
select throws_like(format($$ update pay.gl_account_balances set debit_total_minor = debit_total_minor + 1, balance_minor = balance_minor - 1
                             where gl_account_id = (select id from pay.gl_accounts where code = '2020' and currency = 'USD' and practitioner_id = %L) $$, :'prc'),
                   'PAY.BALANCE_WOULD_GO_NEGATIVE%', 'pay.journal.practitioner_liability_never_negative: the projection itself refuses a negative liability');
select throws_like(format($$ update pay.gl_account_balances set debit_total_minor = debit_total_minor + 5
                             where gl_account_id = (select id from pay.gl_accounts where code = '2040' and currency = 'USD' and practitioner_id = %L) $$, :'prc'),
                   'PAY.BALANCE_PROJECTION_INCONSISTENT%', 'pay.journal.balance_projection_matches_postings: totals and balance stay consistent');
select ok(not exists (
  select 1 from pay.gl_account_balances b join pay.gl_accounts a on a.id = b.gl_account_id
   where b.debit_total_minor <> (select coalesce(sum(p.amount_minor), 0) from pay.journal_postings p where p.gl_account_id = a.id and p.direction = 'debit')
      or b.credit_total_minor <> (select coalesce(sum(p.amount_minor), 0) from pay.journal_postings p where p.gl_account_id = a.id and p.direction = 'credit')),
  'pay.journal.balance_projection_matches_postings: every balance is the fold of its postings');

-- 5900 takes only entries that carry a (fraud-finding) Decision Record.
select throws_like($$ select pg_temp.je('forfeiture', jsonb_build_array(pg_temp.p('5010','debit',1), pg_temp.p('5900','credit',1))) $$,
                   'PAY.FORFEIT_REQUIRES_FRAUD_FINDING%', 'pay.c5.no_negative_without_fraud_finding: a forfeiture entry without its DR is refused');
select throws_like($$ select pg_temp.je('inclusion', jsonb_build_array(pg_temp.p('5010','debit',1), pg_temp.p('5900','credit',1))) $$,
                   'PAY.FORFEIT_REQUIRES_FRAUD_FINDING%', 'pay.c5.no_negative_without_fraud_finding: no posting to 5900 without a fraud-finding DR');

-- PAY-I6: corrections by reversal; an entry is reversed at most once; a reversal is never reversed.
select pg_temp.je('accrual', jsonb_build_array(pg_temp.p('5010','debit',50), pg_temp.p('2020','credit',50,:'prc2'))) as je2 \gset
select tests.act_as_writer('pay');
select pay.reverse_journal_entry(:'je2', 'rev:je2', gen_random_uuid()) as rev1 \gset
select tests.reset_actor();
select results_eq(format($$ select gl_account_id, case direction when 'debit' then 'credit' else 'debit' end, amount_minor
                              from pay.journal_postings where journal_entry_id = %L order by 1, 2 $$, :'je2'),
                  format($$ select gl_account_id, direction, amount_minor from pay.journal_postings where journal_entry_id = %L order by 1, 2 $$, :'rev1'),
                  'pay.journal.reversal_mirrors_entry: the reversal posts the mirror image');
select tests.act_as_writer('pay');
select throws_like(format($$ select pay.reverse_journal_entry(%L, 'rev:je2:again', gen_random_uuid()) $$, :'je2'),
                   'PAY.ENTRY_ALREADY_REVERSED%', 'pay.journal.reversed_at_most_once: a second reversal is refused');
select throws_like(format($$ select pay.reverse_journal_entry(%L, 'rev:rev1', gen_random_uuid()) $$, :'rev1'),
                   'PAY.REVERSAL_NOT_REVERSIBLE%', 'pay.journal.reversed_at_most_once: a reversal is never reversed');
select throws_like(format($$ select pay.reverse_journal_entry(%L, 'rev:je1', gen_random_uuid()) $$, :'je1'),
                   'PAY.BALANCE_WOULD_GO_NEGATIVE%', 'pay.journal.practitioner_liability_never_negative: a reversal cannot overdraw a liability already moved on');
select tests.reset_actor();
select throws_like(format($$ select pg_temp.je('reversal', jsonb_build_array(pg_temp.p('5010','credit',1), pg_temp.p('2020','debit',1,%L)),
                                               jsonb_build_object('reversesEntryId', (select id from pay.journal_entries where entry_type = 'accrual' and posting_count = 4))) $$, :'prc2'),
                   'PAY.REVERSAL_NOT_MIRROR%', 'pay.journal.reversal_mirrors_entry: a partial reversal is refused');

-- PAY-I7: no posting into a closed (or closing, or unopened) period; closed-period corrections post now.
insert into pay.accounting_periods (period_key, status, closed_by, close_dr_id, trial_balance_sha256)
values (pay.period_key_of(now() - interval '1 month'), 'open', null, null, null);
update pay.accounting_periods set status = 'closing' where period_key = pay.period_key_of(now() - interval '1 month');
select throws_like(format($$ select pg_temp.je('accrual', jsonb_build_array(pg_temp.p('5010','debit',10), pg_temp.p('2020','credit',10,%L)),
                                               jsonb_build_object('effectiveAt', now() - interval '1 month')) $$, :'prc2'),
                   'PAY.PERIOD_CLOSED%', 'pay.journal.no_posting_into_closed_period: a closing period takes no postings');
update pay.accounting_periods set status = 'closed', closed_by = gen_random_uuid(), close_dr_id = gen_random_uuid(),
       trial_balance_sha256 = repeat('a', 64) where period_key = pay.period_key_of(now() - interval '1 month');
select throws_like(format($$ select pg_temp.je('accrual', jsonb_build_array(pg_temp.p('5010','debit',10), pg_temp.p('2020','credit',10,%L)),
                                               jsonb_build_object('effectiveAt', now() - interval '1 month')) $$, :'prc2'),
                   'PAY.PERIOD_CLOSED%', 'pay.journal.no_posting_into_closed_period: a closed period takes no postings');
select throws_like(format($$ select pg_temp.je('accrual', jsonb_build_array(pg_temp.p('5010','debit',10), pg_temp.p('2020','credit',10,%L)),
                                               jsonb_build_object('effectiveAt', now() - interval '3 months')) $$, :'prc2'),
                   'PAY.PERIOD_NOT_OPEN%', 'pay.journal.no_posting_into_closed_period: no open period, no posting');
select lives_ok(format($$ select pg_temp.je('correction', jsonb_build_array(pg_temp.p('5010','debit',10), pg_temp.p('2020','credit',10,%L)),
                                            jsonb_build_object('correctsPeriodKey', pay.period_key_of(now() - interval '1 month'), 'decisionRecordId', gen_random_uuid())) $$, :'prc2'),
                'pay.journal.no_posting_into_closed_period: a correction of a closed period posts in the current period');
select throws_like($$ update pay.accounting_periods set status = 'open' where period_key = pay.period_key_of(now() - interval '1 month') $$,
                   'PAY.PERIOD_CLOSED%', 'pay.journal.no_posting_into_closed_period: a closed period never reopens');
select throws_like($$ insert into pay.journal_entries (entry_type, effective_at, period_key, source_type, source_id, idempotency_key,
                                                         description_code, posting_count, row_sha256)
                      values ('accrual', now(), pay.period_key_of(now() - interval '1 month'), 'manual', gen_random_uuid(), 'x', 'test.entry', 2, repeat('0', 64)) $$,
                   '%ck_journal_entries__%', 'pay.journal.no_posting_into_closed_period: period_key always matches effective_at');

-- Bypass: writer_pay holds no INSERT on the journal; a direct insert that skips the function fails at commit.
select tests.act_as_writer('pay');
select throws_like($$ insert into pay.journal_entries (entry_type, effective_at, period_key, source_type, source_id, idempotency_key,
                                                         description_code, posting_count, row_sha256)
                      values ('accrual', now(), pay.period_key_of(now()), 'pay_line_event', gen_random_uuid(), 'bypass', 'test.entry', 2, repeat('0', 64)) $$,
                   '%permission denied%', 'pay.journal.bypass_function_fails_at_commit: writer_pay cannot insert journal entries');
select tests.reset_actor();
savepoint bypass;
insert into pay.journal_entries (id, entry_type, effective_at, period_key, source_type, source_id, idempotency_key,
                                 description_code, posting_count, row_sha256)
values ('0192f2a0-0000-7000-8000-0000000b0001', 'accrual', now(), pay.period_key_of(now()), 'pay_line_event', gen_random_uuid(),
        'bypass:1', 'test.entry', 2, repeat('0', 64));
insert into pay.journal_postings (journal_entry_id, line_no, gl_account_id, direction, amount_minor, currency)
select '0192f2a0-0000-7000-8000-0000000b0001', n, a.id, d, 50, 'USD'
  from (values (1, '5010', 'debit'), (2, '5200', 'credit')) as v(n, code, d)
  join pay.gl_accounts a on a.code = v.code and a.currency = 'USD' and a.practitioner_id is null
 where v.code = '5010';
select throws_like($$ set constraints all immediate $$, 'PAY.JOURNAL_UNBALANCED%',
                   'pay.journal.bypass_function_fails_at_commit: a one-legged entry fails at commit');
rollback to savepoint bypass;
savepoint bypass2;
insert into pay.journal_entries (id, entry_type, effective_at, period_key, source_type, source_id, idempotency_key,
                                 description_code, posting_count, row_sha256)
values ('0192f2a0-0000-7000-8000-0000000b0002', 'accrual', now(), pay.period_key_of(now()), 'pay_line_event', gen_random_uuid(),
        'bypass:2', 'test.entry', 2, repeat('0', 64));
insert into pay.journal_postings (journal_entry_id, line_no, gl_account_id, direction, amount_minor, currency)
values ('0192f2a0-0000-7000-8000-0000000b0002', 1, (select id from pay.gl_accounts where code = '5010' and currency = 'USD'), 'debit', 50, 'USD'),
       ('0192f2a0-0000-7000-8000-0000000b0002', 2, (select id from pay.gl_accounts where code = '5010' and currency = 'USD'), 'credit', 40, 'USD');
select throws_like($$ set constraints all immediate $$, 'PAY.JOURNAL_UNBALANCED%',
                   'pay.journal.bypass_function_fails_at_commit: an unbalanced direct insert fails at commit');
rollback to savepoint bypass2;
savepoint header_only;
insert into pay.journal_entries (entry_type, effective_at, period_key, source_type, source_id, idempotency_key,
                                 description_code, posting_count, row_sha256)
values ('accrual', now(), pay.period_key_of(now()), 'pay_line_event', gen_random_uuid(), 'bypass:3', 'test.entry', 2, repeat('0', 64));
select throws_like($$ set constraints all immediate $$, 'PAY.JOURNAL_UNBALANCED%',
                   'pay.journal.bypass_function_fails_at_commit: an entry without postings fails at commit');
rollback to savepoint header_only;
select lives_ok($$ set constraints all immediate $$, 'pay.journal.bypass_function_fails_at_commit: entries posted by the function pass the commit check');

-- PAY-I1 / PAY-I30: journal tables are append-only and cannot be truncated.
select tests.assert_append_only('pay.journal_entries');
select tests.assert_append_only('pay.journal_postings');

select * from finish();
rollback;
