#!/usr/bin/env bash
# Push Worker secrets from the Doppler config bound to $DOPPLER_TOKEN with `wrangler secret bulk`
# (ADR-0031: no Doppler config syncs; secrets change on the next deploy).
# Usage: worker-secrets.sh <app-dir> <allow-list-file> [wrangler args, e.g. --env staging]
# The allow-list (one name or shell glob per line, # comments) is the least-privilege set for that
# Worker (30 §6.2 "Read by"); names in Doppler that match no line are not sent. A required line
# (no trailing "?") that matches nothing fails the deploy.
source "$(dirname "$0")/lib.sh"

app_dir="${1:?usage: worker-secrets.sh <app-dir> <allow-list> [wrangler args]}"
allow="${2:?usage: worker-secrets.sh <app-dir> <allow-list> [wrangler args]}"
shift 2
require_env DOPPLER_TOKEN
[[ -f "$allow" ]] || die "allow-list not found: $allow"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
chmod 700 "$work"
doppler secrets download --no-file --format json > "$work/all.json"

# Build the patterns list, then select matching keys with jq (globs translated to regex).
patterns_json="$(grep -vE '^\s*(#|$)' "$allow" | sed -E 's/\s+#.*$//; s/\s+$//' | jq -R -s 'split("\n") | map(select(length > 0))')"
jq --argjson pats "$patterns_json" '
  def rx: sub("\\?$"; "") | gsub("\\*"; "[A-Z0-9_]*") | "^" + . + "$";
  with_entries(select(.key as $k | any($pats[]; . as $p | $k | test($p | rx))))
  | with_entries(select(.value | length > 0))
' "$work/all.json" > "$work/selected.json"

absent="$(jq -r --argjson pats "$patterns_json" '
  def rx: sub("\\?$"; "") | gsub("\\*"; "[A-Z0-9_]*") | "^" + . + "$";
  . as $sel | $pats[] | select(endswith("?") | not) | . as $p
  | select([$sel | keys[] | test($p | rx)] | any | not)
' "$work/selected.json")"
[[ -z "$absent" ]] || die "required Worker secrets missing from Doppler: $(echo "$absent" | tr '\n' ' ')"

count="$(jq 'length' "$work/selected.json")"
log "pushing $count secrets ($(jq -r 'keys | join(", ")' "$work/selected.json")) to $app_dir $*"
(cd "$app_dir" && pnpm exec wrangler secret bulk "$work/selected.json" "$@")
