# ADR-0032: Release process

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off. Amends `02` §5.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `02_stack_and_services.md` §5; `33_observability_testing_devops.md` §5, §11, OBS-C8, OBS-C12, OBS-C13, OBS-C15; `26_platform.md` §7; `35_integration_resolutions.md` R-118, R-143, R-151; ADR-0001, ADR-0020, ADR-0029, ADR-0031

## Context

`02` §5 assumed GitHub environment approvals and a full preview plus Playwright on every PR, which the free minutes and free private-repo features do not support. Modules described catalogue syncs that "fail the deploy" without saying how a failure after the traffic switch is undone.

## Decision

1. **Build once, promote.** `main.yml` builds one artefact with a release manifest, tests it, deploys it to staging and runs the full e2e smoke there. PR previews and e2e run on demand.
2. **Founder-dispatched production deploys** (`deploy-production.yml` with a SHA). The workflow enforces its own gates: green checks for that SHA, staging success, deploy guard, verified pre-migration backup.
3. **Deploy guard.** `platform.deploy_guard` refuses deploys inside pay-run windows, Ledger freeze and publication, maintenance windows and open critical incidents (unless the deploy names the incident).
4. **Two-phase release sync.** `platform.release_preflight` validates every catalogue (schedules, flags, brief types, metric consumers, notification types, contact routes, content) against production before the traffic switch; `platform.release_sync` applies after it, each part idempotent by release SHA; an apply failure triggers `wrangler rollback` (content keeps "blocks the next deploy"). The dispatcher skips schedules whose job is not in the running release.
5. **Migrations** are expand-then-contract; ledgers only ever gain columns.
6. **Pay-day wording.** If a pay run fails, the founder runs it by hand the same day (RB-01) whenever the database is available; otherwise the run is late and compensation applies automatically.

## Consequences

**Positive**
- Fits the free minutes and free repository features; no half-configured production.

**Negative**
- Releases wait for the founder to dispatch them.

## Alternatives considered

- **Continuous deployment on merge.** Rejected while one person must watch each release and pay-run windows exist.
