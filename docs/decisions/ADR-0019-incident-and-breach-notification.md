# ADR-0019: Incident and personal-data breach notification model

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off; window values wait on D-84.
- **Deciders:** Founder (architecture), with Claude; Legal for values
- **Related:** `01_system_overview.md` §3.1; `26_platform.md` §4.13; `30_security_privacy_compliance.md` §12, C-10; `32_end_to_end_journeys.md` HO-19; `35_integration_resolutions.md` R-064, R-131; D-84; C15, C16

## Context

The breach-notice window was attributed to C15 in one document and C16 in another; no parameter, clock or record of the assessment existed, and tenant incident notices had no sender.

## Decision

1. **Parameters** (commitment parameters in 25, signed in A-27): `C15.breach_notice_hours` (practitioners), `C16.lab_breach_notice_hours` (labs; never longer than any signed DPA). Operational `platform.breach_authority_notice_hours` (default 72, statutory).
2. **Clocks** `SLA-BREACH-AUTHORITY` and `SLA-BREACH-NOTICE`, started when an incident is classified as a personal-data breach.
3. **Records.** `platform.incidents.kind` gains `personal_data_breach`; `platform.breach_assessments` stores the risk assessment, regimes, decision to notify and its DR (reason family `BREACH`).
4. **Notices.** 22 sends `platform.tenant_incident_notice` to lab security contacts when `platform.incident.updated` has `affects_tenant_data = true`, and practitioner notices from the same assessment; S-12 shows public incidents.
5. Values are a legal decision (D-84); until signed, C15/C16 copy about breach timing stays pre-live.

## Consequences

**Positive**
- Breach duties are tracked like every other promise, with breaches of the clock visible.

**Negative**
- Classification is a human judgement under time pressure; the runbook in `30` §12 must be rehearsed.

## Alternatives considered

- **Leave notification to the runbook only.** Rejected: no evidence trail and no clock.
