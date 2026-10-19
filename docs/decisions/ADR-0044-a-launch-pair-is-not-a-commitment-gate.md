# ADR-0044: A sentence that changes at launch carries both variants, and it is not a commitment gate

- **Status:** Accepted (18 Oct 2026). Implemented in `apps/web/content/schema.ts`
  (`LaunchedSchema`, `isLaunched`), `apps/web/app/(marketing)/_components/text.tsx`
  (`T`, `plainText`, `resolveStrings`) and `modules/content/src/domain/legal-render.ts`.
- **Deciders:** the founder (instruction: _"remove and anywhere a similar info has been used.
  remember what we said"_, about the draft notice on the legal documents, and then _"address all
  other pages remaining"_), recorded for everyone who writes a page before it opens.
- **Related:** ADR-0032 (a gate renders one variant on the server), `23` CNT-GATE,
  `apps/web/app/(marketing)/_lib/commitments.ts` (`previewBuild`).

## Context

The site is written before it opens, and it says so in about fifty places: applications are not
open, the agreement is a draft, those subprocessors are the ones we plan to use, no project has run
yet. That honesty is right, and it is also the reason the site cannot be walked through: a preview of
a finished product that announces on every other page that nothing has happened yet is not a preview
of anything.

Three mechanisms already existed, and none of them fits.

- **The commitment gate** (`{ gate, key, live, prelive }`) asks module 25 whether a commitment is
  claimable. None of these sentences is a commitment. Nothing in A-27 says whether the doors are
  open, so gating "Applications are not open yet" behind C7 would make the register mean two things
  at once, and the register is the thing a reader is supposed to be able to check.
- **`previewBuild()` in a component**, which is how the legal document chrome hides its draft notice.
  That works for chrome, which is code. It does not reach a sentence in a catalogue, and the rule
  of this codebase is that every UI string lives in a catalogue, never in JSX (`00` §13).
- **Rewriting the sentence** so it reads as running. Cheapest, and wrong: the real build would then
  claim applications are open. A page that lies in production to look good in a preview is the exact
  trade this project exists to refuse.

## Decision

**1. A sentence whose truth depends on launch carries both of its variants in the catalogue.**

```json
{ "launch": "M-06.hero.process", "live": "This is the process, step by step.", "prelaunch": "Applications are not open yet." }
```

`prelaunch` is what the site says today. `live` is what the same sentence says once we are running,
and it reaches a page only in a preview build. `previewBuild()` is refused outright when
`ENVIRONMENT=production`, so the live wording cannot reach a production page by configuration.

**2. It is not an escape hatch from the gates.** A launch pair is not marked gated when the
catalogue is swept, so a commitment phrase inside either variant fails the same check it would fail
in a plain string. A pair changes whether we have opened. It never changes what we promise.

**3. Both variants must say different things**, the same refinement CNT-GATE puts on a gate. A pair
whose variants read alike renders the live wording whatever the build, which is the fail-open
defect ADR-0032 was written for.

**4. The canonical legal text hashes the pre-launch variant.** `modules/content` hashes a gate's
pre-live variant so a claimed commitment cannot move a hash that a signature is pinned to
(`legal-render.ts` rule 1). A launch pair follows the same rule for the same reason: a preview build
must not move the hash of a document someone signed.

**5. It is available wherever a page string is.** `TextSchema` carries it, so blocks, cards,
section titles, table captions, status chips and the `strings` record all take one. `resolveStrings`
resolves a page's `strings` for the build, so a bespoke layout keeps reading plain strings.

## Consequences

The site has two readings, from one source. The build we deploy for review reads as a running
company; the build that would go to production still says we have not opened. Nobody has to
remember to switch a sentence back on launch day, because the finished wording is already written
next to the one it replaces, and turning it on is removing a flag.

The cost is that two sentences have to be kept in step wherever a fact changes, and that a reviewer
reading a catalogue sees both. That is the same cost the commitment gates already carry, and the
same reason: it is cheaper to write the true sentence twice than to discover later which pages were
lying.
