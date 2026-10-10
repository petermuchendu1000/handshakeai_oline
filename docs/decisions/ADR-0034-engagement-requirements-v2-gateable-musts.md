# ADR-0034: `EngagementRequirements` v2, and what happens to the v1 rows

- **Status:** Proposed (10 Oct 2026). **Needs a decision before the migration is written.** Nothing is broken while it waits: module 14 refuses rather than guesses, so the system fails closed.
- **Deciders:** Founder, with Claude
- **Related:** `docs/architecture/13_labs_engagements.md` §2.2 (`labs.engagements.requirements`), §5.2 (`GetEngagementTerms`); `14_panels_matching.md` §4.5.1 (match inputs), §4.5.3 gates G2 and G4; `11_practitioner_profile.md` (credential taxonomy); `12_vetting_qualification.md` (qualifications and bands); `35_integration_resolutions.md` R-070; C20, AP12

## Context

A lab states who may work on an engagement. Module 13 stores that as
`labs.engagements.requirements`, an `EngagementRequirements` v1 document:

```ts
{ fieldIds, credentials: [{ fieldId, requirement: string }], minYearsInPractice, currentPracticeRequired, languages: string[] }
```

Module 14 matches people against it. Its gate G2 ("must requirements") checks typed
criteria: a credential by **credential-type id and jurisdiction pattern**, a language by
**language and proficiency**, a level, a qualification band. Three of v1's five members map
onto that cleanly — years in practice, current practice, and the field. Two do not:

- **`credentials` carries the lab's own words.** `{ fieldId, requirement: "board certification in cardiology, verified against a primary source" }` is a sentence, not a reference into 11's credential taxonomy. There is no id to check a held credential against, and no jurisdiction pattern to match.
- **`languages` carries bare codes.** `["en"]` says nothing about the level required, and G2 checks a language *at a proficiency*.

Module 14 now refuses an engagement whose requirements are v1, with a distinct
`requirements_not_gateable` naming this ADR's subject. **This is the part a reader skips, so
it is stated plainly: an engagement with v1 requirements cannot gate on credentials or
languages at all today. It does not gate on them loosely or approximately — it does not
gate on them.**

### Why the refusal is right, and why that asymmetry matters

The tempting alternative was for 14 to map the three members it understands and drop the two
it does not. It would have made offers flow today. It is the wrong trade, because of which
way the failure points:

- **Dropping a must widens the pool.** A lab states "board-certified cardiologists only"; we
  drop the clause we cannot read; matching proposes people who are not board-certified, and
  the audit trail shows a match run that passed every gate it evaluated. Nobody is told that
  a stated bar stopped being checked.
- **Refusing narrows it to nothing.** No offer is sent, a named error says why, and a human
  sees it.

A widened pool is the worse failure in every direction that matters here. It puts
practitioners into work they are not qualified for (and then into a quality or authenticity
process for failing at it), it breaks the promise the lab bought, and it is invisible: no
error, no alert, just offers to the wrong people. A refusal is loud, immediate and
recoverable. That asymmetry is the whole reason this ADR exists rather than a mapping
function.

## Decision

**`EngagementRequirements` moves to v2**, with the two untyped members replaced by
references that 14 can gate on:

