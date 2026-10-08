<!--
Title: Conventional Commit with the module scope, e.g. feat(pay): approve pay run with two people.
Open as a draft while iterating (cheap CI); mark ready once `pnpm check` and `pnpm test:db` pass locally.
Labels: `preview` uploads a preview version, `e2e` runs the Playwright smoke.
A box that does not apply is ticked with "n/a — reason". Items marked CI are enforced by pr.yml.
This template is 33 §14 (Definition of Done) followed by 30 §13 (security checklist), verbatim.
-->

## What and why

<!-- One concern. What changes for whom; link the blueprint page IDs, module document sections, D-xx and C-xx. -->

## How it was verified

<!-- Commands run and their results; screenshots for every UI change (desktop 1440x900 and mobile 390x844). -->

## New runtime dependencies, secrets or vendors

<!-- Each new runtime dependency: why, licence, Workers-compatible. Each new secret: Doppler configs. Each new vendor or paid trigger: 02 row and ADR. "None" if none. -->

## Rollback

<!-- `wrangler rollback`, plus the forward fix in the migration header where a migration is involved. -->

---

## Definition of Done (33 §14)

**Scope and traceability**
- [ ] One concern; title in Conventional Commit form with the module scope (`feat(pay): …`).
- [ ] Links: blueprint page IDs, module document section, decision IDs (D-xx) and commitments (C-xx) the change touches.
- [ ] If behaviour differs from the module document, the document is updated in this PR or an open question is added to its §11.

**Code and boundaries**
- [ ] Lint, typecheck (strict), architecture rules, copy lint and test-ID check pass. **CI**
- [ ] Other modules are reached only through `@pantheons/contracts`; no new cross-module dependency. **CI**
- [ ] Domain code is pure (injected clock and randomness). **CI**
- [ ] Every N value is a parameter read with `getParameter(key, at)`; no literal thresholds (`00` §12.3).
- [ ] New provider calls go through a port; none inside a database transaction (`00` §10).

**Data**
- [ ] Migrations follow §6.2: header and class, one schema, RLS enabled and forced, named policies, PII comments, append-only trigger where the table is a ledger, no mutation of ledgers. **CI** (`db:lint`)
- [ ] pgTAP: a per-table file for each new table, with cross-tenant denial for tenant tables and `assert_append_only` for ledgers. **CI** (coverage rules)
- [ ] Generated types updated. **CI**
- [ ] The change is expand-only, or it is a contract migration whose `contract-after` release has been live long enough. **CI** (production gate)

**Behaviour and tests**
- [ ] Tests at the right layer (§7.1) for every new rule; every invariant or commitment control this PR implements carries the exact test ID from the module document. **CI** (`test:ids`)
- [ ] Every consequential command declares `consequential: true` and a reason-code family, and writes its DR (`00` §12.1). **CI** (generic integration test)
- [ ] Every new event has a zod schema, a version, a JSON Schema snapshot, at least one consumer or `auditOnly`, and `pii` of `none` or `pseudonymous`; consumers are idempotent. **CI**
- [ ] Error paths return `AppError` codes listed in the module document; `precondition` errors name what is missing (`00` §11).
- [ ] New pages export `pageId`, render facts with JavaScript off, pass axe, and keep lab views pseudonymous (canary scan). **CI** where e2e ran

**Copy and privacy**
- [ ] UI strings are in the catalogues; lexicon terms used; no banned words; commitment statements behind a copy gate; no hand-typed figures (`00` §13, CLAUDE.md principle 5). **CI**
- [ ] No personal data in logs, events, analytics properties or Sentry context; new analytics events are registered with a schema and respect C9. **CI** (logger types, analytics registry)
- [ ] No new PII store outside the tables listed in `30`.

**Operations**
- [ ] New jobs are declared in `jobs.ts` with idempotency key, `maxRuntimeSeconds` and `isCommitmentCritical`; critical ones declare their grace for the composite heartbeat (H3) and have a runbook.
- [ ] New alerts are in §9.3 with a runbook; new free-tier usage is metered; a new vendor or paid trigger is recorded in `02` and an ADR.
- [ ] Unfinished user-facing work is behind a `release` flag with `removeBy`; kill switches declare their safe state.
- [ ] Rollback is `wrangler rollback` plus, where needed, a written forward fix in the migration header.

**Security** (the PR template also appends `30` §13's security checklist verbatim; the items below are the ones this document's pipeline enforces)
- [ ] No secrets in code, fixtures or logs (gitleaks). **CI**
- [ ] New environment variables are in `env.ts` and in Doppler `dev`, `ci`, `preview` and `prd`.
- [ ] New runtime dependencies are Workers-compatible, licence-allowed and justified in the PR description. **CI** (denylist and licences)

---

## Security checklist (30 §13)

