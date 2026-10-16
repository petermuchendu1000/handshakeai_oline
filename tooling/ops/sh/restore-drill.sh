#!/usr/bin/env bash
# Automated monthly restore drill (33 §10.3, `35` R-130): restore the latest verified daily dump
# into a throwaway local Supabase stack, re-apply the deletion replay log, run the drill checks and
# write a results file for platform.record_restore_drill.
#
# Environment:
#   DRILL_DATABASE_URL         superuser URL of the throwaway stack (never a hosted project)
#   BACKUP_AGE_DRILL_IDENTITY  drill private key (Doppler `backup`)
#   R2_BACKUP_ACCESS_KEY_ID, R2_BACKUP_SECRET_ACCESS_KEY, R2_ENDPOINT, R2_BACKUP_BUCKET
#   PG_BIN                     PostgreSQL client bin directory (pg-client.sh)
#   DRILL_PREFIX (optional)    e.g. db/daily/2026/10/08; default: newest daily with a manifest
#   DRILL_RESULTS (optional)   output path; default $DRILL_WORKDIR/drill-results.json
#   SUPABASE_CLI (optional)    command that runs the Supabase CLI, e.g. "pnpm exec supabase", for
#                              the catalogue pgTAP tests
# Exit: 0 when the drill passed or is incomplete (skipped checks; a warning), 1 when any check failed.
source "$(dirname "$0")/lib.sh"

require_env DRILL_DATABASE_URL BACKUP_AGE_DRILL_IDENTITY PG_BIN R2_ENDPOINT
case "$DRILL_DATABASE_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) die "DRILL_DATABASE_URL must point at a local throwaway stack" ;;
esac
bucket="${R2_BACKUP_BUCKET:-pantheons-backups}"
ops_dir="$(cd "$(dirname "$0")/.." && pwd)"
root="$(git rev-parse --show-toplevel)"
work="${DRILL_WORKDIR:-$(mktemp -d)}"
mkdir -p "$work"
chmod 700 "$work"
umask 077
results="${DRILL_RESULTS:-$work/drill-results.json}"
started_epoch="$(date -u +%s)"
started_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
db=("$PG_BIN/psql" "$DRILL_DATABASE_URL" -X -q -t -A -v ON_ERROR_STOP=1)
tests='[]'
record() { # record ID STATUS DETAIL
  tests="$(jq --arg id "$1" --arg s "$2" --arg d "$3" '. + [{id:$id,status:$s,detail:$d}]' <<< "$tests")"
  log "$1: $2${3:+ ($3)}"
}

# 1. Choose and fetch the restore point.
prefix="${DRILL_PREFIX:-}"
if [[ -z "$prefix" ]]; then
  prefix="$(r2 s3 ls --recursive "s3://$bucket/db/daily/" | awk '{print $4}' | grep '/manifest.json$' | sort | tail -n 1 | sed 's#/manifest.json$##')"
  [[ -n "$prefix" ]] || die "no daily backup with a manifest found in $bucket"
fi
log "restore point: $prefix"
r2 s3 cp --only-show-errors "s3://$bucket/$prefix/manifest.json" "$work/manifest.json"
printf '%s\n' "$BACKUP_AGE_DRILL_IDENTITY" > "$work/drill.key"
for f in $(jq -r '.files[].name' "$work/manifest.json"); do
  r2 s3 cp --only-show-errors "s3://$bucket/$prefix/$f" "$work/$f"
  [[ "$(sha256_of "$work/$f")" == "$(jq -r --arg n "$f" '.files[] | select(.name == $n) | .sha256' "$work/manifest.json")" ]] || die "hash mismatch: $f"
  age --decrypt -i "$work/drill.key" "$work/$f" | zstd -q -d -c > "$work/${f%.zst.age}"
done
rm -f "$work/drill.key"
snapshot_at="$(jq -r '.snapshot_at // .created_at' "$work/manifest.json")"

# 2. Restore roles, then the database with insert triggers disabled (session_replication_role).
allowed="$ops_dir/drill-allowed-errors.txt"
filter_errors() { grep -E 'ERROR|error:' "$1" | grep -Ev -f <(grep -vE '^\s*(#|$)' "$allowed") || true; }
"$PG_BIN/psql" "$DRILL_DATABASE_URL" -X -q -f "$work/roles.sql" > "$work/roles.log" 2>&1 || true
PGOPTIONS='-c session_replication_role=replica' "$PG_BIN/pg_restore" --dbname="$DRILL_DATABASE_URL" \
  --clean --if-exists --no-comments "$work/db.dump" > "$work/restore.log" 2>&1 || true
