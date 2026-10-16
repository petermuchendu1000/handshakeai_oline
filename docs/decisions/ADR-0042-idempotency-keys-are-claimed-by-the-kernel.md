# ADR-0042: Idempotency keys are claimed by the kernel, and the declared format is 26's own

- **Status:** Proposed (16 Oct 2026). Becomes Accepted when the founder signs off. Amends `00` §10 (the illustrative command snippet) and `13` §5.1 (the blanket "UUID").
- **Deciders:** Founder (architecture), with Claude
- **Related:** `00_conventions.md` §2, §8.5, §10; `03_domain_model.md` §2.6 rule 3; `26_platform.md` §2.2 `platform.idempotency_keys`, §3.3, §4.9 item 3, PLT-24; `13_labs_engagements.md` §5.1; `12_vetting_qualification.md` §5.1; `33_observability_testing_devops.md` §2.3 (`kernel-has-no-io`); ADR-0024, ADR-0026, ADR-0033

## Context

`00` §8.5 says "Commands that are retried by clients carry an `idempotency_key`; the result is stored in
`platform.idempotency_keys` for 24 h", and `26` §4.9 item 3 says how: a retried command "call[s]
`ClaimIdempotencyKey(scope, command, key, request_sha256)` first in the command transaction and
`CompleteIdempotencyKey` last".

Every part of that existed except the calling. `platform.idempotency_keys` was there with its constraints,
`platform.claim_idempotency_key` and `platform.complete_idempotency_key` were there and are already declared
kernel commands in `packages/kernel/src/kernel-commands.ts` — but **the kernel claimed nothing automatically**, so
honouring the key was left to each handler. Three places in the whole repo called the claim functions.

An audit of every command declaring `idempotencyKey` in its input schema found **eleven that declared it and never
referenced it again**. zod validated the key and the handler threw it away: an input that looks like it provides
retry safety and does nothing. Of the eleven, six were saved by a state-machine guard or a unique index they
happened to have for another reason; five were not, and double-wrote. Measured against the live cluster, driving
the real commands twice:

| Command | What a retry did |
|---|---|
| `support.OpenTicket` | `tickets=2`, `idempotency_key_rows=0` — two tickets, no claim row |
| `support.OpenPrivacyRequest` | `privacy_requests=2`, `statutory_clocks=2`, `companion_tickets=2` — one C15 statutory obligation carried two live deadlines |
| `standing.AddAppealInformation` | Two messages on a C4 appeal thread, with two different message ids |
| `standing.RecordPractitionerResponse` | Same shape: an append whose status guard admits the status it sets |
| `vetting.AddCaseNote` | A duplicate case note |

Nothing failed, because nothing asserted retry safety. That is the real finding: the class survived in eleven
places at once while each command looked fine on its own review.

The format was drifting at the same time. `z.uuid()` in work, standing and platform; `min(8).max(100)` in vetting;
`min(8).max(120)` in pay; `min(1).max(200)` in `work.ImportItems`; and `max(100)` with **no minimum at all** in
`support.OpenTicket` and `support.OpenPrivacyRequest`. Measured across all seventeen modules: **52 commands narrowed
the declared format to `z.uuid()`** (49 after the three work commands above moved to their own natural key). The drift was already costing real callers — `tooling/seed/src/profiles/slice.ts`
carries a comment that a readable `seed-…` label is refused by `work.ReserveNextBrief` with
`WORK.INPUT_INVALID {idempotencyKey, invalid_format}` — and the two support commands with no floor were a latent
`25P02`: a 1–7 character key passed zod and then failed `ck_idempotency_keys__key` inside the claim, aborting the
transaction and reaching the caller as an opaque `SUPPORT.INTERNAL`.

## Decision

### 1. `executeCommand` claims and completes the key

The kernel claims a declared `idempotencyKey` before the handler and completes it after, for every command whose
parsed input carries one. This is one rule about every command, so it belongs with the kernel guards every module
already gets for free — input validation, authorisation, writer-role fencing, the Decision Record rule. Fixing
eleven handlers would have left the twelfth to be written wrong.

`packages/kernel` may not reach a database (`kernel-has-no-io` in `tooling/arch/dependency-cruiser.cjs`: it depends
on zod only), so the claim is a **port**, `IdempotencyStore`, that the composition root wires to 26's
`security definer` functions — the same shape as `DecisionRecorder` and `AuditRecorder`. No new cross-module
dependency: idempotency keys are already a permitted platform kernel write inside the caller's transaction
(`00` §2, `03` §2.6 rule 3) and `ClaimIdempotencyKey`/`CompleteIdempotencyKey` are already declared kernel
commands. The request hash is computed in the implementation, not the kernel, with the same SQL expression 26's
own helper uses.

