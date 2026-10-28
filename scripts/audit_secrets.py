#!/usr/bin/env python3
"""Fail if any real credential has made it into the working tree.

Usage:
    python3 scripts/audit_secrets.py --env /path/to/env/outside/this/repo

Run it before every commit. It reads the credential file, then greps the
repository for each value. Identifiers that legitimately appear in code and
docs (account IDs, project refs, org slugs, public hostnames) are listed in
NON_SECRET_KEYS and skipped — everything else is treated as a credential whose
presence in a tracked file is a failure.
"""

from __future__ import annotations

import argparse
import os
import pathlib
import subprocess
import sys

# Values that identify a resource but do not grant access to it. These show up
# in configuration and documentation by design. Anything not listed here is
# assumed to be a credential.
NON_SECRET_KEYS = {
    "CLOUDFLARE_ACCOUNT_ID",
    "CLOUDFLARE_EMAIL",
    "R2_ACCOUNT_ID",
    "R2_ENDPOINT",
    "NAMECHEAP_USERNAME",
    "NAMECHEAP_API_USER",
    "SUPABASE_PROJECT_REF",
    "SENTRY_ORG",
    "POSTHOG_PROJECT_ID",
    "LIVEKIT_URL",
    "LIVEKIT_API_KEY",  # public identifier; the secret is LIVEKIT_API_SECRET
}

MIN_LEN = 8


def load_pairs(path: str) -> list[tuple[str, str]]:
    pairs = []
    for line in pathlib.Path(path).read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key, value = key.strip(), value.strip().strip('"').strip("'")
        if len(value) >= MIN_LEN and key not in NON_SECRET_KEYS:
            pairs.append((key, value))
    return pairs


def tracked_files(root: pathlib.Path) -> list[pathlib.Path]:
    """Prefer git's view of the tree; fall back to a filesystem walk."""
    try:
        out = subprocess.run(
            ["git", "-C", str(root), "ls-files", "-co", "--exclude-standard"],
            capture_output=True, text=True, check=True).stdout
        return [root / line for line in out.splitlines()
                if (root / line).is_file()]
    except Exception:  # noqa: BLE001
        return [p for p in root.rglob("*")
                if p.is_file() and ".git/" not in str(p)]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--env", default=os.environ.get("HANDSHAKE_ENV_FILE", ""))
    parser.add_argument("--root", default=str(pathlib.Path(__file__).resolve().parents[1]))
    args = parser.parse_args()

    if not args.env:
        print("error: pass --env or set HANDSHAKE_ENV_FILE", file=sys.stderr)
        return 2

    root = pathlib.Path(args.root).resolve()
    pairs = load_pairs(args.env)
    files = tracked_files(root)

    # The credential file must never live inside the repository.
    env_path = pathlib.Path(args.env).resolve()
    findings = []
    if root in env_path.parents:
        findings.append(f"credential file {env_path} is inside the repository")

    for path in files:
        try:
            text = path.read_text(errors="ignore")
        except Exception:  # noqa: BLE001
            continue
        for key, value in pairs:
            if value in text:
                findings.append(f"{path.relative_to(root)} contains {key}")

    print(f"scanned {len(files)} file(s) against {len(pairs)} credential(s)")
    if findings:
        print(f"\nFAIL — {len(findings)} finding(s):")
        for finding in findings:
            print(f"  · {finding}")
        return 1
    print("PASS — no credential found in the working tree")
    return 0


if __name__ == "__main__":
    sys.exit(main())
