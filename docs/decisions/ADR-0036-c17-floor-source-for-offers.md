# ADR-0036: Where an offer's C17 rate floor comes from

- **Status:** Proposed (10 Oct 2026). Needs a decision; the code works either way today.
- **Deciders:** Founder, with Claude
- **Related:** `docs/architecture/14_panels_matching.md` §2268, `17_pay_payouts.md` §5.2 (`GetRateCard`), `13_labs_engagements.md` §4.8, `35_integration_resolutions.md` R-100, C17

## Context

C17 says an offer may never pay below the posted rate card. Module 14 enforces this when
it sends offers: an override cannot go below the floor.

Module 14 used to get that floor by calling `pay.GetRateCard` with a `rateCardId`. That
call **never worked**, for a reason that is correct on pay's side: module 17 resolves a
card by *what the work is* — pay subject, field, level, location, effective date — and
deliberately refuses lookup by card id, because a caller holding an id already has the
card, and asking by id would skip the effective-from window and the field/level fallback.
R-100 makes 17 the owner of that decision.

The failure was silent in the worst way. The call's failure mapped to
`RATE_BELOW_RATE_CARD`, so **every `SendOffers` refused with "rate below rate card"** —
while pay had never been asked. A guard that always fires is indistinguishable from a
guard that works, until someone tries to send an offer.

Module 14 cannot form the query 17 wants. It holds neither a pay subject nor the
engagement's field, because `labs.GetEngagementTerms` does not publish `fieldId`
(ADR-pending; module 13 owes roughly 22 fields on that query).

## Decision

**The C17 floor for an offer comes from the engagement's own published, card-backed rate**
(`rateMinor` / `rateUnit` / `currency` / `rateCardId`) rather than from a fresh
`pay.GetRateCard` lookup at offer time.

That rate is not a guess: module 13 resolved it against the posted card and enforced C17
against it when the engagement was defined (13 §4.8). The guard in 14 is unchanged — an
override still cannot go below the floor. What changes is which copy of the floor 14 reads.

Module 17 is **not** changed. Being unable to ask by card id is the correct design.

## Consequences

**Positive**
- Offers work. The guard enforces a real floor instead of refusing everything.
- No module guesses a pay subject it does not hold, and no field is invented to satisfy a
  query signature.
- One fewer cross-module call on the offer path.

**Negative and worth stating plainly**
- This departs from 14 §2268's "no offer without a rate card". The engagement's rate *is*
  card-backed, but it is a value resolved at engagement time, not at offer time.
- **If the posted card changes between the engagement being defined and an offer being
  sent, the floor is the older one.** Whether that is wrong depends on a question this ADR
  cannot answer: does a published rate change apply to engagements already scoped against
  the previous card? C3's Rule Lock suggests the engagement's terms should hold; the
  founder should confirm.

## Alternatives considered

- **Change 17 to accept a `rateCardId`.** Rejected: R-100 gives 17 that decision, and the
  reasoning is sound — resolving by id skips the effective-from window and the field/level
  fallback, so it could return a card that does not apply to the work.
- **Have 13 publish `fieldId` so 14 can form 17's query.** This is the cleanest end state
  and 13 owes those fields regardless. It is not an alternative to this ADR so much as a
  later option: once `fieldId` exists, 14 *could* ask 17 at offer time, and the question
  above (which card applies) becomes a live choice rather than an accident.
- **Leave it failing.** Rejected, obviously, but worth recording that the failure was
  invisible: the symptom was a correct-sounding refusal message.

## Open question for the founder

Does a published rate-card change apply to an engagement already scoped against the
previous card? If yes, 14 should ask 17 at offer time once `fieldId` is available. If no,
this ADR is the permanent answer and should move to Accepted.