The claim runs inside `asWriter`. `EXECUTE` on both functions is granted to the `writer_<schema>` roles only,
never to `authenticated`, so a claim taken in the actor's base role would be `permission denied`. **No migration
is needed.**

### 2. The port is optional on `CommandEnvironment`, and an absent store fails the command closed

`CommandEnvironment.idempotency` is optional, and `executeCommand` refuses a command that carries a key when it is
absent (`<MODULE>.INTERNAL`, `reason: idempotency_store_not_wired`).

A required property was the first design and it is the weaker one. Required is only checked where TypeScript sees
the literal, so an environment widened with `as never`, built in JavaScript, or spread from a partial still slips
through — and the failure mode is the original defect, silently running without the guard. Failing closed catches
every one of them at run time and names the cause. It is also the smaller change in a repo several agents edit at
once: a required field breaks every environment builder, of which there are seven.

### 3. A refusal travels as an exception, not an error `Result`

`claim_idempotency_key` reports both refusals by `raise exception` — a key reused with a different request
(`PLATFORM.IDEMPOTENCY_KEY_REUSED`, 22023, PLT-24) and a key still in progress (`CONFLICT`, 40001). A raised
exception aborts the transaction, and catching it in TypeScript does not un-abort it. Because the claim runs
inside `asWriter`, whose `#restoringRole` puts the base role back on the SUCCESS path and throws if that fails, a
body that swallowed the refusal and returned a tidy `Result` looked successful, the restore then hit
`25P02 in_failed_sql_transaction`, and postgres.js replayed its cached error over ours — so the refusal reached
the caller as an unhandled `PostgresError` instead of a 422.

`#restoringRole`'s error path exists precisely to preserve the body's cause. So a refusal is thrown as
`IdempotencyRefused`, carrying its `AppError`, and `executeCommand` converts it back into the named error
`Result`. An error `Result` stays for refusals that leave the transaction alive, such as an actor that can hold no
scope.

### 4. The declared format is `z.string().min(8).max(255)`, and the authority is `26` §2.2

The authority on what an idempotency key may be is the owning module's definition of the column it is stored in:
`26` §2.2 `platform.idempotency_keys` defines `key text` with
`check (char_length(key) between 8 and 255)`. **Text, not uuid.** `idempotencyKeySchema()` in
`packages/kernel/src/idempotency.ts` mirrors that check exactly, so a key zod accepts is a key the table accepts
and the reverse.

It is deliberately not UUID. `00` §10's snippet shows `z.string().uuid()` but is labelled "illustrative", and
`13` §5.1's "every command accepts an `idempotency_key` (UUID…)" is module 13's blanket sentence for module 13's
own commands; neither overrides the table. UUID-only would also break the lab public API, whose
`Idempotency-Key` request header (`00` §10, `26` §2.2) is a client-chosen opaque string.

### 5. A command may opt out only with a stronger natural key, from a closed list

`idempotency: 'handler'` says the command carries its own, stronger guard and the kernel must keep out of the way.
Only a module-local **natural** key qualifies: a unique index or a derived primary key that makes the duplicate
unrepresentable rather than merely detected. "The handler reads the key somewhere" does not qualify.

The list of commands allowed to say it is closed, held in `apps/web/test/idempotency-declared.test.ts`. Adding a
row is a deliberate, reviewed act — the eleven dead inputs were not a decision anybody made, and an omission must
not be able to look like this list.

Four commands are on it today, and the list earned its keep immediately: running the work integration suite
caught `work.SubmitBrief` because a kernel claim broke its **output contract**. `submitOutput` carries a
`replayed` boolean whose job is to tell the workspace the submission already existed, and a kernel replay returns
the FIRST call's stored response (`26` §3.3), in which `replayed` is false — so the flag could never be true
again and the output would be lying. `work.SubmitBrief`, `work.ResubmitBrief` and `work.ReportProblem` each have a
real unique index on the key (`uq_submissions__idem`, `uq_problem_reports__idempotency_key`), which also has no
24-hour TTL, so it still refuses a duplicate after the platform key is purged.

