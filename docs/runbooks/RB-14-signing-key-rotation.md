# RB-14 · Signing-key rotation or compromise

*Structure per `33` §13; ADR-0018 (signing-key registry), `35` R-079. Verified against the repository on
16 October 2026.*

| | |
|---|---|
| Trigger | Scheduled rotation (yearly per purpose) or suspicion of compromise |
| Severity | P1 for a compromise; planned work otherwise |
| Commitments at risk | C11 (the Practice Record's verifiable codes) and C6 (signed Ledger artefacts) — anyone verifying a record or an export must keep being able to |
| Who | Founder; a compromise needs two people (`security_admin` + `legal_approver`) |

One registry, `platform.signing_keys`, with two purposes — `record` and `artifact` — and exactly one
`active` key per purpose. A retired key stays **published** so old signatures still verify.

## 1. First five minutes (compromise only)

1. Treat it as a security incident: `platform.DeclareIncident` and `30` §12.3 (containment, evidence,
   breach assessment).
2. Do not delete the key. Verification of everything signed with it depends on it staying published
   with its status.
3. Decide the blast radius: `record` (practitioner record codes, 19) or `artifact` (Ledger exports, 20),
   or both.

## 2. Rotate (planned)

1. Add the new private key to Doppler as `RECORD_SIGNING_KEY_<key_ref>` or
   `ARTIFACT_SIGNING_KEY_<key_ref>` in the `prd` config.
2. **Deploy** — secrets reach the Workers only through a deploy (ADR-0031): dispatch
   `deploy-production.yml` with the current SHA (RB-17 if Actions is unavailable).
3. Run `platform.RotateSigningKey(purpose)`. It probe-signs and verifies **before** activation and emits
   `platform.signing_key.rotated`; the old key becomes `retired` and stays published.
4. Verify both endpoints (§4).

## 3. Compromise

1. `platform.MarkSigningKeyCompromised(key_ref)` — two-person (`security_admin` + `legal_approver`),
   Decision Record, emits `platform.signing_key.compromised`.
2. Re-signing then happens per purpose:
   - `purpose = record`: 19 runs `record.resign_codes` on the event (a declared job,
     `modules/record/src/jobs.ts`), and 21 re-signs current delivery manifests.
   - `purpose = artifact`: start 20's `ledger.ResignArtifacts(key_ref)` from A-29 — a **command call**,
     because 20 never subscribes to events (`35` R-033) — and wait for its completion count.
3. Rotate in a new key as in §2, so there is an `active` key again.
4. Tenants' security contacts are told through `platform.tenant_incident_notice`.

## 4. Verification

- `/.well-known/pantheons-signing-keys.json` lists every key with its `purpose` and status.
- `/r/keys.json` — the permanent filtered alias for `purpose = record`, the URL printed on PDFs —
  resolves and contains the new key plus the retired one.
- A record code issued **before** the rotation still verifies; one issued after verifies with the new
  key.
- For a compromise: `record.resign_codes` and/or `ledger.ResignArtifacts` report a completion count that
  matches the number of affected artefacts.

## 5. Communication

- Planned rotation: no user-facing message. Published keys are the contract, and they stay published.
- Compromise: S-12 incident, `30` breach assessment, and the lab notice path above. Anyone holding a
  verification URL must still be able to verify — say so explicitly rather than letting a holder think
  their certificate is void.

## 6. Record

- `RotateSigningKey` emits its event; `MarkSigningKeyCompromised` writes the two-person Decision Record.
- Keep the key history: a retired or compromised key is never removed from the registry or the published
  list.

## Missing tooling

**The two commands this runbook depends on are not implemented.** `platform.RotateSigningKey` and
`platform.MarkSigningKeyCompromised` appear only in the generated manifest
(`modules/platform/src/manifest.ts`, generated from `26`), and `modules/platform/src/commands/` has no
signing-key file. `ledger.ResignArtifacts` and `record.resign_codes` **do** exist
(`modules/ledger/src/commands/export.ts`, `modules/record/src/jobs.ts`). Until the registry commands are
built, there is no safe rotation path: adding a key to Doppler and deploying changes nothing by itself,
because nothing activates it. A compromise today would have to be handled as a `30` §12 incident plus
RB-09 (secret rotation) with the re-signing jobs run by hand, and the published key list corrected
manually — record that in the incident rather than claiming a rotation happened.
