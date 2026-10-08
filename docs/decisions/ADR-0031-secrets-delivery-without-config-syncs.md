# ADR-0031: Secrets delivery without Doppler config syncs

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off. Amends the delivery part of ADR-0010 and `02` row 19, §4.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `02_stack_and_services.md` row 19, §4, §5, §7; `30_security_privacy_compliance.md` §4.5, §10.2; `33_observability_testing_devops.md` §4.3, OBS-C8, OBS-C9; `35_integration_resolutions.md` R-151; ADR-0010, ADR-0032

## Context

Doppler Free allows five config syncs; the topology needs more targets (two Workers in two environments plus GitHub). GitHub Free private repositories lack environment secrets and reviewers [verify], which `02` and `30` assumed.

## Decision

1. Each GitHub Actions workflow holds one Doppler service token for the config it needs (`DOPPLER_TOKEN_PREVIEW`, `DOPPLER_TOKEN_PRD`, `DOPPLER_TOKEN_BACKUP`) and downloads secrets at run time; nothing is synced to GitHub.
2. Workers receive secrets through `wrangler secret bulk` during deploy, from the same download; zero Doppler config syncs are used.
3. `migrator`'s password lives in Doppler `prd`/`preview`, not in a GitHub environment. Pull requests never see production secrets; fork PRs get none.
4. Gates that GitHub Free cannot enforce (protected branches, environment reviewers, secret scanning) are enforced inside workflows (ADR-0032) and by gitleaks.
5. **Paid trigger:** a second human with write access, or a lab asking for branch-protection evidence → GitHub Pro or Team [verify price].

## Consequences

**Positive**
- Fits Doppler and GitHub free plans; one secret source per environment.

**Negative**
- Rotations need a redeploy to reach Workers (acceptable; deploys are cheap).

## Alternatives considered

- **Doppler Team for unlimited syncs.** Rejected: a paid line with no functional gain.
