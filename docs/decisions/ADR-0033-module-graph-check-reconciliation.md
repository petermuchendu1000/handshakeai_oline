# ADR-0033: Module-graph check reconciliation (integration round 3)

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off. Amends `00` §2, §3.2 and `03` §2.6.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `00_conventions.md` §2, §3.2, §16.1; `03_domain_model.md` §2.6; `26_platform.md` §5.1; `31_audit_ledger_events_jobs.md` §2.1, §3; `33_observability_testing_devops.md` §2.5, §7.2; `_integration_notes.md` "Integration round 3 (module-graph check)"; ADR-0022, ADR-0024, ADR-0027

## Context

The module-graph check (`pnpm --filter @pantheons/arch check`, `33` §2.5) reads the module manifests generated from the documents. Its first run found 70 errors and 25 warnings. Most were edits inside module documents (missing reason-code families, consumer columns, payloads that lacked their ordering key). Three findings needed a rule in `00` or `03` to change:

1. Two platform functions were used as kernel commands but were not in the kernel list: `RemoveDocument` (26 already marked it kernel next to `IndexDocument`) and `StreamDecryptedFile` (the decrypting read route for `age`-encrypted objects, R-078, called by 12's `RevealScreeningRecording` and 17's `RevealPayoutDetail` inside their own request, exactly like `IssueSignedUrl`).
2. The test ID `ids.prefixes_unique` (`00` §3.2) does not match the canonical test-ID form of `33` §7.2 (`<owner>.<segment>…`, owner one of the module schemas, `sec` or `e2e`).
3. Events that only 20 Open Ledger reads through a reporting view had no subscriber and no audit-only mark, so `00` §16.1 ("every event published has at least one consumer or is marked audit/analytics only") failed for 16 events.

## Decision

1. The platform kernel list in `00` §2 and `03` §2.6 adds `StreamDecryptedFile` and `RemoveDocument`. Both write only `platform` tables (the `download` audit row; `platform.search_documents`) and call no module, so the command graph stays acyclic. The code list in `packages/kernel/src/kernel-commands.ts` must carry the same two names.
2. The prefix-registry test is `platform.ids_prefixes_unique` (owner 26 Platform, the shared kernel that carries the registry code).
3. In `31` §3 an event that no module subscribes to and that 20 reads through a view is written `(20), a/a only`. The generator reads `a/a only` as `auditOnly: true`.

## Consequences

**Positive**
- The check passes on the documents, so the generated contracts and manifests can be trusted as the source for code.
- One spelling for test IDs everywhere, so A-27 evidence matching (ADR-0027) works for the ID registry test.

**Negative**
- Two more kernel functions to keep `security definer` and side-effect free.

## Alternatives considered

- **Route `StreamDecryptedFile` through a 26 query instead of a kernel call.** Rejected: the route writes the same `download` audit row as `IssueSignedUrl`, which is already kernel; treating the two read paths differently would make no difference to safety and would add a special case to the boundary rule.
- **Teach the check that `(20)` alone means audit-only.** Rejected: `(20)` says who reads the fact, not that no subscriber is intended; the explicit mark keeps `00` §16.1 literal.
