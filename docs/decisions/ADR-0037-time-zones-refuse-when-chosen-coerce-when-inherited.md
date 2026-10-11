# ADR-0037: Time zones — refuse a chosen zone, coerce an inherited one

- **Status:** Accepted (11 Oct 2026). Implemented across modules 11, 13, 14, 24 and 26, and in `packages/contracts`.
- **Deciders:** Claude (module 10 build), recorded for everyone writing a schema afterwards
- **Related:** `packages/kernel/src/time.ts`, `packages/kernel/test/time-zone.test.ts`, `docs/architecture/00_conventions.md` §7.2, `33_engineering_standards.md` §2.4

## Context

A time zone validated as `z.string().min(1)` — or by shape, with a regex — is a value the
type system accepts and `Intl` rejects. `Intl.DateTimeFormat` **throws `RangeError`**
rather than returning anything, so the failure does not surface as a wrong date: it takes
out the whole server-rendered page, for the one person who holds that zone, with no way to
reproduce it from another account. One stale zone did exactly that.

Measured, not assumed: `Europe/Kyiv_Oblast` (a plausible rename that never existed),
`Mars/Olympus_Mons` and `Atlantis` all pass `^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$` — the regex
module 13 carried and the shape `ck_projects__time_zone`, `ck_engagements__time_zone`,
`ck_account_team_members__time_zone` and `ck_quiet_hours__time_zone` still check — and all
three throw on first contact with `Intl`. A shape check on a time zone only looks like
validation.

## Decision

Two rules, both in `packages/kernel/src/time.ts`, chosen per site by asking **who put the
value there**:

1. **`timeZoneSchema` refuses** a zone `Intl` cannot resolve, where a human *chose* it and
   is still in a position to fix it: a project or engagement calendar, a practitioner's
   availability, an account team's working hours, quiet hours.
2. **`timeZoneOrUtcSchema` / `timeZoneOrUtc` coerce to `UTC`**, where the value was
   *inherited*: a browser's guess at sign-in, an actor context built from a stored row, an
   answer read back out of another module's storage.

The split is not symmetry for its own sake. IANA renames and removes zones, so a zone that
was valid when it was stored can stop being valid later. Refusing an inherited value turns
a misread date into a **lockout**: a practitioner whose stored zone was deprecated could
not build an actor context at all, and would lose every page rather than one date. That is
strictly worse than the bug being fixed. The two rules are therefore never to be collapsed
into one, and `packages/kernel/test/time-zone.test.ts` pins both.

**A time zone in a query output coerces.** `executeQuery`
(`packages/kernel/src/query.ts`) validates an answer with `descriptor.output.safeParse` and
returns `output.data`, so a transform in an output reaches the caller — no reader can be
handed a value that throws. A refusal there becomes `outputInvalid` and fails the whole
query for a reader that did not write the row and cannot correct it, over a string that
only decides how a date reads. The owning module refuses at the write; the answer
describing what is stored coerces.

**One exception, and the test that explains it:** `offerTermsSchema.dates.timeZone` (module
14) refuses, although the value arrives from module 13. The offer's terms are a hashed,
append-only contract snapshot (`terms_sha256` over `standing.jcs(terms)`) and the same
schema reads a stored snapshot back. A coercing rule there hands the reader a `dates` block
that no longer matches its own hash, and `changedFields` reports a term change to the
practitioner that nobody made. The compose path cannot fail on it, because the zone has
already been resolved or replaced with UTC at the module boundary in
`staffing/src/infra/external.ts`.

## Consequences

- Both schemas are stricter than every check constraint in the database: all 418 zones
  `Intl` resolves satisfy the regex constraints and are at most 30 characters, so this
  needed no migration and no stored value was lost.
- Where a zone is also used by Postgres (`now() at time zone time_zone`), the `Intl` check
  does not replace `isKnownTimeZone` (`pg_timezone_names`). Neither set is a superset of
  the other, so both checks stay.
- A new schema field holding a time zone uses one of the two kernel rules. A bare
  `z.string()` for a zone is a defect, not a style choice.

## Addendum — the three open calls, settled (11 Oct 2026, coordinator)

The build agent left three judgements open rather than burying them. All three of its
choices stand, with the reasoning recorded here so they are not re-litigated.

1. **`offerTermsSchema.dates.timeZone` keeps the refusal.** The residual risk is real: an
   offer snapshot already stored with a zone IANA later drops makes `accept-offer` answer
   `STAFFING.VALIDATION`, so a practitioner could not accept an offer they were sent. That
   is still the better failure. The alternative silently rewrites a hashed, append-only
   contract record and then tells the practitioner on E-17 that a term changed when nobody
   changed it — a false statement to the person the record is about, which is worse than a
   loud refusal with a one-expiry window. **Follow-up owed:** the refusal is currently an
   opaque `STAFFING.VALIDATION`. It should name the cause, because the recovery (re-issue
   the offer) is obvious to someone who knows and invisible to someone who does not.
2. **`engagementTermsSchema` (module 14 reading 13) coerces.** Both readings are honest —
   the value *was* chosen, by a delivery lead in another module — but refusing costs every
   offer and every match run on that engagement, and module 13 now refuses the bad value at
   the write, which is where someone can still fix it. A boundary assertion that fails
   closed over a display string is not worth that blast radius.
3. **`matchingFactsSchema` keeps `null` meaning "not stated".** Folding it into UTC would
   write a claim nobody made into `candidate_features.time_zone`.

**One correction to the handover note.** `comms.SetQuietHours` was reported as a live
instance of this defect because its input is `z.string().nullable()`. It is not: the handler
checks the value with the same `isValidTimeZone` and answers the named
`COMMS.TIME_ZONE_INVALID`, which is a *better* refusal than the schema's, because it is a
declared error code a caller can render rather than a generic validation failure. Swapping
in `timeZoneSchema` there would make the command's declared error dead. It stays as it is.

**Done in this pass:** the twelve remaining bare `z.string()` time zones in query outputs —
`comms` 4, `iam` 2, `labs` 3, `pay` 1, `profile` 1, `support` 1 — now use the coercing rule
through a local `timeZone` const, matching `platform` and `staffing`. `contracts`
typechecks and its 28 tests pass.
