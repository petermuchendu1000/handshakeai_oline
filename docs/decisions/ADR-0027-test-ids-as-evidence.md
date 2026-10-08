# ADR-0027: Test IDs as commitment evidence

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `33_observability_testing_devops.md` §7.2, OBS-C1, OBS-C2, §17.1 R-11, R-15, R-16; `25_ops_trust_safety.md` §4.10; `32_end_to_end_journeys.md` §12.3, Q-32-1; `35_integration_resolutions.md` R-120, R-146

## Context

Module documents name tests in two spellings (`iam_…`, `prf_…` vs dotted `<owner>.…`), one C5 control has two tests, and 25's Commitment Register requires `enforcement_controls.test_name` to equal the test in the repository.

## Decision

1. **Canonical form** `<owner>.<segments>`, owners = the 17 schema names plus `sec` and `e2e`. Legacy prefixes (`iam_`, `prf_`, `vet_`, `labs_`, `wrk_`, `plt_`, `sec_`) are normalised by the registry with a warning; documents rename on their next edit.
2. **One control, one test, one owner** (C5 pay independence: `pay.c5.pay_independent_of_invoice`, owned by 17).
3. **Registry check.** CI reports an `error` when a registered test is missing from a run, when two modules claim one control, or when an ID does not match the regex.
4. **Evidence.** CI posts results to `ops.record_enforcement_tests` with the CI job token; 25 provides `ops.list_enforcement_tests`; A-27 claimability reads them.
5. **Journeys** are `e2e.j1_…`–`e2e.j7_…`; each `32` hand-off is `e2e.handoff_<nn>`.

## Consequences

**Positive**
- A commitment cannot be claimed without a passing, named test.

**Negative**
- Renames across ten documents.

## Alternatives considered

- **Free-form names mapped by hand in A-27.** Rejected: drift is certain.
