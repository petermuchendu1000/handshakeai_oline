# ADR-0045: One domain, two front doors, and a footer that belongs to one audience

- **Status:** Accepted (19 Oct 2026). Implemented in `apps/web/middleware.ts`,
  `apps/web/src/server/surface.ts` (`AUDIENCE_COOKIE`, `audienceOfPath`, `audienceOfQuery`),
  `apps/web/app/(marketing)/_components/site.tsx` and `packages/ui/src/shells/Shells.tsx`.
- **Deciders:** the founder (instruction: _"let's separate ai labs from practitioners. Everyone to
  visit their different pages"_, then choosing a separate landing and separate navigation and
  footer over a separate address).
- **Related:** `01 §1.2` (shells and hosts), `M §0.1` (the audience fork and the site footer),
  ADR-0001 decision 4 (edge middleware only).

## Context

The public site serves two audiences who want nothing from each other's pages. A practitioner
reading the pay sheet was offered client terms, a data processing agreement and a subprocessor
list in the footer; a lab reading the trust centre was offered the work log policy and the
eligibility checker. The navigation already forked. The footer did not, so every page ended by
addressing somebody else.

The obvious fix is a subdomain, and it is wrong twice over.

**It collides with the host map.** `labs.pantheonsai.com` is the signed-in client portal
(`01 §1.2`, routed in `surface.ts`). Lab marketing cannot live there without putting a
logged-out brochure and a customer's working portal on one host.

**Nobody in this market does it.** Checked against the live sites: Mercor serves both audiences
from `mercor.com` and puts only the signed-in work app on `work.mercor.com`; Surge serves both
from one domain. The two that do separate, Scale with Outlier and Labelbox with Alignerr, separate
by *brand*, not by subdomain, and they do it so that clients never see the worker side. Our Open
Ledger is read by both audiences deliberately: publishing what practitioners actually earned is
the proof we offer a lab. Splitting the domains splits the one artefact that does double duty, and
starts a second domain at zero authority while the first carries 205 pages.

## Decision

**1. One domain. Two front doors.** `/practitioners` and `/labs` are the doors, and they are where the
header fork points. `/` is the apex that routes: it greets a first-time visitor with the fork and the
practitioner-facing home, because that is who most of the site is for. The host map is unchanged.

**2. The apex remembers which door you chose.** Landing on either front door, or passing
`?for=`, records the choice in a cookie. A return visit to `/` with `labs` recorded is redirected
to `/labs`. `?for=practitioners` overrides it and is how somebody crosses back.

It is decided in the edge middleware, not in the browser. The right page is the first one served,
with no flash of the wrong one, it works with JavaScript off, and a crawler carries no cookie so
it always gets the apex itself. The cookie holds a word and never an identifier; it is the
"remember a choice you make" case `/legal/cookies` already names, which is why no banner attaches
to it.

An inline script was tried first and refused by our own Content Security Policy, which admits only
nonced scripts (`30 §3.5`). That refusal was right, and the edge is the better place anyway.

**3. A page that belongs to neither side follows the reader.** The Ledger, the legal documents everyone
signs, the status page, the credits and the 404 ask for `shared` and take the audience the cookie records.
A document only one side signs keeps its own: the practitioner agreement is always the practitioner's, the
client terms and the DPA are always the lab's.

The page's own look does not follow the reader. Mood is a property of the page (`M §0.3`): the Ledger is a
report and stays on paper for everybody, and the lab pages stay dark. Only the chrome around it moves, which
is the part that is about who is reading. The legal hub in the rail also stays complete, grouped as
"For everyone / For practitioners / For labs", because a reader looking for a document should find it even
when it is the other side's.

**4. The footer belongs to one audience.** Each side gets its own column and its own legal row:
practitioners get the practitioner agreement, labs get the client terms, the DPA and the
subprocessor list. The Ledger and the company stay on both, because they are the two things both
audiences are meant to read. One quiet line at the bottom points at the other front door, and it
is the only place on a page where the other audience is addressed at all.

This supersedes `M §0.1`'s "full footer on every page".

## Consequences

A page now reads as though it were written for the person on it, which is the point. The cost is
that a practitioner link added to the footer no longer appears on lab pages by default, so
`columnsFor` and `legalRowFor` are the one place that decides, and a new page has to declare its
audience to `MarketingSite`. Every page already does.

The static preview has no middleware, so the apex redirect does not run there. The preview shows
the fork to everybody, which is what a first-time visitor sees anyway.

If the practitioner side is ever given its own brand, the way Outlier is Scale's, this decision is
the thing to revisit: it would be a positioning decision rather than a routing one, and it would
take the Ledger with it.
