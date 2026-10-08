# ADR-0025: Identity verification data minimisation (amends ADR-0005)

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off and the D-43 review confirms the Didit flows. **Amends ADR-0005** (decision 2: storage of results and raw payloads; decision 3: manual-review path).
- **Deciders:** Founder (architecture), with Claude
- **Related:** `11_practitioner_profile.md` §1.3, §3.4, §8; `26_platform.md` §2.2, §4.2; `30_security_privacy_compliance.md` C-4, C-12, §6.4; `35_integration_resolutions.md` R-091, R-092; ADR-0005; D-43, D-08; C15

## Context

ADR-0005 and 11 promise that no identity-document image is stored on our side, but 26 planned an `identity-documents` bucket, 11's manual review asked for "one named document" with no storage path, and ADR-0005 appends raw Didit webhook payloads, which contain check details we promised not to keep.

## Decision

1. **No identity-document images or biometric media are stored by us.** Manual and accessibility reviews use a second Didit session (document-only or assisted flow) or a live video check by a `verification_officer` with no recording. 11's `requested_check_code` is one of `didit_document_only`, `didit_assisted`, `live_video_check`. The `identity-documents` bucket and the `identity_document` retention category do not exist.
2. **Webhook allowlist.** `platform.ReceiveWebhook` stores, for providers marked `pii:sensitive` (Didit), only the verified envelope fields: session reference, status, event id and check outcomes. The ACL fetches detail from the vendor API when needed and never persists it. Retention category `webhook_payload_didit` (short, D-08).
3. **Fallback** if D-43 shows Didit cannot run a document-only flow: an `age`-encrypted, officer-only bucket deleted `C15.manual_idv_document_retention_days` after the decision, recorded as a further amendment.

## Consequences

**Positive**
- No document or biometric media in our breach surface; C15 copy stays true.

**Negative**
- Manual reviews depend on the vendor's flows or a live call.

## Alternatives considered

- **Store ID images encrypted for manual review by default.** Rejected unless the vendor cannot support the manual path.
