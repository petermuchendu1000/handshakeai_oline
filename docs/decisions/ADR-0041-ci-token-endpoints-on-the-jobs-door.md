# ADR-0041: CI-token endpoints on the jobs door (a GET query path, and who opens the run row)

- **Status:** Proposed (16 Oct 2026). Becomes Accepted when the founder signs off. Amends `26` §4.4 step 4 and `26` §7; implements `33` §5.4's deploy-guard gate and `33` §7.2's A-27 reporting path.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `26_platform.md` §4.4 step 4 and item 10, §5.1 `DeployGuard`, §5.2, §7; `33_observability_testing_devops.md` §5.3, §5.4, §7.2, §11.2, §17.1 R-1, R-3; `36_infrastructure_setup_plan.md` §3; `35_integration_resolutions.md` R-090, R-143; `30_security_privacy_compliance.md` §6.2, TB7; ADR-0020, ADR-0032; RB-17

## Context

`26` §7 ends with five rows whose trigger is a **CI token** rather than a schedule, plus one backup-token row. The jobs door could not serve any of them, for two separate reasons.

1. **No resolution path that is not a schedule.** `resolveJob` (`apps/web/src/server/job-dispatch.ts`) resolves from the schedule registry and the registered flow maps only, so `platform.deploy_guard`, `ops.list_enforcement_tests` and `ops.record_enforcement_tests` — none of which is a `jobs.ts` declaration, because nothing dispatches them — answered `not_declared` → `PLATFORM.NOT_FOUND`.
2. **No path for a query.** `26` §7 gives `platform.deploy_guard` the trigger "CI token, **query**" and `33` §7.2 calls `ops.list_enforcement_tests` with `GET`, but the route exported only `POST`, and the POST contract requires a `running` `platform.job_runs` row for the token's run id (`30` §6.2). A read-only query starts no run, and the run id a CI token carries is the caller's `GITHUB_RUN_ID`, never a `job_runs` id — so even the CI-token POSTs that *did* resolve (both release phases) were refused 401, because the caller is a GitHub Actions workflow with no way to insert that row.

The cost was not theoretical. `deploy-production.yml`'s gate job calls the guard with `--method GET` and fails the deploy on any non-2xx (`tooling/ops/src/job-call.ts` exits 1), so **no production deploy could pass its own gate** unless `BOOTSTRAP=true`. And `platform.deploy_guard` had no query, command or flow anywhere: the thing `33` §5.4 and ADR-0032 item 3 rely on to keep a release out of a pay run did not exist.

## Decision

1. **The jobs door gets a `GET` for query endpoints**, declared in one registry (`apps/web/src/server/job-endpoints.ts`): `platform.deploy_guard` and `ops.list_enforcement_tests`. A GET is read-only — no `job_runs` row, no writes, no audit, nothing to finish — and that is mechanical, not a promise: a query runs through the kernel's `QueryContext`, which has no `asWriter`, and the one read-only **command** on that door runs on a transaction whose `asWriter` and `asRetention` throw.
2. **The response body is the query's own value**, not the POST envelope. `deploy-production.yml` reads `jq '[.windows[]? | select(.blocking == true)] | length'` straight off the body; an `{output: …}` wrapper would make that count 0 for every answer — a guard that always reports "clear".
3. **Token binding is unchanged.** The issuer selects the secret, `verifyJobToken` still enforces the `v1` encoding, the 300 s maximum lifetime, the ±30 s skew, `expectedJob` and the issuer allow-list (`36` §3, `35` R-090), and `x-run-id` must still equal the token's `run_id`. A GET drops only the *database* half of `30` §6.2 — the run row it has no reason to create. A query endpoint also declares which issuers may use it, so the `jobs` issuer (whose allow-list is every job) cannot read through a CI door.
4. **A CI or backup caller's run row is opened by the door**, keyed `<issuer>:<run id>` with `trigger_kind = manual`, at one past the highest attempt for that key. PLT-6 still holds through `26` §2.2's own indexes: one **successful** run per caller run id, so a re-post of a run id that already succeeded is refused `409 PLATFORM.CONFLICT` rather than recorded twice. This is also what makes `platform.release_preflight` and `platform.release_sync` reachable; they were already registered flows and lacked only the row.
5. **`platform.deploy_guard` is a query of 26** (`platform.DeployGuard`), reading each window through its owner: pay runs and the pay calendar through 17's `pay.ListPayRuns` and `pay.GetPayRun` (the run summary does not carry `send_not_before_at`, which is what `33` §5.4 states the window in terms of), the quarter freeze and publication day through 20's `ledger.GetFreezePanel` and `ledger.ListPublications`, and maintenance and incidents from 26's own tables. Never across schemas (`00` §2, §4).
6. **A fact the guard cannot read is a blocking window**, marked `unavailable` and named in the response. `33` §5.4 deploys when no window blocks, so an unregistered owner query or a parameter with no version must not read as "clear". Fail closed is the rule, not the exception.
7. **`ops.list_enforcement_tests` stays the command it already is** (`ops.ListEnforcementTests`, `consequential: false`, read-only), fenced by the read-only door, rather than gaining a second identity as a query under the same name.

## Consequences

**Positive**
- A production deploy can pass its own gate, and the gate now checks what `33` §11.2 says it checks.
- The A-27 reporting path of `33` §7.2 works end to end: CI can ask for the registered control names and post results.
- One registry answers "what can CI call", beside the one that answers "how does a job run"; a schedule always wins, so the two cannot drift.

**Negative**
- `platform.job_runs.trigger_kind` has no value for a CI call, so these runs record as `manual` and are told apart only by the `ci:`/`backup:` prefix on the idempotency key. A kind of its own is a `26` §2.2 change plus a migration; it is **owed**, not done here.
- The guard issues one `pay.GetPayRun` per pay run being prepared. That is a heavy query for a cheap fact, once per deploy.
- `content.preflight` (`23` §7) and `platform.record_restore_drill` (`26` §7, `36` §3) are still unreachable: their owning modules implement no command or query at all. `apps/web/test/job-endpoints.test.ts` lists both, and fails when either is implemented, so the list cannot be forgotten.

## Alternatives considered

- **A separate route (`/api/deploy-guard`).** Rejected: the callers, the token, the issuer allow-list and the WAF rule (`30` §3.5 TB7) are all written against `/api/jobs/*`, and a second door would need its own copy of all four.
- **Make the guard a POST with a run row.** Rejected: it is a read, `26` §7 calls it a query, and the workflow already calls it with `--method GET`. A read that writes a row cannot run while the database is read-only, which is exactly when a deploy decision matters most.
- **Have CI create the run row first.** Rejected: that needs a second endpoint reachable with the CI token (or Postgres credentials in CI), both of which widen what a CI compromise can do — the thing `35` R-090 exists to narrow.
- **Report an unreadable fact as a non-blocking note.** Rejected: it makes a silent pass the default failure mode.
