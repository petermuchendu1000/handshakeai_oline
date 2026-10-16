-- module: pay
-- class: expand
-- forward-fix: both checks are read-only, so a wrong answer never changes a row; a faulty version is replaced
-- with `create or replace` in a later pay migration.
--
-- The two restore-drill checks 17 owes `33` §10.3, requested by `36` §3 and registered in
-- `tooling/ops/drill-checks.tsv` lines 10 and 11:
--
--   pay.drill.journal_balanced             select pay.drill_journal_balanced()
--   pay.drill.statements_rederive_sample   select pay.drill_statements_rederive_sample(0.02)
--
-- `restore-drill.sh` step 5 runs a row only when its function resolves; a missing function is recorded
-- `skipped` and the drill reads `incomplete`, never `passed`, so without these two the monthly drill could not
-- pass and SLO-15 / AL-13 could not be satisfied. Each must return exactly one boolean. On failure they
-- `raise warning` with the offending rows, which the runner captures (it reads stdout and stderr together) and
-- stores as the check's `detail`; on success they are silent, because any output other than `t` is a failure.
--
-- ---------------------------------------------------------------------------------------------------------
-- 1. pay.drill_journal_balanced() — PAY-I2 and PAY-I3 over the whole restored journal
-- ---------------------------------------------------------------------------------------------------------
-- `33` §10.3: "Every journal entry balances per currency and balances equal the fold of postings (PAY-I2, I3)".
-- Six set-based predicates, the first five being PAY-I2 and the last two PAY-I3:
--
--   (a) `journal_entries.posting_count` equals the postings actually present, and is at least two.
--   (b) every posting amount is positive.
--   (c) every posting's currency equals its GL account's currency.
--   (d) per (entry, currency), the sum of debits equals the sum of credits.
--   (e) every posting's entry exists (a restore that lost `journal_entries` rows leaves orphan postings; the
--       FK is validated by `pg_restore`, but the drill restores with `session_replication_role = replica`,
--       which is exactly the mode in which a missing parent would pass unnoticed).
--   (f) `gl_account_balances` equals the fold of postings per account: `debit_total_minor`,
--       `credit_total_minor` and the `normal_side` fold in `balance_minor`; an account with postings and no
--       projection row counts as a mismatch.
--   (g) no account with `allow_negative = false` holds a negative balance.
--
-- Deliberately NOT checked here: `journal_entries.row_sha256`. `pay.post_journal_entry` hashes a canonical
-- object built from the *command's input* (`amount_minor` as a string, `source_id` and `pay_line_id` as the
-- text the caller passed, `postings` with the input's own key set), not from the stored rows. Re-deriving it
-- from the table would be a second, differently-shaped serialiser whose first disagreement would report a
-- sound journal as corrupt — a false red in the one check whose job is to be trusted. The entry hash belongs
-- to the nightly `pay.reconcile_ledger_integrity` job (`17` §4 `ledger_integrity`), which has the input shape;
-- this function verifies the arithmetic invariants `33` §10.3 actually names.
--
-- ---------------------------------------------------------------------------------------------------------
-- 2. pay.drill_statements_rederive_sample(numeric) — PAY-I21 (C6)
-- ---------------------------------------------------------------------------------------------------------
-- `33` §10.3: "A 2% sample of statements re-derives to its `document_sha256` (PAY-I21)". The re-derivation
-- itself is `pay.statement_document_sha256(uuid)` over `pay.statement_canonical_json(uuid)`, created in
-- `20261008800800_pay_create_runs_payouts_and_statements.sql` — the same function the insert guard
-- `statements__hash_check` and the nightly re-derivation use, so the drill cannot disagree with publication.
-- The sample is a fresh random `ceil(fraction × count)` rows (at least one when any statement exists), not a
-- fixed hash-bucket sample, so successive drills cover different statements rather than re-checking the same
-- ones for ever. The second half of PAY-I21 — every `statement_documents.content_sha256` equals its
-- statement's `document_sha256` — needs no hashing, so it is checked over every row rather than a sample.

create or replace function pay.drill_journal_balanced()
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_ok boolean := true;
  v_detail text;
