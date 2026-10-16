#!/usr/bin/env bash
# Runs the pgTAP suite (33 §6.4–6.5) and captures its RAW TAP, which is the only form
# `tooling/release/src/enforcement.ts` `parseTap` can read (33 §7.2 "Reporting to A-27").
#
#   pnpm test:db:tap [--out .enforcement/pgtap.tap] [--db-url <url>] [--tests <dir>]
#
# WHY THIS EXISTS RATHER THAN READING `pnpm test:db`'s OUTPUT. `supabase test db` runs `pg_prove --ext .sql` in a
# container (`supabase/pg_prove:3.36`) with no verbosity flag and no way to pass one, and a non-verbose pg_prove
# prints only TAP::Harness's per-file summary: measured on pg_prove 3.36, the whole output of a two-file,
# five-assertion run holds the lines "… .. ok", "# Failed test 1: …" and "Result: FAIL" and NOT ONE "ok 1 - …"
# line. `parseTap` finds zero assertions in it, so every control whose only test is a pgTAP assertion — 38 of the
# 57 seeded into `ops.enforcement_controls` — would be reported as never run and A-27 would revoke its
# commitment's claimability. `pg_prove --verbose` echoes the raw TAP verbatim, directives included
# ("ok 3 # SKIP …", which `parseTap` must see to count the assertion as skipped rather than passed).
#
# IT IS THE SAME GATE, NOT A WEAKER ONE: the same pg_prove, at the version the CLI's own container pins (3.36,
# which is also the version in Ubuntu noble/universe), over the same directory in the same order (measured:
# `--recurse` walks `000_setup.sql` first, then each directory alphabetically with its `000_fixtures.sql` first,
# which is the order these files require), and pg_prove's exit status is this script's exit status. On top of
# that, and because the working agreement records that a pgTAP file can lose its whole tail and still read as
# "all subtests passed", it fails when the captured TAP holds no plan line or no assertion at all: a run that
# asserted nothing must not look like a run that passed.
set -euo pipefail

out=".enforcement/pgtap.tap"
db_url="${SUPABASE_DB_URL:-}"
tests_dir="supabase/tests/database"
while (($#)); do
  case "$1" in
    --out) out="${2:?--out needs a path}"; shift 2 ;;
    --db-url) db_url="${2:?--db-url needs a url}"; shift 2 ;;
    --tests) tests_dir="${2:?--tests needs a directory}"; shift 2 ;;
    *) echo "pgtap-tap.sh: unknown argument $1" >&2; exit 2 ;;
  esac
done

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
cd "$root"
[[ -d "$tests_dir" ]] || { echo "::error::pgtap-tap.sh: no test directory $tests_dir" >&2; exit 2; }

# The local database the `supabase start` in the same job brought up. Its port is `[db] port` in
# supabase/config.toml and its superuser credentials are the CLI's fixed local ones, so the URL is derived from
# the committed configuration rather than scraped out of `supabase status`, whose output format is not part of
# any contract. $SUPABASE_DB_URL or --db-url overrides it (a non-default port, or another database).
if [[ -z "$db_url" ]]; then
  port="$(awk '/^\[db\]/ { in_db = 1; next } /^\[/ { in_db = 0 } in_db && /^[[:space:]]*port[[:space:]]*=/ { gsub(/[^0-9]/, ""); print; exit }' supabase/config.toml)"
  [[ -n "$port" ]] || { echo "::error::pgtap-tap.sh: no [db] port in supabase/config.toml and no SUPABASE_DB_URL" >&2; exit 2; }
  db_url="postgresql://postgres:postgres@127.0.0.1:$port/postgres"
fi
while IFS='=' read -r name value; do
  [[ -n "$name" ]] && export "$name=$value"
done < <(node "$here/pg-env.mjs" "$db_url")
echo "pgtap-tap.sh: $PGUSER@$PGHOST:$PGPORT/$PGDATABASE, tests in $tests_dir" >&2

# pg_prove is TAP::Parser's pgTAP source handler; it is not on the GitHub runner image by default.
if ! command -v pg_prove >/dev/null 2>&1; then
  echo "pgtap-tap.sh: installing libtap-parser-sourcehandler-pgtap-perl (pg_prove)" >&2
  sudo apt-get update -qq >&2
  sudo apt-get install -y -qq libtap-parser-sourcehandler-pgtap-perl >&2
fi
pg_prove --version >&2

mkdir -p "$(dirname "$out")"
status=0
pg_prove --verbose --ext .sql --recurse "$tests_dir" > "$out" || status=$?
# The raw TAP is the artefact; its tail is what belongs in the log, where pg_prove's summary and failure list is.
tail -n 25 "$out" >&2

plans="$(grep -cE '^[[:space:]]*1\.\.[0-9]+' "$out" || true)"
# Numbered result lines only: pg_prove also prints a bare "ok" per file as that file's verdict.
asserts="$(grep -cE '^[[:space:]]*(not )?ok[[:space:]]+[0-9]+' "$out" || true)"
echo "pgtap-tap.sh: $out, $plans plan line(s), $asserts assertion(s), pg_prove exit $status" >&2
if ((plans == 0 || asserts == 0)); then
  echo "::error::pgtap-tap.sh: $out holds $plans plan line(s) and $asserts assertion(s); the suite asserted nothing, which is not a pass (33 §6.5, working agreement hazard 5)" >&2
  exit 1
fi
exit "$status"
