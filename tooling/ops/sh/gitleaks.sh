#!/usr/bin/env bash
# Secret scan of the commits a pull request adds (33 §5.2 "Secrets", §5.7). Uses the gitleaks CLI
# binary (MIT), not the licensed GitHub Action. Usage: gitleaks.sh <base-ref> [--full]
#   gitleaks.sh origin/main          scan origin/main..HEAD
#   gitleaks.sh origin/main --full   scan the whole history (weekly)
source "$(dirname "$0")/lib.sh"

GITLEAKS_VERSION=8.30.1
GITLEAKS_SHA256=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb # gitleaks_8.30.1_linux_x64.tar.gz

base="${1:?usage: gitleaks.sh <base-ref> [--full]}"
mode="${2:-}"
root="$(git rev-parse --show-toplevel)"

bin="$(command -v gitleaks || true)"
if [[ -z "$bin" ]]; then
  dir="${RUNNER_TEMP:-$(mktemp -d)}/gitleaks-$GITLEAKS_VERSION"
  mkdir -p "$dir"
  if [[ ! -x "$dir/gitleaks" ]]; then
    curl -sSfL -o "$dir/gitleaks.tgz" \
      "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz"
    echo "$GITLEAKS_SHA256  $dir/gitleaks.tgz" | sha256sum -c --quiet
    tar -xzf "$dir/gitleaks.tgz" -C "$dir" gitleaks
  fi
  bin="$dir/gitleaks"
fi

args=(git "$root" --config "$root/.gitleaks.toml" --redact --no-banner --exit-code 1)
if [[ "$mode" != "--full" ]]; then
  args+=(--log-opts="$base..HEAD")
fi
log "gitleaks ${args[*]}"
"$bin" "${args[@]}"
