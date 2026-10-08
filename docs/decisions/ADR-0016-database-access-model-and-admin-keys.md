# ADR-0016: Database access model, login roles and Supabase admin keys

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off and the week-1 spike verifies the items marked [verify].
- **Deciders:** Founder (architecture), with Claude
- **Related:** `00_conventions.md` §5.2, §5.3, §10; `02_stack_and_services.md` §3.1; `10_identity_access.md` Q-10-2, Q-10-3, I-10-06; `26_platform.md` §4.3; `30_security_privacy_compliance.md` §4.5, §4.6, C-1, C-2, C-3, C-15; `33_observability_testing_devops.md` §10.2; `35_integration_resolutions.md` R-071 to R-076; ADR-0007, ADR-0010

## Context

`02` assumed browser reads through PostgREST; `00` assumed server-only reads. `00` banned `service_role` in code, yet Auth admin and private-bucket Storage need admin rights. No login role was defined for the Hyperdrive connection.

## Decision

1. **Server-only database access.** Supabase API settings expose no schema, so the Data API serves nothing even to an admin key. All reads are Server Components; all writes are Server Actions or Route Handlers; every query runs inside `db.withActor`, which sets role and JWT claims so RLS applies.
2. **Browser to Supabase** only for: Realtime private channels (user JWT + publishable key), Storage signed upload and download URLs, and Supabase Auth's sign-in endpoints driven by 10's flows.
3. **Login roles.** `app_server` (`noinherit`, `nobypassrls`; may `set local role` to `authenticated`, `anon`, `writer_<schema>`, `app_system`, `app_retention`; owns nothing); `migrator` (owner roles; CI migration step only; password in Doppler); `backup_reader` (select-only, `BYPASSRLS`, Doppler `backup` only) [verify `BYPASSRLS`; fallback: `postgres` password in Doppler `backup` only]. Only `db.withActor` issues `set local role` (lint).
4. **Admin keys** are loaded only by `AuthAdminPort` (10: delete user, delete factor, sign out, SSO providers) and `StorageAdminPort` (26: sign URLs, HEAD, stream for hash and scan, quarantine, delete), each with its own Supabase secret key [verify per-purpose keys; otherwise one key used by both ports]; the legacy `service_role` JWT is disabled when possible. Never used for PostgREST, RPC, SQL or Realtime. CI import fence; every call audited.
5. **Realtime.** Private channels only; `realtime.messages` policies admit topics that name the caller (`user:`, `practitioner:`, `brief:` with an active brief, `lab:` with `projects:read`). Broadcasts use `realtime.send()` inside the writer transaction [verify; fallback: broadcast with the acting user's JWT]. `app.actor_kind()` returns `anonymous` for a revoked session.
6. **Break-glass.** Application break-glass is 10's `InvokeBreakGlass`. Database break-glass (dashboard `postgres`) is an incident procedure with DR `ACCESS/db_break_glass`.

## Consequences

**Positive**
- The public anon key can do nothing to module tables; one authorisation path to test.
- Least privilege is checkable per role.

**Negative**
- No client-side data fetching shortcuts; every interactive read goes through our server.

## Alternatives considered

- **Browser PostgREST with RLS.** Rejected: doubles the attack surface and the test matrix for little gain on server-rendered pages.
- **`service_role` for all server code.** Rejected: bypasses RLS everywhere.
