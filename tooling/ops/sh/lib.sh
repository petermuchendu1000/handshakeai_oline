#!/usr/bin/env bash
# Shared helpers for tooling/ops scripts. Source it; do not execute it.
# Never print secret values: helpers take variable NAMES and read values from the environment.

set -euo pipefail

log() { printf '[%s] %s\n' "$(date -u +%H:%M:%SZ)" "$*" >&2; }
die() { log "ERROR: $*"; if [[ -n "${GITHUB_ACTIONS:-}" ]]; then echo "::error::$*"; fi; exit 1; }
warn() { log "WARNING: $*"; if [[ -n "${GITHUB_ACTIONS:-}" ]]; then echo "::warning::$*"; fi; }

# require_env NAME... : fail unless every named variable is set and non-empty.
require_env() {
  local name missing=()
  for name in "$@"; do
    if [[ -z "${!name:-}" ]]; then missing+=("$name"); fi
  done
  if ((${#missing[@]})); then die "missing required environment variables: ${missing[*]}"; fi
}

# r2 ARGS... : aws CLI against Cloudflare R2 with the backup credentials (S3 API, region auto).
# R2 does not implement the newer default request checksums of AWS CLI v2.23+, so they are
# limited to when_required (Cloudflare R2 docs, "aws CLI" example).
r2() {
  require_env R2_BACKUP_ACCESS_KEY_ID R2_BACKUP_SECRET_ACCESS_KEY R2_ENDPOINT
  AWS_ACCESS_KEY_ID="$R2_BACKUP_ACCESS_KEY_ID" \
  AWS_SECRET_ACCESS_KEY="$R2_BACKUP_SECRET_ACCESS_KEY" \
  AWS_DEFAULT_REGION=auto \
  AWS_REQUEST_CHECKSUM_CALCULATION=when_required \
  AWS_RESPONSE_CHECKSUM_VALIDATION=when_required \
    aws --endpoint-url "$R2_ENDPOINT" "$@"
}

# sha256_of FILE : prints the hex digest only.
sha256_of() { sha256sum "$1" | awk '{print $1}'; }

# age_recipients_file OUT : writes $BACKUP_AGE_RECIPIENTS (one age public key per line) to OUT
# and checks there are at least two recipients (founder offline identity + drill key, 33 §10.2).
age_recipients_file() {
  require_env BACKUP_AGE_RECIPIENTS
  printf '%s\n' "$BACKUP_AGE_RECIPIENTS" | grep -E '^age1[0-9a-z]+$' > "$1" || true
  local n
  n=$(wc -l < "$1")
  if ((n < 2)); then die "BACKUP_AGE_RECIPIENTS must hold at least two age recipients (founder offline key and drill key); found $n"; fi
}