**Schema and data**
- [ ] [CI] Every new table has `enable` and `force row level security` and at least one `select` policy; tables nobody reads from a session have an explicit `using (false)` policy.
- [ ] [CI] Every new tenant table has `lab_org_id not null`, a composite foreign key to its parent and a generated cross-tenant denial test (§5.3).
- [ ] [CI] Every new append-only table has the `platform.forbid_mutation()` trigger, no update or delete policy, insert-only writer grants, and an update-and-delete-as-every-role test.
- [ ] [CI] Every column in a table holding personal data carries a classification tag (§7.1); any `pii:sensitive` column is on the allow-list with a DPIA reference.
- [ ] [CI] Any `*_ciphertext` or `*_enc` column is registered in `encryptedFields.ts` and has its `select` revoked from `authenticated`.
- [ ] Free text that may contain personal data in an append-only record lives in an erasable companion table referenced by hash (`00` §8.4).
- [ ] A retention category exists for the new data, and the owning module registered a `platform.retention_targets` row if it deletes anything.
- [ ] The migration is expand-then-contract and never issues `UPDATE`/`DELETE` grants on a ledger (`02` §5).

**Authorisation**
- [ ] Every new command has `authorize`, the permission exists in `iam.permissions`, and the role matrix in the module doc is updated.
- [ ] Every consequential command calls `recordDecision` (`00` §12.1) and two-person actions check distinct, conflict-free approvers.
- [ ] Every new `security definer` function sets `search_path = ''`, is owned by a non-login owner role, revokes `execute` from `public`, and validates its arguments.
- [ ] [CI] No code outside `db.withActor` issues `set role` or `set local role`.
- [ ] [CI] No import of the Supabase admin client or the admin key names (`SUPABASE_AUTH_ADMIN_KEY`, `SUPABASE_STORAGE_ADMIN_KEY`) outside `AuthAdminPort` and `StorageAdminPort` (§4.6, `35` R-072).
- [ ] Cross-tenant object access returns `404`, not `403` (`00` §11).
- [ ] Any new step-up requirement uses `iam.RequireRecentMfa` with `iam.step_up_max_age_seconds` (or shorter).

**Tenant isolation and lab views**
- [ ] [CI] Lab-facing queries and API responses pass the read-model contract test: no direct identifiers, no country of residence, no per-person time (X10).
- [ ] Aggregates shown to labs use `suppressSmallN`.
- [ ] [CI] No authenticated route is cached (ISR, data cache, `unstable_cache`) and authenticated responses send `Cache-Control: private, no-store`.
- [ ] Nothing tenant-specific is written to KV, queue messages or logs beyond IDs.

**Personal data, events and logs**
- [ ] [CI] Event payload schemas declare `pii` as `none` or `pseudonymous` and contain no free text, names or emails (`00` §9.1).
- [ ] Logs and error `details` contain typed IDs only; the log scrubber covers any new field names.
- [ ] Staff access to PII goes through a reveal function with a purpose code and `platform.record_audit`; tenant-relevant access is `client_visibility = 'visible'`.
- [ ] The practitioner's data export (`ExportPractitionerData`) includes any new practitioner data, and account-deletion handling erases or retains it per its category.
- [ ] Any new processing that meets a DPIA trigger (§8.6) links its DPIA.

**Secrets and cryptography**
- [ ] [CI] gitleaks secret scan passes; no secret in code, fixtures, logs, events, client bundles or `NEXT_PUBLIC_` variables.
- [ ] New secrets are added to Doppler (`dev`, `preview`, `prd`, or `backup`), reach Workers through `wrangler secret bulk` at deploy (no config syncs), and are added to the inventory in §6.2 with rotation and compromise steps.
- [ ] Cryptography uses the shared helpers (`encryptField` and `hmacWithPepper`, 26 library; `ArtifactSigner.sign(purpose, …)` for every Ed25519 signature, `35` R-079); no hand-rolled algorithms, no `Math.random` for tokens, constant-time comparison for secrets.

**Files and external calls**
- [ ] Uploads go through `RegisterUpload` and `FinaliseUpload` with a bucket MIME allowlist and size limit; downloads only through `IssueSignedUrl` or the decrypting route after an RLS-checked read.
- [ ] No external call inside a database transaction (`00` §10).
- [ ] Inbound webhooks verify the signature over the raw body before parsing and dedupe by provider event ID.
- [ ] Outbound requests to lab-supplied URLs use the SSRF guard (§3.5).
- [ ] Any new vendor or new data sent to an existing vendor went through §11.2.

**Web surface**
- [ ] Server Actions and mutating Route Handlers check origin (or a bearer credential), validate input with zod, and return `Result` errors without PII.
- [ ] [CI] CSP and security headers unchanged or deliberately updated; no third-party script on `app.`, `labs.`, `ops.`, and none at all on `/w/*`.
- [ ] Redirect targets are same-origin paths.
- [ ] User-supplied content is rendered as text, never as HTML.

**No spyware (C9)**
- [ ] [CI] No new Work log event type, analytics property or T&S rule input outside the published lists (`15`, `26`, `25`).
- [ ] No new capture of keystrokes, pointer movement, clipboard, screen, camera, microphone or other tabs; vendor SDK defaults (replay, autocapture, input breadcrumbs) stay off.

**Dependencies and build**
- [ ] [CI] Lockfile updated deliberately; new dependencies reviewed for maintenance, licence and install scripts; GitHub Actions pinned by commit SHA.
- [ ] [CI] Lint, typecheck, unit, RLS and integration tests pass (CLAUDE.md engineering rules).

**Copy**
- [ ] [CI] No security or privacy claim in UI copy that A-27 has not marked live (copy gates, CLAUDE.md principle 5); retention and notice periods render from parameters.
