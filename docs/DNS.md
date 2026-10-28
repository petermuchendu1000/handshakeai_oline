# DNS

DNS is managed through the **Cloudflare API**. The registrar API is not used
by this project and its credentials have been removed.

All 25 zones on the account are `active` on Cloudflare nameservers, meaning
Cloudflare is already authoritative for each one. Nothing had to be migrated
to make this work — the delegation was already in place, so dropping the
registrar API costs nothing operationally. The registrar remains the
registrar: renewals, transfers and nameserver changes are still done by hand
in its dashboard, which is rare and deliberate work.

## Why not the registrar API

The registrar validated the **observed source IP** of every request against
an account allowlist. This project's automation runs from hosts with rotating
egress addresses, so no single allowlisted IP could ever match — measured
across 8 consecutive calls, 8 distinct source addresses were seen. That is
not a fixable client-side problem. Cloudflare's API has no such restriction,
is already authoritative for every zone, and is already a verified dependency.

## Credential

`scripts/cloudflare_dns.py` authenticates with `CLOUDFLARE_DNS_API_TOKEN`,
falling back to `CLOUDFLARE_API_TOKEN`. Both are verified to hold zone and
DNS record read **and** write access.

The account's global API key would also work, but it carries full account
authority — billing, Workers, R2, everything. DNS automation does not need
that, so the client deliberately does not accept it. When you get the chance,
mint a token scoped to **Zone:DNS:Edit** over just the zones you automate and
set `CLOUDFLARE_DNS_API_TOKEN` to it, so DNS stops sharing a credential with
Workers.

## Usage

```bash
export HANDSHAKE_ENV_FILE=/path/to/env/outside/this/repo

python3 scripts/dns.py zones                          # zones, and which are managed
python3 scripts/dns.py records pantheonsai.com        # live records
python3 scripts/dns.py export  pantheonsai.com        # capture live -> dns/<zone>.yaml
python3 scripts/dns.py plan    dns/pantheonsai.com.yaml
python3 scripts/dns.py apply   dns/pantheonsai.com.yaml --confirm
```

A zone's desired state lives in `dns/<zone>.yaml`:

```yaml
zone: pantheonsai.com
records:
  - type: A
    name: "@"              # "@" is the apex; a bare label is a subdomain
    content: 66.241.125.64
    proxied: true          # a proxied record always uses the automatic TTL
  - type: CNAME
    name: www
    content: pantheonsai.com
    proxied: true
  - type: TXT
    name: resend._domainkey
    content: '"p=MIGfMA0GCSqGSIb3..."'
    ttl: 3600
  - type: MX
    name: "@"
    content: inbound-smtp.eu-west-1.amazonaws.com
    priority: 10
```

Start from `export` rather than writing a file by hand — it captures the zone
exactly, and `plan` against a fresh export is a verified no-op.

## Safety model

`plan` only ever reads, so it is always safe to run. `apply` has three
guards:

1. **Nothing happens without `--confirm`.** A bare `apply` prints the plan and
   exits, so it behaves like `plan` until you opt in.
2. **Deletes are scoped to what you manage.** Records are reconciled within
   their `(type, name)` group. A group the state file does not mention is left
   untouched, so a partial or truncated state file cannot empty a zone. Pass
   `--prune` to also remove groups absent from the file.
3. **Live records change in place where possible.** When a `(type, name)`
   group holds exactly one record on each side, it is updated rather than
   deleted and recreated, so a CNAME or single A record never stops resolving
   mid-change.

Groups holding several values — round-robin A records, multiple MX or TXT —
are reconciled as a set keyed by content: values in the file are created,
values no longer in it are removed.

## Verification

`scripts/verify_connections.py` includes a `cloudflare-dns` check that lists
zones and reads records from one of them. Listing zones alone is not enough
to prove DNS scope, so it reads records too.

The full create → update → prune-delete cycle was exercised against a
throwaway TXT record on `pantheonsai.com` and cleaned up afterwards.

## Known outstanding record

`pantheonsai.com` is `partially_failed` in Resend. Three of its four required
records are verified; the missing one is the inbound MX:

```yaml
  - type: MX
    name: "@"
    content: inbound-smtp.eu-west-1.amazonaws.com
    priority: 10
```

There is currently no MX at that apex, so adding it would not displace
anything — but it does route inbound mail for the domain to Resend, so it is
a deliberate decision rather than a cleanup. Add it to
`dns/pantheonsai.com.yaml` and apply when you want inbound mail live.
