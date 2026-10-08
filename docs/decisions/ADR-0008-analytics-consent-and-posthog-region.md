# ADR-0008: Analytics, consent and PostHog region

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `02_stack_and_services.md` row 16, §11; `26_platform.md` §4.11; `34_data_lifecycle_analytics.md` §7; `23_content_benchmarks.md` S-17; `35_integration_resolutions.md` R-019, R-127, R-128, R-155; ADR-0029; D-22, D-43; C9, C15

## Context

The no-spyware principle (C9) and minimal data (C15) limit what we may measure. Two consent stores existed (`content.cookie_consents`, `platform.analytics_consents`), event naming was inconsistent, the blueprint asked for per-answer and scroll-depth telemetry, and the PostHog region was open.

## Decision

1. **Tools.** PostHog Cloud **EU** (free plan) for product analytics, session replay off at project level, autocapture off on `/w/*`, reverse-proxied through our domain; Cloudflare Web Analytics (cookieless) for marketing pages. PostHog is never a flag provider (ADR-0029) and never a source for a published figure (C6).
2. **Consent.** One store, `platform.analytics_consents` (keyed hash of the subject, surfaces `marketing`, `app`, `labs`, `ops`, `gpc_signal`, `expires_at`; re-prompt after 12 months). 23's S-17 calls `platform.RecordAnalyticsConsent`; `content.cookie_consents` is dropped. Marketing runs without a banner (cookieless); product analytics in the app only after opt-in; the workspace sends lifecycle events only.
3. **Naming.** `<surface>.<page_or_component>.<past_tense_verb>` with `page_id`.
4. **Refusal list** (`34` §7.4) is binding: no per-answer, shortcut, keystroke, pointer, scroll-depth, time-to-first-answer or query-text events. Domain facts are measured from the database through the Ledger.
5. Identifiers sent to PostHog are keyed hashes (`ANALYTICS_ID_PEPPER`); account deletion deletes the PostHog person.

## Consequences

**Positive**
- Analytics cannot become surveillance by accident; consent has one truth.
- EU hosting simplifies transfer terms for EU and UK practitioners at no cost.

**Negative**
- Fewer behavioural insights than competitors collect; product questions are answered from domain data instead.

## Alternatives considered

- **PostHog US Cloud.** Equal cost; rejected because the stricter regime is the safer default (revisit only if D-43 finds a contractual blocker).
- **Self-hosted PostHog.** Rejected: needs a server and operations time.