begin
  -- (a) header posting_count against the postings present, and the two-posting minimum.
  select pg_catalog.string_agg(x.detail, '; ') into v_detail
    from (select pg_catalog.format('entry %s says %s postings, has %s', e.id, e.posting_count, p.n) as detail
            from pay.journal_entries e
            join (select j.journal_entry_id as id, pg_catalog.count(*) as n
                    from pay.journal_postings j group by j.journal_entry_id) p on p.id = e.id
           where p.n <> e.posting_count or p.n < 2
           limit 5) x;
  if v_detail is not null then
    raise warning 'pay.drill_journal_balanced: posting_count mismatch: %', v_detail;
    v_ok := false;
  end if;

  select pg_catalog.string_agg(x.detail, '; ') into v_detail
    from (select pg_catalog.format('entry %s has no postings', e.id) as detail
            from pay.journal_entries e
           where not exists (select 1 from pay.journal_postings j where j.journal_entry_id = e.id)
           limit 5) x;
  if v_detail is not null then
    raise warning 'pay.drill_journal_balanced: entries without postings: %', v_detail;
    v_ok := false;
  end if;

  -- (b) positive amounts.
  select pg_catalog.string_agg(x.detail, '; ') into v_detail
    from (select pg_catalog.format('posting %s of entry %s is %s', p.id, p.journal_entry_id, p.amount_minor) as detail
            from pay.journal_postings p
           where p.amount_minor <= 0
           limit 5) x;
  if v_detail is not null then
    raise warning 'pay.drill_journal_balanced: non-positive posting amounts: %', v_detail;
    v_ok := false;
  end if;

  -- (c) posting currency equals its account's currency.
  select pg_catalog.string_agg(x.detail, '; ') into v_detail
    from (select pg_catalog.format('posting %s is %s on account %s (%s)', p.id, p.currency, a.code, a.currency) as detail
            from pay.journal_postings p
            join pay.gl_accounts a on a.id = p.gl_account_id
           where p.currency <> a.currency
           limit 5) x;
  if v_detail is not null then
    raise warning 'pay.drill_journal_balanced: posting currency differs from its account: %', v_detail;
    v_ok := false;
  end if;

  -- (d) debits equal credits per entry and currency.
  select pg_catalog.string_agg(x.detail, '; ') into v_detail
    from (select pg_catalog.format('entry %s %s: debits %s, credits %s', s.journal_entry_id, s.currency, s.d, s.c) as detail
            from (select p.journal_entry_id, p.currency,
                         pg_catalog.sum(case when p.direction = 'debit' then p.amount_minor else 0 end) as d,
                         pg_catalog.sum(case when p.direction = 'credit' then p.amount_minor else 0 end) as c
                    from pay.journal_postings p
                   group by p.journal_entry_id, p.currency) s
           where s.d <> s.c
           limit 5) x;
  if v_detail is not null then
    raise warning 'pay.drill_journal_balanced: unbalanced entries: %', v_detail;
    v_ok := false;
  end if;

  -- (e) no orphan postings.
  select pg_catalog.string_agg(x.detail, '; ') into v_detail
    from (select pg_catalog.format('posting %s names missing entry %s', p.id, p.journal_entry_id) as detail
            from pay.journal_postings p
           where not exists (select 1 from pay.journal_entries e where e.id = p.journal_entry_id)
           limit 5) x;
  if v_detail is not null then
    raise warning 'pay.drill_journal_balanced: postings without an entry: %', v_detail;
    v_ok := false;
  end if;

  -- (f) the balance projection is the fold of the postings (PAY-I3).
  select pg_catalog.string_agg(x.detail, '; ') into v_detail
    from (select pg_catalog.format('account %s (%s): projection d=%s c=%s b=%s, fold d=%s c=%s b=%s%s',
                   t.code, t.currency, t.bd, t.bc, t.bb, t.fd, t.fc, t.fb,
                   case when t.has_projection then '' else ' (no gl_account_balances row)' end) as detail
            from (select a.code, a.currency, (b.gl_account_id is not null) as has_projection,
                         coalesce(b.debit_total_minor, 0) as bd, coalesce(b.credit_total_minor, 0) as bc,
                         coalesce(b.balance_minor, 0) as bb,
                         coalesce(f.d, 0) as fd, coalesce(f.c, 0) as fc,
                         case when a.normal_side = 'debit' then coalesce(f.d, 0) - coalesce(f.c, 0)
                              else coalesce(f.c, 0) - coalesce(f.d, 0) end as fb
                    from pay.gl_accounts a
                    left join (select p.gl_account_id,
                                      pg_catalog.sum(case when p.direction = 'debit' then p.amount_minor else 0 end) as d,
                                      pg_catalog.sum(case when p.direction = 'credit' then p.amount_minor else 0 end) as c
                                 from pay.journal_postings p
                                group by p.gl_account_id) f on f.gl_account_id = a.id
                    left join pay.gl_account_balances b on b.gl_account_id = a.id) t
           where (t.has_projection and (t.bd <> t.fd or t.bc <> t.fc or t.bb <> t.fb))
              or (not t.has_projection and (t.fd <> 0 or t.fc <> 0))
           limit 5) x;
  if v_detail is not null then
    raise warning 'pay.drill_journal_balanced: balance projection is not the fold of postings: %', v_detail;
    v_ok := false;
  end if;

  -- (g) accounts that may not go negative are not negative (PAY-I3).
  select pg_catalog.string_agg(x.detail, '; ') into v_detail
    from (select pg_catalog.format('account %s (%s) is %s', a.code, a.currency, b.balance_minor) as detail
            from pay.gl_account_balances b
            join pay.gl_accounts a on a.id = b.gl_account_id
           where not a.allow_negative and b.balance_minor < 0
           limit 5) x;
  if v_detail is not null then
    raise warning 'pay.drill_journal_balanced: negative balance on an allow_negative = false account: %', v_detail;
    v_ok := false;
  end if;

  return v_ok;
