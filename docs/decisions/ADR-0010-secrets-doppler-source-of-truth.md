# ADR-0010: Secrets — Doppler as the source of truth, one secret per purpose

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off. Delivery mechanics are in ADR-0031.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `02_stack_and_services.md` row 19, §11; `30_security_privacy_compliance.md` §6.1–§6.2; `00_conventions.md` §14; `35_integration_resolutions.md` R-072, R-077, R-079, R-090; ADR-0016, ADR-0017, ADR-0018, ADR-0031

## Context

The stack has no cloud KMS. Secrets include provider keys, HMAC peppers, KEKs, signing keys, job tokens and database passwords. Module documents used unversioned names (`ARTIFACT_SIGNING_KEY`), a "KMS key reference" and a "module KEK".

## Decision

1. **Doppler** (Developer, free) holds every secret in configs `dev`, `preview`, `prd`, `backup` and `ci`. Nothing secret is committed, logged, emitted in events, placed in queue messages, Workflow state or KV, or bundled for the browser.
2. **One secret per purpose**, so a rotation or compromise touches one thing (for example `SUPABASE_AUTH_ADMIN_KEY` and `SUPABASE_STORAGE_ADMIN_KEY`, separate peppers per module, `JOB_TOKEN_SECRET` and `CI_JOB_TOKEN_SECRET`).
3. **Versioned names** for any key that protects stored data or signatures: `KEK_PII_V<n>`, `KEK_SECRETS_V<n>`, `FILES_AGE_IDENTITY_V<n>`, `RECORD_SIGNING_KEY_<key_ref>`, `ARTIFACT_SIGNING_KEY_<key_ref>`. Ciphertext and signatures record the version.
4. **Escrow vs loss.** KEKs and the backup identity are escrowed offline (losing them loses data); signing keys are not (loss means rotate).
5. The secret inventory lives in `30` §6.2 and is the checklist for rotation runbook RB-09.

## Consequences

**Positive**
- $0, one place to rotate, auditable names.

**Negative**
- Doppler's free plan keeps 3 days of activity logs; SOC 2 evidence needs Team (trigger in `02`).

## Alternatives considered

- **Infisical Free.** Comparable; rejected only because Doppler was already chosen in `02`.
- **Cloud KMS for keys.** Rejected at MVP (ADR-0017).
