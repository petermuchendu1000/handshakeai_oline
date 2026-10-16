-- module: ledger
-- class: expand
-- forward-fix: both functions are read-only, so a wrong answer never changes a row; a disagreement with the
-- TypeScript serialiser is fixed by replacing `ledger.freeze_snapshot_canonical_json` with `create or replace`
-- in a later ledger migration — never by touching a frozen quarter's stored hashes, which are immutable.
--
-- `ledger.drill_verify_frozen_snapshots()` — the restore-drill check `ledger.drill.frozen_snapshots_verify`
-- (`33` §10.3, requested by `36` §3, registered in `tooling/ops/drill-checks.tsv` line 12). Without it
-- `restore-drill.sh` records the row `skipped` and the drill reads `incomplete`, never `passed`.
--
-- WHAT IT VERIFIES. `34` §5.2 item 3 and `33` §10.3: "every frozen quarter re-hashes to its `snapshot_sha256`"
-- (LED-4, C6). For every `ledger.quarter_freezes` row with `status = 'frozen'` it rebuilds the canonical
-- snapshot document from the frozen values still in the database and requires its SHA-256 to equal the stored
-- `snapshot_sha256`; it does the same for the post-suppression document and `public_snapshot_sha256`. A restore
-- that lost, duplicated or altered a `metric_values` row of a frozen quarter fails here.
--
-- RE-HASH, NOT RE-COMPUTE. The weekly job `ledger.verify_frozen_snapshots` (`20` §5.3) goes further: it re-runs
-- each freeze computation at its `as_of` and compares. That needs the metric functions and the reporting views
-- behind them, and it is a job, not a one-boolean SQL check. What the drill is asked for is the re-hash, and
-- the re-hash is what a restore can be wrong about: the computation inputs are other modules' rows, which the
-- same dump restored, while the freeze's own stored values are what the Ledger publishes.
--
-- THE CANONICAL DOCUMENT. `ledger.freeze_snapshot_canonical_json` is a faithful transcription of
-- `modules/ledger/src/domain/canonical.ts` (`canonicalSnapshot`) as `modules/ledger/src/commands/freeze.ts`
-- (`FreezeQuarter`) calls it — the function that produced the stored hashes. Point for point:
--
--   * cells come from `metric_values` of the `kind = 'freeze'` computations of the freeze's `current_run_id`,
--     which is what `listComputations({ runId, kinds: ['freeze'] })` + `listValuesOfComputations` return;
--   * `metric_key` is the metric definition's `key`, falling back to `metric_definition_id` when the definition
--     row is gone, exactly as `metric?.key ?? v.metric_definition_id`;
--   * every scalar is encoded as a JSON *string*, because `canonical.ts` encodes a number as
--     `JSON.stringify(String(value))` and the row mapper already casts `value_int`, `value_dec` and
--     `period_start` to text in SQL (`VALUE_COLS` in `modules/ledger/src/infra/computations.ts`), so
--     `numeric(18,6)` keeps its six decimals and the date keeps `YYYY-MM-DD`; `n` is an integer, hence `"3"`;
--   * a null `value_int` or `value_dec` is the JSON literal `null`;
--   * object keys are emitted in sorted order — component, metric_key, n, period_start, public_disclosure,
--     scope_key, scope_type, value_dec, value_int — because `encode` sorts `Object.keys`;
--   * the public document omits `public_disclosure` entirely and keeps only `public_disclosure = 'ok'` cells,
--     as `FreezeQuarter` builds `publicCells`;
--   * cells are ordered by (metric_key, scope_type, scope_key, component, period_start) under `collate "C"`,
--     which reproduces the byte comparison of `sortCells`'s `a < b` for the ASCII keys these columns hold
--     (`ck_metric_definitions__key` is `^LG-[A-Z0-9...]`, scope types are a fixed list);
--   * no whitespace, `[]` for an empty snapshot, and the hash is SHA-256 of the UTF-8 bytes.
--
-- THREE PLACES THIS COULD DISAGREE, all of which would show as a *failed* check rather than a false pass, and
-- none of which can arise from today's data: a non-ASCII `scope_key` or `component` (UTF-16 code-unit order
-- above the BMP differs from byte order); two cells of one freeze sharing all five sort keys, which leaves the
-- order to the input in TypeScript and to the planner here (`uq_metric_values__cell` makes that possible only
-- across two computations of the same metric in one freeze run); and a freeze run of more than 1000 freeze
-- computations, which `listComputations`'s `limit` would have truncated when the hash was first taken.
--
-- MEASURED, NOT ASSERTED. The transcription was checked against the real serialiser rather than reasoned
-- about: all 134 migrations were applied to a throwaway Postgres 16 cluster, a frozen 2026-Q1 was seeded with
-- four cells (a six-decimal `numeric`, an integer count, a suppressed cell whose `scope_key` holds `"` and `\`,
-- and a cell with both value columns null), and the same rows were fed to `canonicalSnapshot` from
-- `modules/ledger/src/domain/canonical.ts` through node. Both documents came out byte-identical, full and
-- public (`286578cf…ebd87e53` and `c6bf3e04…62d093a50`). Changing one decimal, and separately deleting one
-- frozen cell, each turned the check red.
--
-- WITH NO FROZEN QUARTER the check passes having verified nothing, the same way the generic row-count check
-- passes on an empty database. That is the honest reading of "every frozen quarter re-hashes"; it is recorded
-- here so nobody reads a green `ledger.drill.frozen_snapshots_verify` on a pre-launch dump as evidence that
-- the Ledger's hashes were checked.
--
-- Both functions are `security invoker`: they read exactly what the calling role may read. `app_system` holds
-- `__select__system` on every `ledger.*` table, and the drill runs as the throwaway stack's superuser, so
-- neither needs a new policy or a widened owner grant.

create or replace function ledger.freeze_snapshot_canonical_json(p_quarter_freeze_id uuid, p_public boolean)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce('[' || pg_catalog.string_agg(c.cell, ','
                    order by c.metric_key collate "C", c.scope_type collate "C", c.scope_key collate "C",
                             c.component collate "C", c.period_start collate "C") || ']', '[]')
    from (select coalesce(d.key, v.metric_definition_id::text) as metric_key,
                 v.scope_type, v.scope_key, v.component, v.period_start::text as period_start,
                 '{"component":' || pg_catalog.to_json(v.component)::text
                 || ',"metric_key":' || pg_catalog.to_json(coalesce(d.key, v.metric_definition_id::text))::text
                 || ',"n":' || pg_catalog.to_json(v.n::text)::text
                 || ',"period_start":' || pg_catalog.to_json(v.period_start::text)::text
                 || case when p_public then ''
                         else ',"public_disclosure":' || pg_catalog.to_json(v.public_disclosure)::text end
                 || ',"scope_key":' || pg_catalog.to_json(v.scope_key)::text
                 || ',"scope_type":' || pg_catalog.to_json(v.scope_type)::text
                 || ',"value_dec":' || coalesce(pg_catalog.to_json(v.value_dec::text)::text, 'null')
                 || ',"value_int":' || coalesce(pg_catalog.to_json(v.value_int::text)::text, 'null')
                 || '}' as cell
            from ledger.quarter_freezes f
            join ledger.metric_computations mc on mc.run_id = f.current_run_id and mc.kind = 'freeze'
            join ledger.metric_values v on v.computation_id = mc.id
            left join ledger.metric_definitions d on d.id = v.metric_definition_id
           where f.id = p_quarter_freeze_id
             and (not p_public or v.public_disclosure = 'ok')) c
$$;

comment on function ledger.freeze_snapshot_canonical_json(uuid, boolean) is
  'The canonical snapshot document of a quarter freeze (20 §2.2 "Canonical JSON", LED-4): a transcription of canonicalSnapshot in modules/ledger/src/domain/canonical.ts as FreezeQuarter calls it. p_public = true drops suppressed cells and the public_disclosure key, giving the document behind public_snapshot_sha256.';

create or replace function ledger.drill_verify_frozen_snapshots()
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_ok boolean := true;
  v_freeze record;
  v_snapshot text;
  v_public text;
begin
  for v_freeze in
    select f.id, f.quarter, f.snapshot_sha256::text as snapshot_sha256,
           f.public_snapshot_sha256::text as public_snapshot_sha256
      from ledger.quarter_freezes f
     where f.status = 'frozen'
     order by f.quarter
  loop
    v_snapshot := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
                    ledger.freeze_snapshot_canonical_json(v_freeze.id, false), 'UTF8')), 'hex');
    v_public := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
                  ledger.freeze_snapshot_canonical_json(v_freeze.id, true), 'UTF8')), 'hex');
    if v_snapshot is distinct from v_freeze.snapshot_sha256 then
      raise warning 'ledger.drill_verify_frozen_snapshots: % stores snapshot_sha256 %, re-hashes to %',
        v_freeze.quarter, coalesce(v_freeze.snapshot_sha256, 'null'), v_snapshot;
      v_ok := false;
    end if;
    if v_public is distinct from v_freeze.public_snapshot_sha256 then
      raise warning 'ledger.drill_verify_frozen_snapshots: % stores public_snapshot_sha256 %, re-hashes to %',
        v_freeze.quarter, coalesce(v_freeze.public_snapshot_sha256, 'null'), v_public;
      v_ok := false;
    end if;
  end loop;
  return v_ok;
end;
$$;

comment on function ledger.drill_verify_frozen_snapshots() is
  'Restore-drill check ledger.drill.frozen_snapshots_verify (33 §10.3, 36 §3, 34 §5.2 item 3): every frozen quarter re-hashes from its stored values to snapshot_sha256 and public_snapshot_sha256 (LED-4, C6). Read-only; a re-hash, not the weekly re-computation that ledger.verify_frozen_snapshots performs.';

revoke all on function ledger.freeze_snapshot_canonical_json(uuid, boolean) from public;
revoke all on function ledger.drill_verify_frozen_snapshots() from public;
grant execute on function ledger.freeze_snapshot_canonical_json(uuid, boolean),
  ledger.drill_verify_frozen_snapshots() to app_system, writer_ledger;

select platform.apply_schema_ownership('ledger');
