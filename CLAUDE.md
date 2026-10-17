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

## Engineering rules

- TypeScript strict. Every schema change is a versioned migration. Row-level security on every table.
- Secrets live in environment variables / the secrets manager, never in the repo.
- Work on a feature branch; `main` is production. Lint, typecheck and tests must pass before pushing.
- Commit and push finished work; this environment is ephemeral.
