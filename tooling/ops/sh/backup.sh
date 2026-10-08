#!/usr/bin/env bash
# Nightly and pre-deploy backup (33 §10.2, ADR-0028, `35` R-130; storage copy per `30` §4.6 item 3).
#
#   BACKUP_MODE=nightly    db/daily/YYYY/MM/DD/ (+ db/monthly/YYYY-MM/ on the 1st, repo bundle on
#                          Sundays, DNS zone export on the 1st), heartbeat H4 when every step passed
#   BACKUP_MODE=predeploy  db/predeploy/<RELEASE_SHA>/ before a production migration, no heartbeat
#
# Environment (from Doppler `backup` via doppler-env.sh; names only, values never printed):
#   BACKUP_READER_DATABASE_URL   session-pooler URL of login role backup_reader (IPv4; 02 R15)
#   BACKUP_AGE_RECIPIENTS        age public keys, one per line (founder offline key + drill key)
#   BACKUP_AGE_DRILL_IDENTITY    drill private key, used here only to prove the dump decrypts
#   R2_BACKUP_ACCESS_KEY_ID, R2_BACKUP_SECRET_ACCESS_KEY, R2_ENDPOINT   R2 S3 credentials
#   R2_BACKUP_BUCKET             default pantheons-backups
#   PG_BIN                       bin directory of the matching PostgreSQL client (pg-client.sh)
#   JOBS_BASE_URL, BACKUP_JOB_TOKEN_SECRET   for platform.issue_backup_urls (only when files exist)
#   BETTERSTACK_HEARTBEAT_URL_H4 (nightly)   heartbeat H4 (33 §8.7)
#   CLOUDFLARE_DNS_EXPORT_TOKEN, CLOUDFLARE_ZONE_ID (optional)   monthly zone export
#   BACKUP_PG_DUMP_ARGS (optional)   extra pg_dump flags decided in the week-1 spike
# Output: $BACKUP_WORKDIR/manifest.json (also uploaded next to the dump).
source "$(dirname "$0")/lib.sh"

require_env BACKUP_READER_DATABASE_URL BACKUP_AGE_DRILL_IDENTITY PG_BIN R2_ENDPOINT
mode="${BACKUP_MODE:-nightly}"
bucket="${R2_BACKUP_BUCKET:-pantheons-backups}"
root="$(git rev-parse --show-toplevel)"
ops_dir="$(cd "$(dirname "$0")/.." && pwd)"
work="${BACKUP_WORKDIR:-$(mktemp -d)}"
mkdir -p "$work"
chmod 700 "$work"
umask 077

today_path="$(date -u +%Y/%m/%d)"
# shellcheck disable=SC2153 # RELEASE_SHA comes from the environment
case "$mode" in
  nightly) prefix="db/daily/$today_path" ;;
  predeploy) require_env RELEASE_SHA; [[ "$RELEASE_SHA" =~ ^[0-9a-f]{40}$ ]] || die "RELEASE_SHA must be a full commit SHA"; prefix="db/predeploy/$RELEASE_SHA" ;;
  *) die "BACKUP_MODE must be nightly or predeploy" ;;
esac

age_recipients_file "$work/recipients.txt"
printf '%s\n' "$BACKUP_AGE_DRILL_IDENTITY" > "$work/drill.key"
url="$BACKUP_READER_DATABASE_URL"
psql=("$PG_BIN/psql" "$url" -X -q -t -A -v ON_ERROR_STOP=1)

# 1. One repeatable-read snapshot for the dump and the manifest facts, so row counts match exactly.
log "opening snapshot"
coproc PSQL { "${psql[@]}" 2>&1; }
send() { printf '%s\n' "$1" >&"${PSQL[1]}"; }
recv() { local line; IFS= read -r -t 600 line <&"${PSQL[0]}" || die "psql session closed: ${line:-no output}"; printf '%s' "$line"; }
send "begin isolation level repeatable read read only;"
send "select pg_export_snapshot();"
snapshot="$(recv)"
[[ "$snapshot" =~ ^[0-9A-F-]+$ ]] || die "could not export a snapshot: $snapshot"

send "select to_char(now() at time zone 'utc', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"');"
snapshot_at="$(recv)"
send "select current_setting('server_version');"
server_version="$(recv)"
send "select to_regclass('supabase_migrations.schema_migrations') is not null;"
migration_version=""
if [[ "$(recv)" == "t" ]]; then
  send "select coalesce(max(version)::text, '') from supabase_migrations.schema_migrations;"
  migration_version="$(recv)"