`work.ImportItems` keeps `min(1).max(200)` and claims nothing in
`platform.idempotency_keys`: its guard is `uq_item_imports__idem (lab_org_id, idempotency_key)` plus a
`findImportByKey` replay, which is **scoped to the tenant** — what a lab API key needs, since two users of one lab
retrying the same import must collide and a user-scoped platform claim would not make them — survives the platform
table's 24-hour TTL, and admits the range its own column allows. Measured: `'abc'` passes
`ck_item_imports__idempotency_key` (1–200) and fails `ck_idempotency_keys__key` (≥ 8), so routing it to the
platform table would have narrowed the lab import contract (L-17) and created a `25P02`.

### 6. The duplicate handler-level claim is retired, not deleted from its call sites

26's and 25's `onceForKey` helpers claimed the same `(scope, command, key)`, so leaving them alongside the kernel
claim would claim twice in one transaction and the second claim would raise
`CONFLICT: idempotency key still processing`. Both become documented pass-throughs, keeping the wrapper their ~25
call sites expect. The kernel's version is strictly wider: it covers the whole command rather than one write
group, and the response it stores is the command's validated output, so a replay returns what the first caller was
handed (`26` §3.3). The scope bug both copies carried — a bare `ctx.actor.userId` where
`ck_idempotency_keys__scope` wants `user:<uuid>` — existed in two places because the rule was written twice; now
it is written once.

## Consequences

**Positive**
- `26` §4.9 item 3 is true of every command rather than of whichever handler remembered it, and PLT-24 holds
  system-wide.
- A new command that declares `idempotencyKey` is retry-safe by default. The failure mode for forgetting is now a
  named refusal, not a silent duplicate.
- One scope rule and one format rule, each in one place.
- The tripwire test runs over every registered command in all seventeen modules; it would have caught all eleven
  at once, and is worth more than the eleven fixes.
- Two latent `25P02`s removed (`support.OpenTicket`, `support.OpenPrivacyRequest`).

**Negative**
- Two claim round-trips per command that carries a key. Both are `security definer` calls in the open
  transaction, next to the outbox append and the audit row.
- Every environment builder that drives commands carrying keys must wire the store or those commands refuse.
  Seven were wired here; an eighth added later fails closed with a named reason rather than silently.
- A replay no longer re-runs the handler, so a command that did work after its `onceForKey` group expecting it on
  every call will not do that work on a retry. That is what a replay means, but it is a behaviour change for the
  ~25 ops and platform call sites.

**Owed**
- **49 commands still narrow the declared format to `z.uuid()`**, refusing keys `26` §2.2 accepts. Widening them
  is safe for callers (a uuid stays valid) but it is a published-contract change across modules other agents own,
  so it is recorded as a ratchet in the tripwire test rather than taken here.
- **An anonymous caller has no scope it can hold.** `ck_idempotency_keys__scope` admits only `user:<uuid>`,
  `api_key:<uuid>` and `system`, and `support.OpenPrivacyRequest` authorises anonymous callers (the public privacy
  form, S-14). An anonymous retry therefore cannot be made idempotent. The docs do not settle this, so it is not
  invented here: it needs a decision from the founder and 26's owner. No caller passes a key on that path today.
- **`13` §5.1 claims every labs command accepts an `idempotency_key`; no labs command declares one.** Either the
  doc overstates it or the module owes the inputs.

## Alternatives considered

- **A shared helper each handler calls.** Rejected: that is what `onceForKey` already was, in two copies, and it
  is exactly how eleven commands came to skip it. A rule every caller must remember is not a rule.
- **Make `packages/kernel` call 26 directly.** Not available: `kernel-has-no-io` allows zod only, and the
  module-boundary lint would fail. The port keeps the dependency pointing the right way, as `DecisionRecorder`
  already does.
- **Grant `EXECUTE` on the claim functions to `authenticated` so the kernel can claim outside `asWriter`.**
  Rejected: it widens a `security definer` surface to the browser-facing role for no benefit, and would need a
  migration. `asWriter` already exists and is where every other kernel write happens.
- **Claim in the HTTP layer (Server Actions, route handlers) instead of the command.** Rejected: `26` §3.3 puts
  the claim row **inside the command's transaction** so a rollback removes it. Claiming outside would leave a
  completed key for a command that rolled back, which is worse than no key.
- **Narrow every command to `z.uuid()` for consistency.** Rejected: it is the wrong direction. It contradicts
  `26` §2.2, breaks the lab API's opaque `Idempotency-Key` header, and already refuses real callers in
  `tooling/seed`.
- **Fix `work.ImportItems`'s `min(1)` up to the shared floor.** Rejected on measurement: `min(1)` matches
  `ck_item_imports__idempotency_key` exactly. It was an undocumented coincidence, so it is now a stated invariant
  with a comment and a guard rather than a line waiting to be tidied into a bug.