| v1 | v2 |
|---|---|
| `credentials: [{ fieldId, requirement: string }]` | `credentials: [{ credentialTypeId, jurisdictionPattern, fieldId }]` — ids from 11's taxonomy; `jurisdictionPattern` as G2 matches it (`US-*`, `GB`, `*`) |
| `languages: string[]` | `languages: [{ language, minProficiency }]` |
| — | `minLevel` (19's ladder), for G2's level criterion |
| — | `acceptedQualifications: [{ qualificationId, minBand }]`, for gate G4 |
| `fieldIds`, `minYearsInPractice`, `currentPracticeRequired` | unchanged |

`requirements_schema_version` becomes 2. `DefineEngagement` takes the new shape, and its
input validation is what stops free text entering the field again. `GetEngagementTerms`
publishes it typed (it already publishes v1 typed, as of this week).

**Still open, and the reason this ADR is written before the migration: what happens to
rows already written as v1.** The two options are below. They are not equivalent, and the
difference is work the founder has to agree to spend or decline.

## The open question: the backfill cannot be done by machine

A v1 `requirement` is a sentence written by a delivery lead. "Board certification in
cardiology, verified against a primary source" has to become a `credentialTypeId` from 11's
taxonomy plus a jurisdiction pattern. No script can do that: the mapping needs someone who
knows both the taxonomy and what the lab meant, and a wrong guess is the widened pool
described above, now baked into a stored row and invisible from then on. The same is true of
a language with no proficiency — "en" could mean conversational or native, and the engagement
does not say.

So this is a choice between two honest positions:

### Option A — human pass per live engagement, then v1 stops existing

Someone (the delivery lead who owns the engagement, with QA review) rewrites each live
engagement's requirements in v2 terms. The migration runs after that pass, and
`requirements_schema_version = 1` becomes invalid.

- **Cost:** one review per live engagement, before the migration can complete. At today's
  scale (a handful of engagements) this is hours, not weeks — and it only gets more expensive
  the longer it waits, which is an argument for deciding now rather than at the first lab
  that notices.
- **Consequence:** every engagement gates fully. No two-tier behaviour, nothing to explain to
  a lab about which of their stated requirements are enforced.
- **Risk:** the pass is a judgement about people's eligibility made retrospectively, by
  someone reading a sentence they may not have written. It needs the original author, or a
  recorded "could not determine, asked the lab" outcome — not a best guess.

### Option B — v1 rows stay, explicitly advisory and ungateable

The migration adds v2 beside v1. A v1 row keeps working for everything except gating: its
`credentials` and `languages` are shown to practitioners and to staff as the lab's stated
expectations, and marked as not enforced by matching. 14 keeps refusing to run a match on a
v1 engagement, or runs with the three gateable members and **says in the run record which
stated requirements were not gated** — a decision this ADR would also need the founder to
make.

- **Cost:** none up front. The cost is permanent: two shapes in the schema, a "not enforced"
  state on a surface a lab reads, and a rule every future reader of this field has to learn.
- **Consequence:** honest, but it institutionalises a gap. A lab's stated requirement that we
  display and do not check is a trust problem even when labelled, and the label has to appear
  everywhere the requirement does (L-07, A-08, E-16, the offer).
- **Risk:** the labelled-but-unenforced state is exactly the kind of nuance that gets dropped
  by the next surface built against this data. Option A has no such state to drop.

**My recommendation, for what it is worth: Option A, now, while the number of live
engagements is small enough that the pass is cheap.** Option B's cost is small today and
unbounded later, and it leaves a shape in the schema whose only purpose is to carry rows
nobody wants to look at. But this is a founder decision, not an engineering one: it spends
delivery-lead time and it touches what we tell labs about requirements we enforce.

## Consequences once the decision is made

**Positive**
- Gates G2 and G4 work from stated requirements, as 14 §4.5.1 says they should.
- `requirements_not_gateable` disappears for migrated engagements, and the engagement-terms
  gap closes for the two members 13 genuinely owes.
- Free text cannot re-enter the field: `DefineEngagement`'s input validation is the gate.

**Negative and worth stating plainly**
- A delivery lead can no longer state a requirement in their own words, so anything
  not in 11's taxonomy cannot be stated at all until the taxonomy gains it. That is a feature
  for gating and a friction for selling, and it will produce requests to add credential types.
- A migration of a `jsonb` column with a non-mechanical backfill is the most error-prone kind.
  It needs the pass completed and recorded *before* the migration, not during it.

## Alternatives considered

- **Map the three gateable members and drop the other two** (14's original option). Rejected
  for the asymmetry above: a dropped must silently widens the pool.
- **Keep the free text and have 14 match it with search or a model.** Rejected: an eligibility
  gate decided by text similarity is unreviewable and unappealable, and C20/AP12 require a
  stated reason a practitioner can see and contest.
- **Have 11 resolve free text to credential-type ids on demand.** Rejected as the same guess
  with a longer call stack — and it would put the guess inside a module that cannot see what
  the lab meant either.

## Open questions for the founder

1. **Option A or Option B** — the human pass, or v1 rows staying advisory?
2. If **B**: may 14 run a match on a v1 engagement using only the three gateable members, as
   long as the run record and A-08 name the requirements that were not gated? Or must it
   refuse outright, as it does now?
3. Either way: who does the pass, and what is recorded when the original intent cannot be
   recovered — "asked the lab" or "could not determine, requirement dropped with the lab's
   agreement"? A dropped requirement needs the lab's agreement, not ours.