fi
# Exact row counts of every readable table (a superset of the append-only tables, 33 §10.2 Integrity).
send "select coalesce(json_object_agg(n.nspname || '.' || c.relname, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::bigint), '{}'::json) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and not c.relispartition and n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg_toast%' and has_schema_privilege(n.oid, 'usage') and has_table_privilege(c.oid, 'select');"
row_counts="$(recv)"
# Ledger facts (max recorded_at per ledger, last sealed DR day and root hash) are owned by the
# modules; they are included when 26 provides platform.backup_manifest_facts() returning jsonb.
send "select to_regprocedure('platform.backup_manifest_facts()') is not null;"
facts='{}'
if [[ "$(recv)" == "t" ]]; then
  send "select platform.backup_manifest_facts();"
  facts="$(recv)"
fi

# 2. Dumps: roles (without passwords: login-role passwords live in Doppler) and the whole database.
log "dumping roles"
"$PG_BIN/pg_dumpall" --dbname="$url" --roles-only --no-role-passwords --file="$work/roles.sql"
log "dumping database (pg_dump -Fc, snapshot $snapshot)"
# shellcheck disable=SC2086 # BACKUP_PG_DUMP_ARGS is a deliberate word list
"$PG_BIN/pg_dump" --dbname="$url" --format=custom --snapshot="$snapshot" ${BACKUP_PG_DUMP_ARGS:-} --file="$work/db.dump"
send "commit;"
send '\q'
wait "$PSQL_PID" 2>/dev/null || true

# 3. Compress, encrypt to every recipient, hash.
encrypt() { # encrypt SRC DST
  zstd -q -T0 -10 -c "$1" | age --encrypt -R "$work/recipients.txt" -o "$2"
}
encrypt "$work/roles.sql" "$work/roles.sql.zst.age"
encrypt "$work/db.dump" "$work/db.dump.zst.age"
rm -f "$work/roles.sql" "$work/db.dump"

files_json="$(for f in roles.sql.zst.age db.dump.zst.age; do
  jq -n --arg name "$f" --argjson size "$(stat -c %s "$work/$f")" --arg sha "$(sha256_of "$work/$f")" '{name:$name,size:$size,sha256:$sha}'
done | jq -s '.')"

# 4. Upload the dump files.
for f in roles.sql.zst.age db.dump.zst.age; do
  r2 s3 cp --only-show-errors "$work/$f" "s3://$bucket/$prefix/$f"
done

# 5. Storage objects of the seven backed-up buckets (34 §2.4, R-130), incremental by object id.
storage_json='{"status":"skipped","reason":"platform.files not present"}'
has_files="$("${psql[@]}" -c "select to_regclass('platform.files') is not null;")"
if [[ "$has_files" == "t" ]]; then
  backed_up="'evidence','statements','tax-forms','record-documents','certificates','diligence','cv-documents'"
  "${psql[@]}" -F, -c "select bucket, id from platform.files where status = 'available' and deleted_at is null and bucket in ($backed_up) order by 1, 2;" > "$work/available.csv"
  "${psql[@]}" -F, -c "select bucket, id from platform.files where deleted_at is not null and bucket in ($backed_up) order by 1, 2;" > "$work/deleted.csv"
  r2 s3 ls --recursive "s3://$bucket/storage/" | awk '{print $4}' | sed -nE 's#^storage/([^/]+)/([0-9a-f-]{36})\.age$#\1,\2#p' | sort > "$work/present.csv"
  sort "$work/available.csv" > "$work/available.sorted"
  comm -23 "$work/available.sorted" "$work/present.csv" > "$work/to_copy.csv"
  sort "$work/deleted.csv" | comm -12 - "$work/present.csv" > "$work/to_delete.csv"
  copied=0; deleted=0; pending_deletes=0
  if [[ -s "$work/to_copy.csv" ]]; then
    require_env JOBS_BASE_URL BACKUP_JOB_TOKEN_SECRET
    split -l 500 "$work/to_copy.csv" "$work/batch."
    for batch in "$work"/batch.*; do
      jq -R -s '{file_ids: (split("\n") | map(select(length > 0) | split(",")[1]))}' "$batch" > "$batch.req.json"
      node "$ops_dir/src/job-call.ts" --job platform.issue_backup_urls --issuer backup \
        --secret-env BACKUP_JOB_TOKEN_SECRET --body-file "$batch.req.json" --out "$batch.res.json"
      # Response contract (decided in build, see 36 §3): {"urls":[{"file_id","bucket","url"}]}
      while IFS=$'\t' read -r fid fbucket furl; do
        curl -sSfL --retry 3 "$furl" | age --encrypt -R "$work/recipients.txt" \
          | r2 s3 cp --only-show-errors - "s3://$bucket/storage/$fbucket/$fid.age"
        copied=$((copied + 1))
      done < <(jq -r '.urls[] | [.file_id, .bucket, .url] | @tsv' "$batch.res.json")
      rm -f "$batch.res.json"
    done
  fi
  while IFS=, read -r fbucket fid; do
    # Objects under the 30-day bucket lock cannot be deleted yet; they are retried every night.
    if r2 s3 rm --only-show-errors "s3://$bucket/storage/$fbucket/$fid.age"; then deleted=$((deleted + 1)); else pending_deletes=$((pending_deletes + 1)); fi
  done < "$work/to_delete.csv"
  storage_json="$(jq -n --argjson c "$copied" --argjson d "$deleted" --argjson p "$pending_deletes" '{status:"done",copied:$c,deleted:$d,pending_deletes:$p}')"
