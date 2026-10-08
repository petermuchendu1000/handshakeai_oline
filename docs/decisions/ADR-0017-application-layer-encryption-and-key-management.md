# ADR-0017: Application-layer encryption and key management without a cloud KMS

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off; must be accepted before the first `*_ciphertext` column ships.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `00_conventions.md` §14; `21_delivery_datasets.md` §4.1; `22_communications.md` §2.2; `17_pay_payouts.md` §2.2; `30_security_privacy_compliance.md` §6.3, §6.4, C-6, C-7; `35_integration_resolutions.md` R-077, R-078; ADR-0010, ADR-0028

## Context

`00` §14 requires envelope encryption for tax IDs, licence numbers and similar values. Modules cited a "KMS key reference" and a "module KEK", but the stack has no KMS, and W-8BEN PDFs and screening media were planned as plaintext objects.

## Decision

1. **Columns.** WebCrypto AES-256-GCM with a fresh 256-bit DEK per value, 96-bit random IV, DEK wrapped with AES-KW under a KEK. AAD = `<schema>.<table>.<column>:<row id>`. Envelope `bytea`: format byte `0x01`, KEK id, wrapped DEK, IV, ciphertext and tag.
2. **KEK families in Doppler**, bound to the Workers as secrets: `KEK_PII_V<n>` (`pii:sensitive` columns) and `KEK_SECRETS_V<n>` (third-party credentials such as delivery destinations, webhook secrets, share-link tokens). "KMS key reference" and "module KEK" in module documents mean the KEK id.
3. **Registry.** `encryptedFields.ts` (26 library) lists every encrypted column and its family; CI fails on an unregistered `*_ciphertext` column or a registered column readable by `authenticated`. Search and de-duplication use keyed hashes, never ciphertext.
4. **Objects.** Objects in `pii:sensitive` buckets (`tax-forms`, `screening`, sensitive `evidence`) are `age`-encrypted (X25519) to `FILES_AGE_IDENTITY_V<n>` before upload; reads stream through `platform.StreamDecryptedFile`, audited like a signed URL.
5. **Rotation.** New KEK version for new writes; `platform.rewrap_ciphertexts` re-wraps DEKs; the old KEK is disabled, kept 30 days, then destroyed with DR `ACCESS/key_destroyed`. Yearly by default.
6. **Escrow.** Each KEK version and the files identity are encrypted to the offline backup identity and stored in two physical places.
7. **Upgrade trigger.** A lab contract or SOC 2 control requiring HSM-backed keys → AWS KMS behind the same `KeyWrapPort` (per-key monthly fee [verify]); recorded in `02`.

## Consequences

**Positive**
- $0; no network call inside transactions; a leaked storage key or database dump does not reveal sensitive values.

**Negative**
- Key custody rests on Doppler and the founder's escrow discipline.

## Alternatives considered

- **AWS or GCP KMS now.** Rejected: monthly cost per key and a network call per wrap, for a threat model the Doppler design already covers.
- **pgsodium / Vault in Postgres.** Rejected: keys next to the data they protect.
