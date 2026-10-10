# ADR-0035: Commitment gates must be visible to the copy guard in app catalogues

- **Status:** Partly implemented (10 Oct 2026). The `<Gate>` refusal and the guard's scope are built;
  the catalogue shape is still proposed and needs a decision before the app catalogues grow further.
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

### Built on 10 October 2026

1. **`<Gate>` refuses two variants that say the same thing** (`packages/ui/src/product/Gate.tsx`).
   `gateVariantsIndistinct` compares what each variant *says*: it walks `children`, so
   `<p>{t('…')}</p>` is compared by its words rather than by element identity, and it folds case
   and whitespace, so a difference that is not a difference in reading does not buy a pass. A
   variant whose words cannot be read (a component that renders its own text) yields `''`, which
   counts as "cannot tell", never as "the same", so a `<LedgerFigure>` in both variants is not
   refused. On a match the component throws outside a production build and falls to the pre-live
   branch inside one, marked `data-gate-refused="indistinct-variants"` (AP11: never throw in front
   of a visitor). The refusal does not consult the claim state — the defect is in the call site, and
   waiting for `claimed` would surface it only once the promise had already shipped.
   `packages/ui/test/product.test.tsx` asserts it by name on the four Standing-centre gates (C2
   notice, C4 reasons, C4 review, C5 paid in full), and `apps/web/content/test/content.test.ts`
   asserts the catalogue side: that each of those four really does have its own pre-live wording,
   plus a sweep over every other `…Prelive` / `…Pre` key pair.
2. **The copy guard now reads the shared component defaults.**
   `apps/web/content/test/content.test.ts` scans `@pantheons/ui`'s `defaultMessages` alongside the
   20 app catalogues. It had to be the test rather than `pnpm copy:lint`, because the CLI reads
   JSON, Markdown and text, and this catalogue is a TypeScript module. Every string there is read
   as un-gated, which is the rule: a component default cannot express a gate, so a commitment
   promise does not belong in one. This answers the open question below, and it immediately found
   the defect that prompted it: `component.ledgerFigure.ci` hard-coded "95% CI" over an interval
   whose confidence level is `quality.confidence_bps` — a parameter
   `quality/publish-agreement-method-version.ts` accepts anywhere in (0.5, 1). The figure payload
   (`ledgerFigureSchema.ci`) carries `{low, high}` and no level, so the key now reads
   `CI {low}–{high}`: no level is better than a level we cannot know (principle 5, X11). When the
   payload carries the level, a second key can interpolate it.

### The single-entry shape: recommended, not built

Assessed on 10 October 2026 and left for the founder, because it is a coordinated change across
surfaces that twelve concurrent agents hold open. The shape itself is sound and cheaper than the
"Negative" below first suggested:

- An app catalogue entry becomes `{ gate, key, live, prelive }` — the shape
  `content/schema.ts`'s `GatedSchema` already defines and `collectStrings` already understands,
  so the guard would read a gate as data. `pnpm copy:lint` already walks nested JSON, so it needs
  no change either.
- `t()` does **not** change. Each of the 22 `t()` wrappers gains a sibling accessor,
  `tGate(key) → { live, prelive }`, and narrows `MessageKey` to the keys whose value is a string.
  The ~4,650 existing `t(` call sites are untouched; only the 22 `<Gate>` call sites change, to
  `<Gate commitment="C2" {...tGate('…rights.notice')} />`.
- With that, a caller supplies one key and cannot pass the same text twice, because it passes
  neither. The equality refusal above stays as the backstop for `live`/`prelive` passed directly.

What makes it a coordinated change rather than a small one: 22 wrapper files spread across every
route group, gated pairs in at least 7 catalogues, and inconsistent naming beside a pre-live key
(`…Live`/`…Prelive`, `…gate`/`…gatePre`, `…body`/`…prelive`), which the move would have to
normalise. It is a single mechanical pass that wants an empty tree, not a change to make while
the tree is busy.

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

~~Guard coverage currently stops at `apps/web/messages/en`. Shared component defaults in
`packages/ui/src/messages.ts` are not scanned at all, and at least one hand-typed figure
was found there. Extending the guard's scope is a small change and is recommended.~~
**Done on 10 Oct 2026** (see "Built" above). What remains open is only the catalogue shape.
