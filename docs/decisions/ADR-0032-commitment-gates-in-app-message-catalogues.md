# ADR-0032: Commitment gates must be visible to the copy guard in app catalogues

- **Status:** Proposed (10 Oct 2026). Needs a decision before the app catalogues grow further.
- **Deciders:** Founder, with Claude
- **Related:** `competitor_research/Positioning and messaging playbook.md` (C1–C22), `docs/architecture/00_conventions.md` §13 (UI copy lives in catalogues), CLAUDE.md principle 5, `apps/web/content/test/content.test.ts`, ADR-0027

## Context

A commitment (C1–C22) may never be stated as live until A-27 marks it claimed. The
`<Gate>` component enforces this at render time, failing closed to the pre-live variant.
An automated guard, `apps/web/content/test/content.test.ts`, is supposed to catch copy
that asserts a commitment outside a gate.

The guard works on the **content** catalogues (`apps/web/content/pages`, `content/legal`)
because those express a gate *structurally*: `{ gate, key, live, prelive }`, which the
test's `collectStrings` can detect.

Commit `93e4bde` widened the guard from those 2 catalogues to the 20 catalogues under
`apps/web/messages/en`. But an app catalogue is a flat `Record<string, string>`, read by
roughly 20 separate `t()` wrappers. A gate can only be expressed in JSX, in the page. So
the guard sees a bare promise string and cannot tell whether the page wraps it in a
`<Gate>` or not.

That produced two opposite failures, both real and both found on 10 October 2026:

1. **False positives.** `support.json E-49.promises.neverSold` *is* inside a `<Gate>`, but
   the guard flagged it, because the structure it needs is in the JSX rather than the data.
2. **False negatives, which are worse.** 31 plain strings asserted commitments as live and
   bypassed `<Gate>` entirely. Among them: "We never delete an account while we still owe
   you money" (C5), "Accepted work is paid in full and is never clawed back" (C5),
   "decided within the published window" (C4), "It is never sold or licensed" (C15).

Separately, and not a guard failure at all, the component itself can fail open:

```jsx
<Gate commitment="C2" live={t('…rights.notice')} prelive={t('…rights.notice')} />
```

Four gates on the practitioner Standing centre passed the **same string** to both props,
so all four Good Standing promises rendered as live whether or not they had been claimed.
A component whose purpose is to fail closed had a shape that silently failed open.

The immediate copy was fixed by moving promise wording out of app catalogues. This ADR is
about whether that convention is the end state.

## Decision

**Interim, in force now:** an app message catalogue is flat and therefore cannot carry a
gate, so **commitment promise wording may not live in one**. App copy states what the
screen shows and what the record says; the promise itself stays in the gated `content/pages`
and `content/legal` catalogues. This is already what the passing `marketing.json` does.

Examples of the rewrite, each replacing a promise with what the page actually does:

| Was (promise) | Now (what the screen shows) |
|---|---|
| "We never delete an account while we still owe you money." | "Deletion waits while pay is still owed to you, and this page lists what is outstanding." |
| "…decided within the published window." | "…Each row shows the date its decision is due." |
| "We answer within the published number of business days." | "Your request gets a date we answer by." |

In each case the page already rendered the real value, so the typed promise was both
redundant and able to contradict the data beside it.

**Proposed, and the reason for this ADR:** let app catalogues carry gate objects of the
same shape the content catalogues use, so a gate is data the guard can read rather than
JSX it cannot. This closes both failure modes at once: the guard stops flagging gated copy,
and it starts catching un-gated promises wherever they are written.

**Also required, and independent of the above:** `<Gate>` must refuse identical `live` and
`prelive` values rather than rendering the live branch. Failing closed is the component's
entire purpose.

## Consequences

**Positive**
- The guard becomes trustworthy in both directions; today it is wrong in both.
- A commitment promise has exactly one home, so it cannot drift between a page and a catalogue.
- The fail-open shape of `<Gate>` becomes unrepresentable.

**Negative**
- Changing the catalogue shape touches roughly 20 `t()` loader wrappers, so it is a
  coordinated change across every surface. It was deliberately not attempted while eleven
  agents were working concurrently.
- Until it is done, the interim convention depends on authors knowing the rule; the guard
  cannot enforce "no promise wording in an app catalogue" directly.

## Alternatives considered

- **Relax the guard** so it stops flagging gated strings. Rejected: it removes the false
  positives by also removing the protection against the false negatives, which are the
  dangerous half. The same reasoning applied to a related finding the same day — the
  "95% CI" literal looked like standard notation but was a hand-typed figure over data
  whose confidence level is configurable, so relaxing the check would have hidden a real defect.
- **Register gate key-pairs in a side file the test reads.** Workable and cheaper than
  changing the catalogue shape, but it adds a second source of truth that can fall out of
  step with the JSX — the failure mode this ADR exists to remove.
- **Do nothing and rely on review.** Rejected: 31 un-gated promises reached the main branch
  under review, and four gates failed open undetected. The evidence is that review alone
  does not catch this.

## Open question for the founder

Guard coverage currently stops at `apps/web/messages/en`. Shared component defaults in
`packages/ui/src/messages.ts` are not scanned at all, and at least one hand-typed figure
was found there. Extending the guard's scope is a small change and is recommended.
