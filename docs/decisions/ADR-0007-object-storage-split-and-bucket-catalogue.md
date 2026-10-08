# ADR-0007: Object storage split and bucket catalogue

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `02_stack_and_services.md` §1 rows 7–8, §11; `26_platform.md` §2.2, §4.3; `30_security_privacy_compliance.md` §6.4; `34_data_lifecycle_analytics.md` §2.4; `35_integration_resolutions.md` R-005, R-076, R-078, R-091, R-093; ADR-0016, ADR-0017, ADR-0028

## Context

Private files (CVs, evidence, statements, tax forms, tenant item content, deliveries) need row-level access control next to the database; backups, exports, ISR cache and public assets need cheap, egress-free storage. Module documents disagreed on bucket names (`attachments` vs `support-attachments`), on whether an `identity-documents` bucket exists, and on whether browsers may read Storage directly by path prefix.

## Decision

1. **Supabase Storage** holds every private object. All buckets are private. Browsers never read by prefix: uploads use a server-issued signed upload URL, downloads use a signed URL (TTL 60 s; 300 s for delivery files; 120 s on Restricted tier) issued after an RLS-checked query, or the decrypting route for `age`-encrypted objects (ADR-0017). Storage insert policies check the path prefix with the table-RLS helpers.
2. **Cloudflare R2** holds backups (`pantheons-backups`, ADR-0028), the outbox archive, Ledger public artefacts, ISR cache and `public-assets`.
3. **Canonical bucket catalogue** (owner, path scope, retention category, backed up): `cv-documents` (11, p, `cv_document`, yes); `screening` (12, p, `screening_recording`, encrypted, no; v1); `evidence` (18, p/t, `standing_evidence`, sensitive objects encrypted, yes); `item-content` (15, t, `item_content`, no); `deliveries` (21, t, `delivery_content`, no); `statements` (17, p, `pay_tax_records`, yes); `tax-forms` (17, p, `pay_tax_records`, encrypted, yes); `record-documents` (19, p, `record_documents`, yes); `data-exports` (10, p, `data_export`, no); `ledger-exports` (20, t, `tenant_content`, no); `audit-exports` (26, t/s, `audit_log`, no); `certificates` (26, t, `permanent`, yes); `diligence` (23, s, `permanent`, yes); `support-attachments` (24, p/t/s, `support_ticket_body`, no); `public-assets` (23, public, R2).
4. There is **no `identity-documents` bucket** (ADR-0025). `platform.files.bucket`'s check constraint is exactly the list above.
5. Storage admin operations happen only through `StorageAdminPort` (ADR-0016).

## Consequences

**Positive**
- One list drives the files check constraint, the backup job and E-49's "what we hold".
- No browser path to an object without a fresh authorisation check.

**Negative**
- Every download needs a server round trip to mint a URL.
- Supabase Free's 1 GB storage and 50 MB upload cap apply until the Pro upgrade (ADR-0002).

## Alternatives considered

- **R2 for everything.** Rejected: no RLS next to the data; we would rebuild authorisation for every object.
- **Prefix-based direct reads with Storage RLS.** Rejected: the anon key is public, and signed URLs give us an audit row per download.
