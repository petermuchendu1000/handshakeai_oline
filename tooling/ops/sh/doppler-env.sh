#!/usr/bin/env bash
# Export named secrets from the Doppler config bound to $DOPPLER_TOKEN (a service token, one per
# workflow: ADR-0031, 33 §4.3 item 3) into the GitHub Actions job environment, masked.
# Usage: doppler-env.sh NAME [NAME?] ...   A trailing "?" marks a secret as optional.
# Only the names asked for are exported (least exposure); a missing required name fails the job.
source "$(dirname "$0")/lib.sh"

require_env DOPPLER_TOKEN GITHUB_ENV
command -v doppler >/dev/null || die "doppler CLI not installed (use dopplerhq/cli-action)"

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
chmod 600 "$tmp"
doppler secrets download --no-file --format json > "$tmp"

for spec in "$@"; do
  name="${spec%\?}"
  optional=false
  [[ "$spec" == *\? ]] && optional=true
  [[ "$name" =~ ^[A-Z][A-Z0-9_]*$ ]] || die "invalid secret name: $name"
  if ! jq -e --arg n "$name" 'has($n) and (.[$n] | length > 0)' "$tmp" >/dev/null; then
    if $optional; then warn "optional secret $name is not set in this Doppler config"; continue; fi
    die "secret $name is not set in this Doppler config"
  fi
  value="$(jq -r --arg n "$name" '.[$n]' "$tmp")"
  while IFS= read -r line; do
    [[ -n "$line" ]] && echo "::add-mask::$line"
  done <<< "$value"
  delim="EOF_$(openssl rand -hex 12)"
  { printf '%s<<%s\n' "$name" "$delim"; printf '%s\n' "$value"; printf '%s\n' "$delim"; } >> "$GITHUB_ENV"
  log "exported $name"
done
