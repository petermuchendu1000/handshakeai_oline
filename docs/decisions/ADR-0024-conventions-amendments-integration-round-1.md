# ADR-0024: Amendments to the conventions and domain model (integration round 1)

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off. Required by `00` §1.2 for every change to `00`.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `00_conventions.md`; `03_domain_model.md`; `35_integration_resolutions.md` R-007, R-018, R-019, R-021, R-023, R-024, R-026, R-030, R-112, R-115; ADR-0016, ADR-0017, ADR-0022, ADR-0023, ADR-0026

## Context

The first integration round found conventions that module documents could not follow as written, and `03` lists that had drifted from the modules. Larger changes have their own ADRs; this one records the rest.

## Decision

1. **Kernel list** (`03` §2.6, `00` §2): outbox append, `RecordAudit`, clock commands (`StartClock`, `PauseClock`, `ResumeClock`, `StopClock`, `ExtendClock`), `RegisterUpload`, `FinaliseUpload`, `IssueSignedUrl`, `RequestFileDeletion`, `SetFileRetention`, `RecordDeletionReceipt`, `IndexDocument`, `CheckRateLimit`, idempotency keys, and 18's kernel commands; kernel read helpers `platform.IsUnderLegalHold`, `platform.PreviewDueAt`, `app.uuid_v5`.
2. **Cross-module references** are plain `uuid` columns validated by the owner's query; no foreign key crosses a module schema except into the shared kernel (`platform.files`, `platform.sla_clocks`, `platform.signing_keys`).
3. **Views.** Every view is `security_invoker = true, security_barrier = true`; reporting views are `rv_<name>`, access views `<name>_v`.
4. **Classification.** Column tags `pii:direct`, `pii:sensitive`, `pii:indirect`, `tenant:confidential`, `internal`, `public`; `platform.files.classification` uses the underscore forms. Upload scanning is structural (`clean`, `blocked`); antivirus only by a later ADR.
5. **Identifiers.** `00` §3.2/§3.3 register every typed and reference prefix declared by modules; CI checks uniqueness.
6. **Analytics names** are `<surface>.<page_or_component>.<past_tense_verb>`.
7. **Reason-code families are data** (`standing.reason_code_families`), not a check constraint.
8. **Append-only enforcement** adds a statement-level `BEFORE TRUNCATE` trigger; `00` §8.2 item 4 names `pay.journal_entries` as the v1 chained pay table.
9. **Published figures** (`03` X11) resolve to a Ledger definition version, a published benchmark result row, or an export-schema datasheet field definition.
10. **`03` regeneration.** Module documents are authoritative for their own entities, commands and queries; `03` §3 lists are regenerated from them.

## Consequences

**Positive**
- Conventions that every module can follow; `03` stops drifting.

**Negative**
- One more round of edits across all module documents (`35` §11).

## Alternatives considered

- **One ADR per amendment.** Rejected: ten small ADRs for one integration pass add noise without adding traceability (`35` keeps the per-item record).