fi

# 6. Manifest.
release_sha="${RELEASE_SHA:-}"
if [[ -z "$release_sha" && -n "${JOBS_BASE_URL:-}" ]]; then
  release_sha="$(curl -sS --max-time 10 "$JOBS_BASE_URL/api/health" | jq -r '.release // empty' 2>/dev/null || true)"
fi
jq -n --arg mode "$mode" --arg prefix "$prefix" --arg created "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --arg server "$server_version" --arg migration "$migration_version" --arg release "$release_sha" \
  --arg snapshot "$snapshot" --arg snapshot_at "$snapshot_at" --argjson files "$files_json" --argjson counts "$row_counts" \
  --argjson facts "$facts" --argjson storage "$storage_json" \
  '{format:1, mode:$mode, prefix:$prefix, created_at:$created, server_version:$server,
    migration_version:$migration, release_sha:$release, snapshot:$snapshot, snapshot_at:$snapshot_at, files:$files,
    row_counts:$counts, facts:$facts, storage:$storage}' > "$work/manifest.json"
r2 s3 cp --only-show-errors "$work/manifest.json" "s3://$bucket/$prefix/manifest.json"

# 7. Verify: read back, compare hashes, check the age header, decrypt with the drill key and list.
log "verifying upload"
mkdir -p "$work/verify"
for f in roles.sql.zst.age db.dump.zst.age; do
  r2 s3 cp --only-show-errors "s3://$bucket/$prefix/$f" "$work/verify/$f"
  [[ "$(sha256_of "$work/verify/$f")" == "$(jq -r --arg n "$f" '.files[] | select(.name == $n) | .sha256' "$work/manifest.json")" ]] || die "hash mismatch after upload: $f"
  [[ "$(head -c 21 "$work/verify/$f")" == "age-encryption.org/v1" ]] || die "not an age file: $f"
done
age --decrypt -i "$work/drill.key" "$work/verify/db.dump.zst.age" | zstd -q -d -c > "$work/verify/db.dump"
"$PG_BIN/pg_restore" --list "$work/verify/db.dump" > /dev/null || die "pg_restore --list failed on the uploaded dump"
rm -rf "$work/verify"

# 8. Nightly extras: monthly copy, weekly repository bundle, monthly DNS zone export.
if [[ "$mode" == "nightly" ]]; then
  if [[ "$(date -u +%d)" == "01" ]]; then
    r2 s3 cp --only-show-errors --recursive "s3://$bucket/$prefix/" "s3://$bucket/db/monthly/$(date -u +%Y-%m)/"
    if [[ -n "${CLOUDFLARE_DNS_EXPORT_TOKEN:-}" && -n "${CLOUDFLARE_ZONE_ID:-}" ]]; then
      curl -sSf -H "Authorization: Bearer $CLOUDFLARE_DNS_EXPORT_TOKEN" \
        "https://api.cloudflare.com/client/v4/zones/$CLOUDFLARE_ZONE_ID/dns_records/export" \
        | age --encrypt -R "$work/recipients.txt" -o "$work/zone.age"
      r2 s3 cp --only-show-errors "$work/zone.age" "s3://$bucket/config/dns-$(date -u +%Y-%m).zone.age"
    else
      warn "CLOUDFLARE_DNS_EXPORT_TOKEN or CLOUDFLARE_ZONE_ID not set: monthly DNS zone export skipped"
    fi
  fi
  if [[ "$(date -u +%u)" == "7" ]]; then
    git -C "$root" bundle create "$work/repo.bundle" --all
    age --encrypt -R "$work/recipients.txt" -o "$work/repo.bundle.age" "$work/repo.bundle"
    r2 s3 cp --only-show-errors "$work/repo.bundle.age" "s3://$bucket/repo/$(date -u +%Y-%m-%d).bundle.age"
  fi
  if [[ -n "${BETTERSTACK_HEARTBEAT_URL_H4:-}" ]]; then
    curl -sSf --retry 3 --max-time 15 -o /dev/null "$BETTERSTACK_HEARTBEAT_URL_H4"
    log "heartbeat H4 sent"
  else
    warn "BETTERSTACK_HEARTBEAT_URL_H4 not set: heartbeat not sent"
  fi
fi

rm -f "$work/drill.key"
log "backup $mode complete: s3://$bucket/$prefix/"