end;
$$;

comment on function pay.drill_journal_balanced() is
  'Restore-drill check pay.drill.journal_balanced (33 §10.3, 36 §3): PAY-I2 (postings present, positive, in the account currency, debits = credits per entry and currency) and PAY-I3 (gl_account_balances is the fold of postings; no negative balance where allow_negative is false) over the whole restored journal. Read-only. The entry row_sha256 belongs to pay.reconcile_ledger_integrity, which has the posting input shape.';

create or replace function pay.drill_statements_rederive_sample(p_fraction numeric default 0.02)
returns boolean
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_ok boolean := true;
  v_total bigint;
  v_sample int;
  v_detail text;
begin
  if p_fraction is null or p_fraction <= 0 or p_fraction > 1 then
    raise exception 'PAY.DRILL_FRACTION_INVALID: p_fraction must be greater than 0 and at most 1, not %', p_fraction
      using errcode = 'P0001';
  end if;

  select pg_catalog.count(*) into v_total from pay.statements s;
  if v_total > 0 then
    v_sample := greatest(1, pg_catalog.ceil(v_total * p_fraction)::int);
    select pg_catalog.string_agg(x.detail, '; ') into v_detail
      from (select pg_catalog.format('statement %s stores %s, re-derives %s', s.id, s.document_sha256, s.derived) as detail
              from (select t.id, t.document_sha256::text as document_sha256,
                           pay.statement_document_sha256(t.id) as derived
                      from (select u.id, u.document_sha256 from pay.statements u
                             order by pg_catalog.random() limit v_sample) t) s
             where s.document_sha256 is distinct from s.derived
             limit 5) x;
    if v_detail is not null then
      raise warning 'pay.drill_statements_rederive_sample: % of % statements sampled; document_sha256 does not re-derive: %',
        v_sample, v_total, v_detail;
      v_ok := false;
    end if;
  end if;

  -- PAY-I21 second clause: a rendering carries its statement's content hash. No hashing, so every row.
  select pg_catalog.string_agg(x.detail, '; ') into v_detail
    from (select pg_catalog.format('document %s of statement %s carries %s, statement has %s',
                   d.id, d.statement_id, d.content_sha256, s.document_sha256) as detail
            from pay.statement_documents d
            join pay.statements s on s.id = d.statement_id
           where d.content_sha256 <> s.document_sha256
           limit 5) x;
  if v_detail is not null then
    raise warning 'pay.drill_statements_rederive_sample: statement document content_sha256 mismatch: %', v_detail;
    v_ok := false;
  end if;

  select pg_catalog.string_agg(x.detail, '; ') into v_detail
    from (select pg_catalog.format('document %s names missing statement %s', d.id, d.statement_id) as detail
            from pay.statement_documents d
           where not exists (select 1 from pay.statements s where s.id = d.statement_id)
           limit 5) x;
  if v_detail is not null then
    raise warning 'pay.drill_statements_rederive_sample: statement documents without a statement: %', v_detail;
    v_ok := false;
  end if;

  return v_ok;
end;
$$;

comment on function pay.drill_statements_rederive_sample(numeric) is
  'Restore-drill check pay.drill.statements_rederive_sample (33 §10.3, 36 §3): a random p_fraction sample of pay.statements re-derives to document_sha256 through pay.statement_document_sha256, and every statement_documents.content_sha256 equals its statement hash (PAY-I21, C6). Read-only.';

revoke all on function pay.drill_journal_balanced() from public;
revoke all on function pay.drill_statements_rederive_sample(numeric) from public;
grant execute on function pay.drill_journal_balanced(), pay.drill_statements_rederive_sample(numeric)
  to app_system, writer_pay;

select platform.apply_schema_ownership('pay');
