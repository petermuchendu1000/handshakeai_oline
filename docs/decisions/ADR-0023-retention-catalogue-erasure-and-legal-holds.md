# ADR-0023: Retention catalogue, erasure orchestration and legal holds

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off; periods remain provisional until D-08.
- **Deciders:** Founder (architecture), with Claude; Legal for periods
- **Related:** `00_conventions.md` §8; `26_platform.md` §2.2, §4.7; `34_data_lifecycle_analytics.md` §4, X-1, X-4 to X-6, X-13, X-14, X-20; `32_end_to_end_journeys.md` CF-08; `31_audit_ledger_events_jobs.md` X-29; `10_identity_access.md` §4.7, §4.8; `35_integration_resolutions.md` R-121 to R-126; D-08; C15

## Context

Retention codes differed between 26 and module documents; in-command erasure skipped legal holds; a mutable legal-hold flag sat on an append-only table; account deletion "completed" before modules erased anything, with nothing aggregating their receipts; and only two modules implemented data export.

## Decision

1. **Codes.** `34` §4.2 is the canonical list of `platform.retention_policies.category_code` values (plus `deletion_replay`); every table states exactly one; `unspecified` fails CI in production migrations.
2. **Legal holds.** `platform.legal_holds` is the only mechanism. Every erasure path (executor, `RequestFileDeletion`, account-deletion handlers, privacy erasure, owner self-deletes, tenant-content deletion) calls kernel query `platform.IsUnderLegalHold(scope)`; held rows get a `held` receipt and a `platform.retention_deferrals` row, and are erased when the hold is released. `standing.evidence_items.is_legal_hold` is removed.
3. **Account deletion.** `iam.account_deletion.completed` means IAM has executed its part and fan-out begins. 10 keeps a code-declared eraser registry (11, 12, 14–19, 22–26). Each eraser writes `RecordDeletionReceipt(kind = account_deletion, closure_id, module, status)`. `iam.confirm_account_erasures` closes the closure when all receipts exist and emits `iam.account_deletion.erasure_confirmed`; after 24 h it alerts and opens a C15 incident.
4. **Export.** Every module holding practitioner data implements the read-only `ExportPractitionerData` query; 10 assembles the bundle within 48 hours.
5. **Append-only, retention-deletable** is a named table class: insert-only, never edited, whole rows deleted by `app_retention` at the end of the period with a receipt (`pay.tax_documents`, `ops.protected_consents`, `ops.exposure_session_entries`, `platform.webhook_inbox`); typed names and declarations move to hashed companion texts.

## Consequences

**Positive**
- Erasure is provable per module, litigation holds always win, and E-49 renders one honest list.

**Negative**
- Every module must implement an eraser and an exporter before launch.

## Alternatives considered

- **Central erasure by 26 across schemas.** Rejected: violates module ownership of data (`00` §2).
