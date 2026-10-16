# ADR-0039: Symbol-level module boundaries belong in ESLint (B4), not dependency-cruiser (B3)

- **Status:** Accepted (16 Oct 2026). Implemented as `pantheons/record-no-pay` and
  `pantheons/pay-independent-of-invoicing` in `eslint-plugin-pantheons`; the two dependency-cruiser
  rules of the same names are removed.
- **Deciders:** Claude (PR #1 `verify` failure triage), recorded for everyone writing a boundary rule
  afterwards
- **Related:** `packages/tooling/eslint-plugin-pantheons/src/rules/record-no-pay.js`,
  `packages/tooling/eslint-plugin-pantheons/src/rules/pay-independent-of-invoicing.js`,
  `packages/tooling/eslint-plugin-pantheons/src/util.js`,
  `packages/tooling/eslint-plugin-pantheons/test/rules.test.ts`,
  `packages/tooling/eslint-config/src/index.js`, `tooling/arch/dependency-cruiser.cjs`,
  `tooling/arch/src/checks.ts` check 7, `docs/architecture/33_observability_testing_devops.md` §2.5,
  `docs/architecture/19_practice_record.md` REC-3, `docs/architecture/17_pay_payouts.md` §1.3, §4.16 and
  PAY-I19 (§10.1), `docs/architecture/13_labs_engagements.md` L19 (§10.1)

## Context

33 §2.5 stacks six boundary layers. B3 is dependency-cruiser, which decides whether **this file may
depend on that file**; its whole vocabulary is `path`, `pathNot` and `dependencyTypes`. B4 is
`eslint-plugin-pantheons`, which sees the syntax of each file and therefore sees the *names* in an
`import` statement.

Two rules in `tooling/arch/dependency-cruiser.cjs` stated restrictions on **symbols** and were
written as **paths**. Neither could work, because `packages/contracts/src/<schema>/` is five
generated files — `commands.ts`, `descriptors.ts`, `events.ts`, `index.ts`, `queries.ts` — and
`index.ts` re-exports all of them from one barrel. Every cross-module import therefore resolves to
exactly one path, `packages/contracts/src/<schema>/index.ts`, and no path is ever named after an
export. The two rules failed in opposite directions.

**`record-no-pay` failed closed on the two edges REC-3 mandates.** It read:

```js
from: { path: '^modules/record/' },
to: { path: '^packages/contracts/src/pay/', pathNot: 'GetPublicPaySheet' },
```

No path contains the string `GetPublicPaySheet`, so `pathNot` never matched and the exception never
fired. REC-3 (19 §10.1) grants exactly two: `GetPublicPaySheet`, the published level ladder's pay steps
(the P4 exception; 19 states 17's text and never computes an amount, 19 §4.12), and the
`pay.rate_method.published` event of that same exception, whose handler only checks ladder coverage
and revalidates E-38 and M-08. Both are named in 19's upstream table, both are the subject of
`_integration_notes.md` Check 7, and the module-graph check already allows the subscription by name.
The rule flagged both:

```
error record-no-pay: modules/record/src/subscribers.ts → packages/contracts/src/pay/index.ts
error record-no-pay: modules/record/src/infra/upstream.ts → packages/contracts/src/pay/index.ts
```

Those were the only two false positives blocking PR #1's `verify` job. A rule that fails on the
sanctioned edge has no honest fix at B3: deleting the `pathNot` makes it ban the ladder, and widening
it to `pathNot: 'index'` makes it ban nothing.

**`pay-independent-of-invoicing` could not fail at all.** It read:

```js
from: { path: '^modules/pay/' },
to: { path: '^packages/contracts/src/labs/(invoices|billing)' },
```

There is no `packages/contracts/src/labs/invoices` and no `.../billing`, and there never has been —
13's invoicing surface is three query descriptors and four events inside the same five generated
files as everything else 13 owns. The rule's `to` matched nothing in the repository, so it reported
zero violations on every run since it was written and would have reported zero had module 17 imported
`GetInvoice` on its first day.

This one matters more than a dead rule normally would, because it is the implementation of a
**published commitment control**: test ID `pay.c5.pay_independent_of_invoice`, the single test for
that half of C5 ("Paid in Full, On Time"), owned by 17 (17 §1.3, PAY-I19) and cited by 13's L19 per
`35` R-120. 17 §4.16 item 3 states the control as "Pay never consumes `labs.invoice.paid`,
`labs.invoice.overdue` or any receivable state", and PAY-I19 names the mechanism as "module-boundary
lint". CLAUDE.md principle 5 forbids stating a commitment as live until it is; the commitments
playbook says the same of C1–C22. A control that cannot fail is a false green — it reports the
commitment as enforced while enforcing nothing — and that is worse than an absent control, because it
is trusted. `pay.c5.pay_independent_of_invoice` was unenforceable from the day it was written.

A further gap sat underneath both defects: a *path* rule cannot see a cross-module query **call** at
all. L19's wording is "17 subscribes to no `labs.invoice.*` event **and calls no billing query**", and
the registry resolves a query by name, so `registry.query('labs.GetInvoice', …)` needs no import and
leaves no dependency edge for B3 to inspect.

## Decision

**A restriction that names a symbol is written at B4. A restriction that names a file or a package is
written at B3.** The test is mechanical: if the rule's text contains "except X" or "only X" where X is
an export, dependency-cruiser cannot express it and must not be asked to approximate it.

Both rules move to `eslint-plugin-pantheons` **under the same names**, because 33 §2.5 and the test-ID
registry map rule names to commitment tests and renaming would break that mapping. Each scopes itself
by path fragment (`/modules/record/`, `/modules/pay/`) and is a no-op in every other package, so both
are registered once for every package in `@pantheons/eslint-config` rather than opted into per module.

`pantheons/record-no-pay` allows exactly `GetPublicPaySheet` and `PayRateMethodPublished` from
`@pantheons/contracts/pay` and errors on every other name. `PayRateMethodPublished` is the real export
for `pay.rate_method.published`, read from `packages/contracts/src/pay/events.ts` rather than guessed.

`pantheons/pay-independent-of-invoicing` errors on 13's seven real invoicing and billing exports —
`ListInvoices`, `GetInvoice`, `GetBillingSummary`, `LabsInvoiceIssued`, `LabsInvoiceOverdue`,
`LabsInvoicePaid`, `LabsBillingAccountChanged` — read from `packages/contracts/src/labs/`. It also
errors on the three billing query *names* as string literals (`labs.ListInvoices`, `labs.GetInvoice`,
`labs.GetBillingSummary`), which is the only way to cover L19's "calls no billing query", and on the
`labs.invoice.*` and `labs.billing_account.*` event types as literals. 13's invoice and billing
*commands* (`labs.IssueInvoice`, `labs.VoidInvoice`, `labs.SetBillingAccount`, …) are entries in the
`commandNames` array rather than separate exports, so there is no symbol to ban and nothing to add;
`invoiceRow` is module-private.

**A namespace import is a violation, not an absence of one.** `import * as labs from …` and
`export * from …` name no symbol, so a symbol rule that merely iterated named specifiers would wave
them through and hand back the false green this ADR exists to remove. Both rules report them.

**The subscription half stays at B5, where it already worked.** `tooling/arch/src/checks.ts` check 7
reads each module's manifest and already rejects any event module 17 consumes whose type starts
`labs.invoice.` (line 203), and allows for 19 exactly the one pay event REC-3 names, via
`REC3_LADDER_EXCEPTIONS` (lines 89 and 206). Nothing was added there: L19's subscription clause was
the one half of this control that was honestly enforced all along, and duplicating it in B4 would
only create a second place to keep in step.

## Consequences

- `pnpm arch:deps` drops from 9 violations to 7. The two `record-no-pay` false positives are gone and
  PR #1's `verify` job is no longer blocked by them. The 7 remaining are `no-deep-module-import`
  (`apps/web` → `modules/work/src/client.ts`), untouched here and owned elsewhere.
- `pay-independent-of-invoicing` now has teeth for the first time, verified both ways rather than
  asserted: an injected `import { GetInvoice } from '@pantheons/contracts/labs'` plus a
  `'labs.GetBillingSummary'` literal and a `'labs.invoice.paid'` literal in `modules/pay/src` produce
  three errors; removing them returns `modules/pay` to a clean lint. `record-no-pay` behaves the same
  way for a non-ladder pay symbol while passing 19's two real imports.
- B3 keeps only path rules, and its header now says so, so the next boundary rule lands in the layer
  that can enforce it.
- What B4 still cannot see, and what therefore has no gate: a module specifier or a query name built
  at run time (`` `labs.${kind}` ``), and a billing symbol reached through a value passed in from
  another file. There are none today. A query name assembled at run time would be the way past
  `pay-independent-of-invoicing`, and the honest place to catch it is the registry's own call site
  typing, not another string scan.
- Three test IDs map to the moved rules and keep their meaning: `pay.c5.pay_independent_of_invoice`
  (C5, PAY-I19, L19) and the import half of `record.no_pay_on_record` (REC-3), whose other halves are
  the facts-schema key rejection in `modules/record/src/domain/facts.ts` and module-graph check 7.
