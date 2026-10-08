#!/usr/bin/env bash
# Select the Worker secrets for one Worker from the Doppler config bound to $DOPPLER_TOKEN and write
# them to a JSON file for `wrangler deploy --secrets-file` / `wrangler versions upload
# --secrets-file`, so a new version and its secrets go live together (ADR-0031: no Doppler config
# syncs; a secret change takes effect on the next deploy).
# Usage: worker-secrets.sh <allow-list-file> <out.json>
# The allow-list (one name or shell glob per line, # comments) is the least-privilege set for that
# Worker (30 §6.2 "Read by"); Doppler names that match no line are not sent. A line without a
# trailing "?" that matches nothing fails the deploy. The output file is created mode 600; the
# caller deletes it after the deploy.
source "$(dirname "$0")/lib.sh"

allow="${1:?usage: worker-secrets.sh <allow-list> <out.json>}"
out="${2:?usage: worker-secrets.sh <allow-list> <out.json>}"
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

install -m 600 /dev/null "$out"
cp "$work/selected.json" "$out"
log "selected $(jq 'length' "$out") secrets: $(jq -r 'keys | join(", ")' "$out")"
