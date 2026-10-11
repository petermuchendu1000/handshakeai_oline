# ADR-0038: Event payloads keep `.passthrough()`; a read gate replaces the validation they do not do

- **Status:** Accepted (11 Oct 2026). Implemented as module-graph check 11 (`pnpm arch:graph`).
- **Deciders:** Claude (module 17 defect sweep), recorded for everyone writing a subscriber afterwards
- **Related:** `tooling/arch/src/generate/payload-reads.ts`, `tooling/arch/src/checks.ts` check 11,
  `tooling/arch/test/checks.test.ts`, `docs/architecture/31_audit_ledger_events_jobs.md` §2.1, §3,
  `docs/architecture/33_observability_testing_devops.md` §2.5

## Context

Every event payload in `packages/contracts/src/<owner>/events.ts` ends in `.passthrough()`. The file is
generated, and its header says why: the §5.3 payload tables the generator reads list **key fields only**
(31 §2.1 "shortened"), so a strict object would reject real events over fields the document never meant to
be exhaustive.

The cost is that a consumer reading a key the owner does not declare gets `undefined` instead of an error.
Nothing else catches it either: most subscribers widen the envelope to `Record<string, unknown>` before
indexing it (`const p = payload(e); p['foo']`), so `tsc` has nothing to check against, and the handler then
takes a branch nobody intended. A sweep of all seventeen `src/subscribers.ts` files on 11 October 2026 found
**785 payload reads, 58 of them of keys the owner does not declare.** Among them:

- `pay.on_appeal_decided` read `fraud_finding_id` from `standing.appeal.decided`. The field is
  `fraud_finding_dr_id`. `withFraudFinding` was therefore always `false` and the forfeiture branch was
  unreachable — a pay decision that is supposed to follow a fraud finding, never taken, with nothing in the
  append-only record to say it had been skipped (CLAUDE.md principle 2).
- `pay.on_account_review_decided` read `finding` and `fraud_finding_id` from
  `standing.account_review.decided`, which carries neither. The guard never fired, so every closed account
  review wrote a `basis_closed` condition with `with_fraud_finding = false` and `pay.hold_basis_closed`
  auto-released held pay that a fraud finding was meant to keep held — the same defect pointing the other
  way, at money.
- `delivery.on_agreement_computed` tests `scope_kind === 'batch'` on an event with no `scope_kind`, so
  `ResumeBatchAgreement` has never run.
- `content.on_claimability_changed` reads `commitment_id ?? code` where 25 publishes `commitment_code`, so
  the commitment-claimability cache has never been written.

The nullable half of the same class had already shipped three times on
`iam.account_deletion.completed.practitioner_id` once the producer started emitting `null`: one handler
crashed inside `toUuid("null")`, one failed `z.uuid()` through ten retries and stopped a C15 erasure for
every lab-member and staff closure, and one had never run at all.

## Decision

**`.passthrough()` stays.** It earns its keep: a producer adding a field to its §5.3 table must not break
every consumer on the next deploy, and the documents are explicitly non-exhaustive, so strictness here would
reject correct events. Two live reads depend on it on purpose — `pay.on_work_session_closed` reads
`field_id` and `rate_quote_id` "only if a payload ever carries them" (R-021), and falls back to 14 and to
17's own card lookup.

**What passthrough stops validating is validated statically instead.** Module-graph check 11 parses each
`modules/<m>/src/subscribers.ts` with the TypeScript parser, collects every payload key each subscriber
reads, and compares it with the key tree the owner's generated descriptor declares.

- A key no event reaching that expression declares is an **error**.
- A key only *some* of a shared handler's events declare is a **warning** — a polymorphic read behind a
  fallback is legitimate (12's `practitionerOf` falls back to the envelope subject).
- A **nullable or optional** declared field read where nothing tests it is a **warning**, because the guard
  test is syntactic and cannot see every shape of guard.
- A read the parser can see happening but cannot name a key for is a **warning that says so**. A gate that
  silently skips call sites is worse than no gate, because it will be trusted.

The 58 instances that existed when the check was written are a **shrinking backlog**
(`KNOWN_UNDECLARED_PAYLOAD_READS`), reported as warnings and each triaged in that file, because fixing one
is the owning module's call and some need a query rather than a renamed key. Nothing is added to the list; a
stale entry is itself a warning, so deleting a fix never breaks the build. This is the same shape as check
10's `KNOWN_LOCAL_UPSTREAM_DESCRIPTORS`, for the same reason.

**A consumer never gets a field added to an event so that it compiles.** When the event genuinely lacks what
the consumer needs, either the owner adds it to its own §5.3 table and
`pnpm --filter @pantheons/arch generate` writes the contract, or the consumer queries the owner. The check's
error message says so, because that is the wrong turn this class invites.

## Consequences

- `pnpm arch:graph` gains one check and 0 new errors. Its teeth were verified both ways: adding
  `realId(p['fraud_finding_id'])` back into `pay.on_appeal_decided` takes the error count from 1 to 2 and
  the exit code to 1; removing it returns both.
- The scan is honest about its reach. Every shape it met in the current tree resolves, including a key
  passed as a string literal into a local factory (`pay`'s `fixedUnit(…, 'letter_id')` and `support`'s
  `escalationResult(…, 'signal_id')`, 8 reads). What it would *not* see, and reports rather than hides: a
  key built at run time (`p[`${kind}_id`]`), a payload handed to code in another file, and a payload read
  behind a dynamic dispatch. There are none of those today.
- A payload read in a **command or query** file, rather than in `subscribers.ts`, is outside the scan. Those
  reads go through a typed descriptor, so `tsc` already covers them; a module that starts widening payloads
  elsewhere needs the scan's root list widening with it.
- Writing "old/new end_on" in a §5.3 table, as 14 and 31 §3 did for
  `staffing.placement.ending_notice_amended`, is now a thing the generator's output shows
  ("Unparsed payload notes") and the check turns into an error at the consumer: the producer emitted
  `old_end_on`, `new_end_on`, `old_wind_down` and `new_wind_down`, the descriptor declared none of them, and
  `pay.on_ending_notice_amended` dead-lettered every amendment. Field names in those tables are names, not
  prose.
