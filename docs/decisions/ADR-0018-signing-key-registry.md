# ADR-0018: One Ed25519 signing-key registry for Record and artifacts

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off; required before 19, 20 or 21 sign anything.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `19_practice_record.md` §2.2, §4.11; `20_open_ledger.md` §8; `21_delivery_datasets.md` §4; `26_platform.md` §8; `30_security_privacy_compliance.md` §6.5, C-5; `34_data_lifecycle_analytics.md` X-22; `33_observability_testing_devops.md` RB-14; `35_integration_resolutions.md` R-079; ADR-0010

## Context

Three signing paths existed: 19's `record.signing_keys` published at `/r/keys.json`; an unversioned `ARTIFACT_SIGNING_KEY` at `/.well-known/…` with no rotation or compromise flow; and free-text `signing_key_id` columns in 20 and 21.

## Decision

1. **Registry.** `platform.signing_keys` (`key_ref`, `purpose` in (`record`, `artifact`), `public_key`, `fingerprint_sha256`, `status` in (`active`, `retired`, `compromised`), `activated_at`, `retired_at`, `compromised_at`, DR ids); one `active` key per purpose. 19's `record.signing_keys` is dropped.
2. **Private keys** in Doppler: `RECORD_SIGNING_KEY_<key_ref>`, `ARTIFACT_SIGNING_KEY_<key_ref>`. Generated in memory on the founder's machine; never written to disk; not escrowed.
3. **Port.** `ArtifactSigner.sign(purpose, canonicalPayload)` → `{key_ref, signature}`; verification reads the registry.
4. **Commands.** `platform.RotateSigningKey(purpose)` (probe sign and verify before activation) and `platform.MarkSigningKeyCompromised(key_ref)` (two-person `security_admin` + `legal_approver`, DR); events `platform.signing_key.rotated` and `.compromised`. 19 re-signs verify codes on a `record` compromise; 20 and 21 re-sign current artefacts and deliveries within retention.
5. **Publication.** `/.well-known/pantheons-signing-keys.json` lists every key with `purpose` and status, forever; `/r/keys.json` is a permanent filtered alias (`purpose = record`) because it is printed on PDFs.
6. 20 and 21 store `signing_key_ref` referencing the kernel table.

## Consequences

**Positive**
- One state machine, one runbook, one command for a solo operator; purposes stay separate so a compromise is contained.

**Negative**
- 19 depends on 26 for key custody (acceptable: 26 is the shared kernel).

## Alternatives considered

- **Two registries (30 C-5's first proposal).** Rejected: duplicate code and runbooks for the same state machine.
- **A single key for everything.** Rejected: a compromise would invalidate every Record verification.
