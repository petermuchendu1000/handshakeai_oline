# ADR-0029: Feature flags live in Platform only

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off. Amends `02` row 16.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `02_stack_and_services.md` row 16; `26_platform.md` §2.2, §4.8; `30_security_privacy_compliance.md` §11.1; `33_observability_testing_devops.md` §12, OBS-C4; `35_integration_resolutions.md` R-144; ADR-0008

## Context

`02` chose PostHog for "analytics and feature flags"; 26 designed server-side flags with versioning and two-person kill switches. Two flag systems would disagree, and PostHog flags need client evaluation or a consent question.

## Decision

1. All flags are rows in `platform.feature_flags`, declared in code (`flags.ts`), synced by the release sync (ADR-0032), evaluated server-side in Server Components (work with JavaScript off), versioned and audited, and propagated within seconds through a KV version stamp.
2. Kill switches (for example `pay.payouts_enabled`) need two people to change in production.
3. PostHog is used for analytics only; an experiment exposure is a `TrackEvent`.

## Consequences

**Positive**
- No third-party dependency on kill switches; no consent issue; flags are part of the audit trail.

**Negative**
- No PostHog experiment UI; experiments are rare at MVP.

## Alternatives considered

- **PostHog flags.** Rejected for the reasons in Context.