unexpected="$( { filter_errors "$work/roles.log"; filter_errors "$work/restore.log"; } | head -n 20)"
if [[ -z "$unexpected" ]]; then
  record platform.drill.restore_completes passed ""
else
  record platform.drill.restore_completes failed "$(printf '%s' "$unexpected" | head -c 1500)"
fi

# 3. Row counts against the manifest (exact: the manifest was taken in the dump's snapshot).
"${db[@]}" -c "select coalesce(json_object_agg(n.nspname || '.' || c.relname, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::bigint), '{}'::json) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and not c.relispartition and n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg_toast%';" > "$work/counts.json"
mismatch="$(jq -r --slurpfile now "$work/counts.json" '.row_counts | to_entries[] | select(($now[0][.key] // -1) != .value) | "\(.key): manifest \(.value), restored \($now[0][.key] // "missing")"' "$work/manifest.json" | head -n 20)"
if [[ -z "$mismatch" ]]; then
  record platform.drill.row_counts_match_manifest passed "$(jq '.row_counts | length' "$work/manifest.json") tables"
else
  record platform.drill.row_counts_match_manifest failed "$mismatch"
fi

# 4. Deletion replay: every entry executed after the dump's snapshot is re-applied before any
#    check reads data (34 §5.2 item 5). Entries exist only once 26's mirror consumer runs.
snapshot_day="${snapshot_at:0:10}"
: > "$work/replay.jsonl"
while read -r key; do
  day="$(sed -nE 's#^deletion-replay/([0-9]{4})/([0-9]{2})/([0-9]{2})/.*#\1-\2-\3#p' <<< "$key")"
  [[ -n "$day" && ! "$day" < "$snapshot_day" ]] || continue
  r2 s3 cp --only-show-errors "s3://$bucket/$key" - < /dev/null | jq -c --arg t "$snapshot_at" 'select(.executed_at > $t)' >> "$work/replay.jsonl"
done < <(r2 s3 ls --recursive "s3://$bucket/deletion-replay/" 2>/dev/null | awk '{print $4}')
replay_count="$(wc -l < "$work/replay.jsonl")"
if ((replay_count == 0)); then
  record platform.drill.deletion_replay_applied passed "0 entries after $snapshot_at"
elif [[ "$("${db[@]}" -c "select to_regprocedure('platform.replay_deletion_entry(jsonb)') is not null;")" != "t" ]]; then
  record platform.drill.deletion_replay_applied failed "$replay_count entries after $snapshot_at but platform.replay_deletion_entry(jsonb) is missing"
else
  replay_failed=0
  while IFS= read -r entry; do
    # Through stdin, not `-c`: psql substitutes `:'var'` only in a script it reads, so with `-c` the server got
    # the three characters `:'e` and answered `syntax error at or near ":"` — every entry would have failed and
    # the check would have reported a sound database as `failed`. Measured on psql 16.15, both forms.
    printf "set role app_retention;\nselect platform.replay_deletion_entry(:'entry'::jsonb);\nreset role;\n" \
      | "${db[@]}" -v entry="$entry" -f - > /dev/null || replay_failed=$((replay_failed + 1))
  done < "$work/replay.jsonl"
  if ((replay_failed == 0)); then
    record platform.drill.deletion_replay_applied passed "$replay_count entries re-applied"
  else
    record platform.drill.deletion_replay_applied failed "$replay_failed of $replay_count entries failed"
  fi
fi

# 5. Domain checks from the registry (owned by 18, 17, 20).
while IFS=$'\t' read -r test_id requires sql; do
  [[ -z "$test_id" || "$test_id" == \#* ]] && continue
  if [[ "$("${db[@]}" -c "select to_regprocedure('$requires') is not null;" < /dev/null)" != "t" ]]; then
    record "$test_id" skipped "not_in_schema: $requires"
    continue
  fi
  # For this ONE test ID the manifest is read BEFORE the SQL answer is judged, because the two disagree about
  # the state every young system is in. `standing.drill_verify_chain()` returns FALSE when decision records
  # exist and no chain day has been sealed (its stranded-records branch), and the branch just below was written
  # to record that same state `skipped`, reason "no DR chain yet". Judged in the old order the skip was
  # unreachable whenever a single decision record existed, so the first restore drill after launch reported
  # `failed` for a database that had lost nothing. A system in its first day has records and no sealed day BY
  # DESIGN: `standing.SealChainDay` refuses a day that has not ended (`STANDING.CHAIN_DAY_NOT_ENDED`), so
  # nothing can be sealed until the day is over. Measured on a seeded database: 53 decision records, 0 rows in
  # `standing.decision_chain_days`, check reported `failed`.
  #
  # Nothing is weakened. Once the manifest names a sealed day the SQL must still answer `t` before the day-root
  # comparison below runs, and a database whose chain is genuinely broken still fails — the backup it came from
  # would have named a sealed day. The only change is that the drill reads `incomplete` rather than `failed`
  # while no day has ever been sealed, which is what `33` §10.3 means by a check that cannot yet run.
  if [[ "$test_id" == standing.drill.dr_chain_verifies ]]; then
    want="$(jq -r '.facts.dr_chain // {} | [(.day_root_sha256 // "none"), (.last_sealed_day // "none")] | @tsv' "$work/manifest.json")"
    if [[ "$want" == $'none\tnone' ]]; then
      # Measured on a freshly migrated database: with no sealed chain day the function answers `dr_chain: null`,
      # which is the same shape as the facts being absent altogether, so both say so rather than one passing.
      record "$test_id" skipped "the manifest names no sealed chain day (no DR chain yet, or platform.backup_manifest_facts() was absent at dump time)"
      continue
    fi
  fi
  if ! out="$("${db[@]}" -c "$sql;" < /dev/null 2>&1)" || [[ "$out" != "t" ]]; then
    record "$test_id" failed "$(head -c 500 <<< "$out")"
    continue
  fi
  # 33 §10.3 gives this one test ID a second clause the SQL cannot answer: "AND the last day root equals the
  # manifest". A function inside the restored database cannot see manifest.json, so the comparison is the
  # runner's, against the same platform.backup_manifest_facts() backup.sh recorded at dump time. Without it the
  # check would pass on a database whose chain is internally consistent but is not the chain that was backed up —
  # exactly what a restore can get wrong.
  if [[ "$test_id" == standing.drill.dr_chain_verifies ]]; then
    got="$("${db[@]}" -c "select coalesce(platform.backup_manifest_facts() -> 'dr_chain' ->> 'day_root_sha256', 'none') || E'\t' || coalesce(platform.backup_manifest_facts() -> 'dr_chain' ->> 'last_sealed_day', 'none');" < /dev/null 2>&1 || true)"
    if [[ "$got" != "$want" ]]; then
      record "$test_id" failed "chain verifies but the last day root is not the manifest's: manifest ${want//$'\t'/ @ }, restored ${got//$'\t'/ @ }"
      continue
    fi
  fi
  record "$test_id" passed ""
done < "$ops_dir/drill-checks.tsv"

# 6. Catalogue pgTAP tests on the restored database (RLS, policies and grants survived, 33 §6.4).
if [[ -n "${SUPABASE_CLI:-}" && -d "$root/supabase/tests/database" ]]; then
  # shellcheck disable=SC2086 # SUPABASE_CLI is a command line, e.g. "pnpm exec supabase"
  if (cd "$root" && $SUPABASE_CLI test db --db-url "$DRILL_DATABASE_URL") < /dev/null > "$work/pgtap.log" 2>&1; then
    record platform.drill.catalogue_tests_pass passed ""
  else
    record platform.drill.catalogue_tests_pass failed "$(tail -n 20 "$work/pgtap.log" | head -c 1500)"
  fi
else
  record platform.drill.catalogue_tests_pass skipped "SUPABASE_CLI not set or no supabase/tests/database"
fi

# 7. App boot against the restored copy is not automated yet (needs the release artefact in
#    workerd pointed at this database); reported as skipped so the drill reads `incomplete`.
record platform.drill.app_boots skipped "not_implemented: artefact boot against the restored database"

elapsed=$(( $(date -u +%s) - started_epoch ))
if ((elapsed <= 8 * 3600)); then
  record platform.drill.rto_within_target passed "${elapsed}s"
else
  record platform.drill.rto_within_target failed "${elapsed}s"
fi

status="$(jq -r 'if any(.[]; .status == "failed") then "failed" elif any(.[]; .status == "skipped") then "incomplete" else "passed" end' <<< "$tests")"
jq -n --arg prefix "$prefix" --arg started "$started_at" --arg finished "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --argjson elapsed "$elapsed" --arg status "$status" --argjson tests "$tests" \
  --arg run "${GITHUB_RUN_ID:-local}" --arg sha "$(jq -r '.release_sha' "$work/manifest.json")" \
  --argjson replayed "$replay_count" \
  '{format:1, run_id:$run, restore_point:$prefix, backup_release_sha:$sha, started_at:$started,
    finished_at:$finished, elapsed_seconds:$elapsed, deletion_replay_entries:$replayed,
    status:$status, tests:$tests}' > "$results"
log "drill $status in ${elapsed}s; results in $results"
case "$status" in
  failed) exit 1 ;;
  incomplete) warn "restore drill incomplete: some checks were skipped (see $results)" ;;
esac
