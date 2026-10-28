# handshakeai_oline

## Setup

Credentials live in a single file **outside this repository**. Nothing secret
is ever committed.

```bash
cp .env.example /somewhere/outside/the/repo/handshake.env
# fill in real values, then lock it down:
chmod 600 /somewhere/outside/the/repo/handshake.env
export HANDSHAKE_ENV_FILE=/somewhere/outside/the/repo/handshake.env

pip install boto3 psycopg2-binary PyJWT requests
```

## Verify every connection

```bash
python3 scripts/verify_connections.py --env "$HANDSHAKE_ENV_FILE"
```

Flags: `--only name1,name2` to run a subset, `--write-probe` to include the
checks that create something, `--json` for machine-readable output. Exits
non-zero if any check fails.

## Check nothing leaked

```bash
python3 scripts/audit_secrets.py --env "$HANDSHAKE_ENV_FILE"
```

Scans the working tree for every credential value and fails if one appears in
a tracked file. Run it before committing.

## Secret handling rules

1. Secrets are read from the environment, never from a command-line argument
   (which would land in shell history and `ps` output).
2. Everything a script prints passes through the scrubber in
   `scripts/_secure.py`, which replaces registered secrets and anything
   matching a known credential shape. To identify a credential in output, use
   `fingerprint()` — it prints `len=N sha256:xxxxxxxxxx`, never the value.
3. `.gitignore` blocks `.env*`, `secrets/`, `*.pem`, `*.key` and `.dev.vars`
   as a backstop; the real defence is keeping the file outside the repo.

## Current connection status

See [docs/CONNECTIONS.md](docs/CONNECTIONS.md) for the verified status of all
17 checks, which Cloudflare credential to use for what, and the two known
blockers (Namecheap IP allowlisting, Anthropic workspace provisioning).
