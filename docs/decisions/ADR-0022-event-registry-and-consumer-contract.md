# ADR-0022: Event registry and consumer contract

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `00_conventions.md` §9.3; `31_audit_ledger_events_jobs.md` §2.2, §3, §11; `22_communications.md` §2.2, §5.4; `20_open_ledger.md` §5.4; `35_integration_resolutions.md` R-031 to R-035; ADR-0020

## Context

Seventeen hand-written module documents produced 357 events with 371 producer-declared consumer links that no consumer handles, 64 handlers no producer lists, and six name mismatches, several of which would silently break commitments (calibration never issued, restriction without notice, locked users never unlocked).

## Decision

1. **Registry.** `31` §3 is the canonical event registry (type, version, producer, ordering key, payload). In code it is the union of each module's `events.ts`; `pnpm events:catalogue` regenerates `31` §3 and `03`'s Publishes/Consumes lines. Producer names win mismatches.
2. **Consumer contract.** A consumer's `subscribers.ts` (its §5.4) is normative; producers' consumer columns are informational and generated. A producer that wants a reaction needs a consumer that owns it.
3. **20 Open Ledger never subscribes**; it reads reporting views (`rv_*`).
4. **22 Communications is catalogue-driven.** Notification types declare `trigger_events`, `resolve_on_events`, `recipient_rule`, `facts_query`; one subscriber `comms.notify_from_catalogue` handles all; staff alerts are types with `audience = staff`.
5. **Ops overviews read queries**, and search indexing is the synchronous kernel command `IndexDocument`; neither subscribes.
6. **CI.** `events_subscribers_resolve` (every subscribed name and version exists), `events_schema_matches_producer` (a module emits only in its schema), `comms.catalogue_complete` (every notifying event has a type), `events_consumer_columns_match` (documentation drift warning); `e2e.handoff_<nn>` contract tests from `32`.

## Consequences

**Positive**
- Hand-off failures become build failures, not production surprises.

**Negative**
- Documentation tables become generated artefacts; editors must not hand-edit them once code exists.

## Alternatives considered

- **Producers own consumer lists.** Rejected: wishes without owners caused the 371 gaps.
