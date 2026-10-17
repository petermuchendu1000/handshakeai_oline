# Pantheons AI (pantheonsai.com)

Expert AI-training-data platform: vetted human experts ("practitioners") do evaluation,
preference, rubric and reference work for AI labs. Competes with Mercor, Handshake AI,
Outlier (Scale AI) and Alignerr (Labelbox).

Team: one founder + Claude as engineering/research/design partner. No budget: use free
tiers first, and record every paid-upgrade trigger in `docs/architecture/02_stack_and_services.md`.

## Where things are

- `docs/working_agreement.md`: how we work (maximum concurrency, zero guesswork, screenshots for every UI change), decided business facts, and which services are connected. Read it first.
- `docs/architecture/`: the system architecture (source of truth for how the system is built). Start at its `README.md`.
- `docs/decisions/`: architecture decision records (ADR-NNNN). Add one for every significant choice.
- `design_research/blueprint/`: product blueprint: 189 page specs with IDs (M marketing, E practitioner app, W workspace, L lab portal, A ops, S system) and `09_decision_register.md` (open business decisions).
- `competitor_research/Positioning and messaging playbook.md`: positioning, lexicon, the 22 commitments (C1–C22). UI copy must follow its lexicon and never state a commitment as live until it is.
- `reports/`, `research_notes/`, `competitor_research/analysis/`: background research. Reference only.

## Non-negotiable product principles

1. Trust is the product: Good Standing (notice, reasons, human review, full pay before removal), the Open Ledger (published real earnings/utilisation/appeal outcomes), the Practice Record (portable work history).
2. Pay, standing and staff decisions are append-only and auditable. Never update or delete those records in place.
3. No worker spyware: no screenshots, webcam, keystroke logging. Work time counts only focused time on an open brief.
4. Labs see practitioners pseudonymously by default.
5. Never invent statistics, testimonials, logos or quotes in UI copy.

## House rules (never broken)

1. **No em dashes. Anywhere.** Not in UI copy, not in documents, not in code comments, not in commit
   messages, not in replies. Use a comma, a colon, a semicolon, brackets or a full stop. The rule is
   enforced, not remembered, by two gates: `em_dash` is in `packages/lexicon/src/banned.ts`, so
   `pnpm run copy:lint` fails on one in a message catalogue or a page's content, and
   `pnpm run house:lint` reads the bytes of every tracked file under `apps/`, `packages/`,
   `modules/`, `tooling/`, `supabase/tests/`, `.github/`, `docs/`, the blueprint and the repo root,
   so a comment, a CSS file, a JSX text node, a spec table or a test fixture cannot hide one. It has
   no waiver list: where a program must match the character (the lexicon's own pattern, the W-8BEN
   PDF's WinAnsi mapper) it writes `\u2014`, which is not the character. Four paths are out of its
   reach on purpose, and only these: `competitor_research/`, `research_notes/`, `reports/` and
   `design_research/teardowns/` plus `app_screens/`, which quote third-party copy to the character,
   so editing them would falsify a source; and `supabase/migrations/`, which `33` §6.2 forbids
   editing once merged. En dashes stay legal, for number ranges and as the glyph in an empty cell.
2. **Mobile first.** Design and write the CSS for 390px first, then add complexity upward with
   `min-width` queries. A layout that starts at desktop and collapses is the wrong way round: it
   leaves the phone with whatever survived, and the phone is where practitioners read.
3. **Write like a human, not like a robot.** This holds everywhere: UI copy, documents, commit
   messages, replies. Say it the way you would say it out loud to the person you are writing for.
   One idea per sentence, in the order a person would think of them, with the doer at the front.
   Short words. The reader should never have to read a sentence twice.

   The tells, and the fix for each:
   - A noun stack where a verb belongs. "Specialist review of frontier AI" is three nouns pretending
     to be a sentence. Say who does what: "You check what AI tells people in your field."
   - A fronted compound subject holding the reader up. "Peer review, and a rate published before you
     accept, are what we are building" buries the verb six words deep. Put the doer first and the
     verb second: "We are building two things."
   - Legalese for an ordinary fact. "Neither is in force yet" is "neither of them is running yet",
     or better, "we are still building".
   - Hedging that says nothing: "largely", "typically", "where appropriate", "a range of".
   - Three qualifiers in one clause. Cut two.
   - Writing that could have been written by anyone about anything. If a sentence would be true of
     a payroll company and of us, it is not telling the reader about us.

   The copy linter cannot see this one: it is read, by a person, out loud. If it does not sound like
   something a human being would say to another human being, rewrite it before it ships.

4. **Never commit without the founder's authorization.** Write the code, run the gates, show the
   result, then wait. No commit, no merge, no push, no deploy until they say so.
5. **Precision over explanation.** Say the thing. One or two lines. The work is the argument.

## Engineering rules

- TypeScript strict. Every schema change is a versioned migration. Row-level security on every table.
- Secrets live in environment variables / the secrets manager, never in the repo.
- Work on a feature branch; `main` is production. Lint, typecheck and tests must pass before pushing.
- Commit and push finished work; this environment is ephemeral.
