# 33 · Observability, testing and DevOps

*Cross-cutting architecture · 8 October 2026 · Status: draft v1 (integration round 1 applied per `35`) · Owner: founder (architecture), with Claude · Applies to: the code repository, every pull request, every environment, every deploy, and every module's tests, jobs and alerts*

| | |
|---|---|
| Reads with | `00_conventions.md` (§2 module layout, §5 RLS, §6 naming, §8 mutability, §9 outbox, §11 errors, §14 logging hygiene), `01_system_overview.md` (§3 quality targets, K1–K10), `02_stack_and_services.md` (§1 vendors, §4 environments, §5 CI/CD, §9 risks), `03_domain_model.md` (§2.6 dependency rules, §7 cross-module invariants), `26_platform.md` (jobs, heartbeats, flags, incidents, analytics), `25_ops_trust_safety.md` §4.10 (enforcement test results), `35_integration_resolutions.md` (binding resolutions), ADR-0001–ADR-0005, ADR-0016, ADR-0018, ADR-0020, ADR-0022, ADR-0026–ADR-0032 |
| Sibling cross-cutting docs | `30_security_privacy_compliance.md` (threat model, breach runbook, tenant isolation policy), `31_audit_ledger_events_jobs.md` (merged event catalogue, job inventory, SLA clock catalogue), `32_end_to_end_journeys.md` (journeys the e2e suite follows), `34_data_lifecycle_analytics.md` (retention, erasure, analytics policy) |
| Commitments this document helps prove | AP1 "commitments are code" for all of C1–C22 (named tests, CI evidence to A-27); C5 (pay-run heartbeat, manual pay runbook, deploy freeze around pay runs); C6 (reproducibility tests, no figure from analytics); C9 (no replay, no keystroke telemetry: config tests and e2e network assertions); C15 (backups encrypted, erasure re-applied after restore, logs without PII); C16 (cross-tenant RLS tests on every tenant table) |
| Blueprint pages touched | S-07, S-08, S-12 (error, maintenance, status), A-01 (platform health tile), A-27 (enforcement test results), A-29 (Platform tab), L-20 (SBOM in the security pack), M-32 (trust centre states) |
| Decisions referenced | D-08 (retention), D-14 (SOC 2), D-22 (analytics), D-25 (pay cadence), D-35 (outage credit), D-43 (vendor review), D-73 (separation of duties) |

**What this document decides.** The repository layout and how module boundaries are enforced in code; the local development environment; branching and environments; the CI/CD pipelines on GitHub Actions within the free minutes; the database migration workflow and RLS tests; the test strategy from unit tests to production probes; logging, errors, tracing and metrics within free limits; SLOs and alerts; backups and restore drills; the release process; feature flags in practice; runbooks; and the Definition of Done for every pull request. It is written so the repository can be scaffolded from it directly (§19 lists the order).

**What it does not decide.** Vendors and their limits (`02`), the job inventory and event catalogue (`31`), the threat model and breach notification (`30`), retention periods (`34`, D-08). Where this document needs something from another document it says so in §17.

Contents: 1 Principles · 2 Repository structure and module boundaries · 3 Local development · 4 Environments, configuration and branching · 5 CI/CD on GitHub Actions · 6 Database migrations and RLS testing · 7 Test strategy · 8 Observability · 9 SLOs and alerts · 10 Backups and restore drills · 11 Release process · 12 Feature flags · 13 Runbooks · 14 Definition of Done · 15 Free-tier limits and upgrade triggers raised here · 16 Cross-module conflicts · 17 Requests to other documents and open questions · 18 Proposed ADRs · 19 Scaffold order

---

## 1. Principles

| # | Principle | What it forces |
|---|---|---|
| DV1 | **One repository, one deployable web app, one jobs Worker, one database.** (K1, AP9) | A monorepo with one Next.js app and one jobs Worker; modules are packages inside it, not services |
| DV2 | **Boundaries are checked by machines, not by memory.** (`01` §3.7: 0 deep imports, 0 cross-schema writes) | Package `exports`, a contracts package, dependency-cruiser rules, a module manifest, database writer roles; every rule fails CI |
| DV3 | **A test name is a promise.** (AP1) | Every invariant and commitment control named in a module document exists as a test with exactly that ID; CI reports the result to A-27 (`25` §4.10) |
| DV4 | **Real Postgres for anything that touches data.** | RLS, triggers, writer roles and the outbox are tested against the same Postgres version as production, never mocks |
| DV5 | **Build once, promote the same artefact.** | No environment values are baked into the bundle; the artefact tested on `main` is the artefact deployed to staging and production |
| DV6 | **The schema moves ahead of the code, never behind it.** | Expand-then-contract migrations; ledgers only ever gain columns or tables; `wrangler rollback` is always safe |
| DV7 | **Audit facts are data, not logs.** (`02` row 18) | Logs and traces are disposable diagnostics with short retention; Decision Records, audit rows and ledgers are the record |
| DV8 | **Telemetry carries IDs, never people.** (`00` §14, C9, C15) | Typed IDs and pseudonyms in logs, traces, errors and analytics; a typed logger that cannot accept free text; no replay anywhere |
| DV9 | **Every alert has an owner, a severity and a runbook.** (K1) | An alert catalogue (§9.3) and runbooks (§13); nothing pages without a runbook link |
| DV10 | **Free tier first, with the meter running.** (K2, `01` §3.6) | CI minutes, monitor slots, Sentry events, Workers logs and backup storage are budgeted here; each has an alert at 70% and a paid-upgrade trigger (§15) |

---

## 2. Repository structure and module boundaries

### 2.1 Choice: pnpm workspaces + Turborepo, one package per bounded context, plus one contracts package

| Option | For | Against | Verdict |
|---|---|---|---|
| Single Next.js package with `src/modules/<schema>/` (the illustrative layout in `00` §2) | Simplest; one `package.json` | Boundaries rely on lint alone; every CI run tests everything (no affected-package selection, so more CI minutes); no per-module typecheck cache; jobs Worker would import the whole app | Rejected |
| **pnpm workspaces + Turborepo; one package per module; a shared contracts package** | pnpm's strict `node_modules` refuses undeclared imports; `exports` maps block deep imports; Turborepo caches lint/typecheck/test per package and runs only affected packages (`--affected`), which is what keeps CI inside 2,000 free minutes (§5.5); each module can be extracted later (AP9, `01` §7.3) | 20-odd `package.json` files to maintain (generated by a scaffold script, §19); Turborepo rejects cyclic package graphs, so modules cannot depend on each other directly | **Chosen.** The cycle rule is turned into a design feature: modules depend only on `@pantheons/contracts`, never on each other (§2.5) |
| Nx | Powerful graph, generators, module-boundary lint rule built in | Heavier tooling and config surface for a two-person team; its remote cache is a paid service beyond the free tier | Rejected; Turborepo's local cache stored in GitHub Actions cache is enough |
| pnpm only (`pnpm -r --filter ...[origin/main]`) | No extra tool | No task cache; affected detection only by changed files | Rejected |

Pinned toolchain (exact versions are pinned at bootstrap in `package.json#packageManager`, `.node-version` and `engines`; versions below are the current lines on 8 Oct 2026, **[verify at bootstrap]**): Node.js 24 LTS for tooling (the Workers runtime is not Node), pnpm 10, Turborepo 2, TypeScript 5 strict, Next.js (the newest version `@opennextjs/cloudflare` supports, ADR-0001), Wrangler 4, Supabase CLI (as a dev dependency, so CI and laptops use the same version), Vitest, fast-check, Playwright, dependency-cruiser, ESLint (flat config) with typescript-eslint, Prettier, Squawk (migration lint), gitleaks.

**Turborepo cache.** No Vercel remote cache (its free use sits under Vercel's non-commercial Hobby terms, `02` trap 1). The local `.turbo` cache is saved and restored with `actions/cache` keyed by the lockfile hash and the commit SHA, with restore keys falling back to the latest `main` cache. A self-hosted remote cache on R2 is the upgrade path if cache misses dominate CI time.

### 2.2 Repository layout

```
pantheons/
├─ apps/
│  ├─ web/                          # Next.js App Router → Worker pantheons-web (OpenNext, ADR-0001)
│  │  ├─ app/
│  │  │  ├─ (marketing)/ (app)/ (workspace)/ (labs)/ (ops)/   # route groups per surface (00 §2)
│  │  │  └─ api/  v1/ webhooks/[provider]/ jobs/[...job]/ work/ health/ status/
│  │  ├─ middleware.ts              # edge runtime: host → surface routing, maintenance KV check, correlation ID
│  │  ├─ src/server/composition.ts  # composition root: registers every module's queries, commands, subscribers, jobs
│  │  ├─ src/server/env.ts          # zod schema of every env var and binding; fails boot if invalid
│  │  ├─ messages/en/*.json         # ICU catalogues, keys <pageId>.<section>.<name> (00 §13)
│  │  ├─ content/                   # MDX for module 23 (marketing, help, guides, legal); linted by content:lint
│  │  ├─ test/journeys/             # e2e.j1–j7 journey suites on the L5 harness (§7.9)
│  │  ├─ open-next.config.ts  next.config.ts  wrangler.jsonc  sentry.*.ts
│  ├─ jobs/                         # Worker pantheons-jobs: one cron, queue consumers, Workflows (ADR-0020, 26 §4.4)
│  │  ├─ src/index.ts               # scheduled() → relay + dispatcher; queue() → deliver_event / process_webhook
│  │  ├─ src/workflows/*.ts         # PayRunWorkflow, WindDownWorkflow, ... each step.do → POST /api/jobs/<job>/<step>
│  │  └─ wrangler.jsonc
│  └─ e2e/                          # Playwright suite (§7.9); not deployed
├─ modules/                         # one package per bounded context, named by schema (03 §1)
│  ├─ iam/ profile/ vetting/ labs/ staffing/ work/ quality/ pay/ standing/
│  ├─ record/ ledger/ delivery/ comms/ content/ support/ ops/ platform/
│  │  └─ <schema>/                  # e.g. modules/pay → package @pantheons/pay
│  │     ├─ package.json            # exports: { ".": "./src/index.ts" } only (platform also "./worker")
│  │     ├─ src/index.ts            # registration surface for the composition root ONLY (manifest, handlers)
│  │     ├─ src/manifest.ts         # commands, queries, events published/consumed, jobs, flags, parameters, permissions, pages
│  │     ├─ src/commands/  src/queries/  src/subscribers.ts  src/jobs.ts  src/flags.ts
│  │     ├─ src/domain/             # pure TS: entities, value objects, state machines, invariants, policies
│  │     ├─ src/infra/              # SQL, repositories, single-consumer provider adapters (e.g. pay/infra/rails)
│  │     └─ test/  unit/ property/ contract/ integration/ fixtures/
├─ packages/
│  ├─ contracts/                    # @pantheons/contracts: the ONLY cross-module import target
│  │  ├─ src/<schema>/commands.ts queries.ts events.ts policy.ts index.ts
│  │  └─ schemas/events/<type>.v<n>.json   # generated JSON Schema snapshots (§7.5)
│  ├─ kernel/                       # defineCommand/defineQuery, Result/AppError, ActorContext, typed IDs, money, time,
│  │                                # query registry, emit, recordDecision client, getParameter, flags client, ports
│  ├─ db/                           # postgres.js client, withActor/asWriter, Hyperdrive resolution, generated database.types.ts
│  ├─ adapters/                     # shared runtime adapters: Cloudflare (Queues, Workflows, KV, rate limit, R2), Sentry,
│  │                                # PostHog, Better Stack, Resend transport, FreeTSA/OTS, Anthropic
│  ├─ observability/                # logger, correlation, tracing helpers, Sentry init for both Workers
│  ├─ ui/                           # design tokens, shared components (<LedgerFigure>, <Gate>, error states), a11y helpers
│  ├─ lexicon/                      # glossary-locked terms, banned-word lists (one source for 22 and 23), copy lint
│  ├─ testing/                      # fixtures, actor builders, fake ports, canary values, fast-check arbitraries, DB harness
│  └─ tooling/                      # @pantheons/eslint-config, tsconfig bases, vitest presets, eslint-plugin-pantheons
├─ tooling/
│  ├─ arch/                         # dependency-cruiser config, module-graph and test-ID registry checks, docs drift report
│  ├─ seed/                         # deterministic seeder (profiles: minimal, preview, e2e)
│  ├─ release/                      # release sync client, deploy guard client, enforcement-result reporter
│  └─ ops/                          # backup, restore-drill and manual job-call scripts (§10, §13)
├─ supabase/
│  ├─ config.toml
│  ├─ migrations/                   # YYYYMMDDHHMMSS_<schema>_<description>.sql (00 §6)
│  └─ tests/database/               # pgTAP: 000_setup.sql, _catalogue/*.test.sql, <schema>/*.test.sql (§6)
├─ docs/  design_research/  competitor_research/  reports/  research_notes/   # existing
├─ .github/  workflows/*.yml  pull_request_template.md  CODEOWNERS  dependabot.yml
├─ turbo.json  pnpm-workspace.yaml  package.json  tsconfig.base.json
├─ .dependency-cruiser.cjs  squawk.toml  .gitleaks.toml  .node-version  .npmrc
└─ CLAUDE.md
```

### 2.3 Package catalogue

| Package | Kind | May depend on | Must not depend on | Notes |
|---|---|---|---|---|
| `@pantheons/web` (`apps/web`) | app | everything below | – | Only place that imports module packages (composition root, pages, actions, route handlers) |
| `@pantheons/jobs` (`apps/jobs`) | app | `kernel`, `adapters`, `observability`, `@pantheons/platform/worker` | any other module package, `ui` | All domain logic stays in the web app; the jobs Worker relays, dispatches and calls `/api/jobs/*` (ADR-0020, `01` §8) |
| `@pantheons/e2e` (`apps/e2e`) | test app | `testing`, `contracts` (types) | module packages | Drives the browser only |
| `@pantheons/<schema>` × 17 | module | `contracts`, `kernel`, `db`, `lexicon`, `observability`, `zod` | another `@pantheons/<schema>`, `adapters` (ports are injected), `ui`, `next` | `server-only` import at the top of `src/index.ts` so a client component that reaches it fails the build |
| `@pantheons/contracts` | shared | `kernel` (types only), `zod` | any module, `db`, `adapters` | Per-module public types, zod schemas, query/command signatures, event payloads and pure policies other modules call (for example 25's `sodPolicy` and `assertSeparationOfDuties`) |
| `@pantheons/kernel` | shared | `zod` | everything else | No I/O; ports are interfaces (`EventBus`, `JobScheduler`, `DurableProcess`, `ObjectStore`, `Clock`, …) |
| `@pantheons/db` | shared | `kernel`, `postgres` | modules | The only package that imports `postgres` or `@supabase/supabase-js` for server use |
| `@pantheons/adapters` | shared | `kernel`, `observability`, provider SDKs | modules | Wired by the apps; single-consumer provider adapters live in the owning module's `infra/` (for example `pay/infra/rails` per `17`, Didit in `profile/infra`) |
| `@pantheons/observability` | shared | `kernel` | modules | Logger, correlation, Sentry wrappers |
| `@pantheons/ui` | shared | `kernel` (types), `lexicon` | modules, `db`, `adapters` | Client-safe |
| `@pantheons/lexicon` | shared | – | – | `banned.ts` is the single banned-word source named by `22` and `23` (`src/lexicon/banned.ts` in their text) |
| `@pantheons/testing` | dev | `kernel`, `contracts`, `db` | modules (tests import their own module directly) | Fixtures, fakes, arbitraries |

**Path mapping from the module documents.** Module documents use the illustrative `00` §2 paths. They map one-to-one:

| Module documents say | Repository path | Import name for other modules |
|---|---|---|
| `src/modules/<schema>/index.ts` | `modules/<schema>/src/index.ts` | none: other modules import `@pantheons/contracts` (`<schema>` sub-namespace), never the module package |
| `src/modules/<schema>/domain/…`, `infra/…`, `jobs.ts`, `subscribers.ts` | `modules/<schema>/src/domain/…` etc. | – |
| `src/modules/ops/index.ts` exporting `sodPolicy` (`25` §4.12) | `packages/contracts/src/ops/policy.ts` | `import { sodPolicy } from '@pantheons/contracts/ops'` |
| `src/modules/comms/catalogue.ts`, `src/modules/support/routes.ts`, `src/modules/work/brief-types/` | `modules/comms/src/catalogue.ts`, `modules/support/src/routes.ts`, `modules/work/src/brief-types/` | – |
| `src/lexicon/banned.ts` (`22`, `23`) | `packages/lexicon/src/banned.ts` | `@pantheons/lexicon` |

### 2.4 How a module calls another module

`03` §2.6 says queries are "resolved via a query registry so modules never import each other in a cycle". Concretely:

1. `@pantheons/contracts/pay` declares `GetPayOwed` as a typed query descriptor: name, zod input, zod output, and the caller-visible error codes.
2. `@pantheons/pay` implements it with `defineQuery(GetPayOwed, handler)` and lists it in `manifest.ts`.
3. `apps/web/src/server/composition.ts` registers every module's implementations in the kernel registry at boot.
4. `@pantheons/iam` calls `ctx.query(GetPayOwed, tx, { practitionerId })`. The type comes from the contract; the implementation is resolved at runtime. `iam`'s `package.json` lists `@pantheons/contracts`, not `@pantheons/pay`.
5. Kernel commands (`03` §2.6 rule 3: `RecordDecision`, `AttachEvidence`, `OpenAccountReview`, `ImposeRestriction`, `LiftRestriction`, the platform primitives) are exposed the same way as typed descriptors whose implementations call the `security definer` SQL functions inside the caller's transaction.
6. Events: producers call `ctx.emit(PayStatementPublished, payload)` with the descriptor from contracts; subscribers declare `subscribe(PayStatementPublished, { version: 1, ordered: true }, handler)`.

```mermaid
flowchart LR
  subgraph apps["Apps · composition roots"]
    WEB["apps/web<br/>pages · actions · route handlers<br/>composition.ts"]
    JOBS["apps/jobs<br/>cron · queues · Workflows"]
  end
  subgraph mods["modules/* · one package per bounded context"]
    IAM["@pantheons/iam"]
    PAY["@pantheons/pay"]
    OTH["... 15 more"]
    PLT["@pantheons/platform<br/>exports . and ./worker"]
  end
  subgraph shared["packages/*"]
    CON["@pantheons/contracts<br/>types · zod · descriptors · pure policies"]
    KER["@pantheons/kernel<br/>defineCommand · registry · ports"]
    DB["@pantheons/db"]
    ADP["@pantheons/adapters"]
    OBS["@pantheons/observability"]
    UI["@pantheons/ui"]
  end
  WEB --> IAM
  WEB --> PAY
  WEB --> OTH
  WEB --> PLT
  WEB --> ADP
  WEB --> UI
  JOBS -->|"./worker entry only"| PLT
  JOBS --> ADP
  IAM --> CON
  PAY --> CON
  OTH --> CON
  PLT --> CON
  IAM --> DB
  PAY --> DB
  CON --> KER
  DB --> KER
  ADP --> KER
  OBS --> KER
  IAM -.->|"forbidden"| PAY
```

### 2.5 Boundary enforcement in code

Six layers; each one fails CI on its own.

| # | Layer | Mechanism | Catches |
|---|---|---|---|
| B1 | Package manager | pnpm strict `node_modules` (no hoisting, `.npmrc`: `shamefully-hoist=false`, `strict-peer-dependencies=true`); a package can import only what its `package.json` declares | A module importing a package it did not declare |
| B2 | Package exports | Every module's `exports` map lists `"."`, plus a declared browser-safe entry point only where a module document requires one: `platform` adds `"./worker"` (ADR-0020) and `work` adds `"./client"` (ADR-0040, the pure brief-type plugins, the RFC 8785 hash and the Work-log meter rules that `15` §2.3.2 and §4.6 require to run identically in the browser and on the server; its import graph is `zod` and `@pantheons/kernel` only, so it never reaches `server-only` or `@pantheons/db`). Contracts exports `"./<schema>"` sub-paths. A new module entry point needs an ADR | Deep imports such as `@pantheons/pay/src/domain/x` |
| B3 | dependency-cruiser (`.dependency-cruiser.cjs`, run by `pnpm arch:deps`) | Rules below | Cross-module imports, impure domain code, forbidden module edges named in module docs, cycles |
| B4 | ESLint (`eslint-plugin-pantheons`) | Custom rules below | Code-level patterns lint can see and dependency rules cannot |
| B5 | Module manifest architecture tests (`tooling/arch`, run by `pnpm arch:graph`) | Each module's `manifest.ts` is loaded and checked as a graph | Event, query and job wiring rules from `00` and `03` |
| B6 | Database | One `writer_<schema>` role per module; kernel functions are the only cross-schema writes (`00` §5.2) | A module writing another schema's tables at runtime |

dependency-cruiser rules (names are stable; the test-ID registry maps some to commitment tests). Every
rule here matches on **paths**, which is all dependency-cruiser can see: a restriction that names a
*symbol* ("everything from `@pantheons/contracts/pay` except `GetPublicPaySheet`") cannot be written
here, because `packages/contracts/src/<schema>/` is five generated files whose `index.ts` re-exports all
of them, so every cross-module import resolves to one path and no path is named after an export. Those
restrictions live in B4 instead (ADR-0039).

| Rule | From | To | Severity |
|---|---|---|---|
| `no-module-to-module` | `^modules/([^/]+)/` | `^modules/(?!$1)` and `@pantheons/(iam|profile|vetting|labs|staffing|work|quality|pay|standing|record|ledger|delivery|comms|content|support|ops|platform)$` except own | error |
| `module-no-adapters-no-ui` | `^modules/` | `@pantheons/(adapters|ui)`, `next`, `react` | error |
| `domain-is-pure` | `^modules/[^/]+/src/domain/` | `/infra/`, `@pantheons/db`, `postgres`, `@supabase/`, `next`, node built-ins | error |
| `contracts-are-leaf` | `^packages/contracts/` | `^modules/`, `@pantheons/(db|adapters|observability|ui)` | error |
| `jobs-worker-thin` | `^apps/jobs/` | `^modules/(?!platform/src/worker)` | error |
| `no-circular` | any | any (cycle) | error |
| `provider-sdks-in-adapters` | anywhere except `packages/adapters/` and `modules/*/src/infra/` | `stripe`, `@anthropic-ai/sdk`, `posthog-*`, `@sentry/*` (except `packages/observability`), `resend` | error |

ESLint custom rules (`eslint-plugin-pantheons`):

| Rule | Check |
|---|---|
| `pantheons/page-id-export` | Every `app/**/page.tsx` exports `pageId` matching a blueprint ID (`00` §2) |
| `pantheons/no-literal-ui-strings` | JSX text and string props in surfaces come from catalogues (`00` §13); allowlist for punctuation and IDs |
| `pantheons/no-clock-in-domain` | `Date.now()`, `new Date()` without argument, and `Math.random()` banned in `src/domain/**` (inject `Clock` and seeded PRNG; makes property tests deterministic) |
| `pantheons/no-console` | `console.*` only inside `@pantheons/observability` |
| `pantheons/no-public-env` | `process.env.NEXT_PUBLIC_*` banned (build once, DV5; public config is served at runtime, §4.3) |
| `pantheons/consequential-has-dr` | `defineCommand({ consequential: true })` handlers must call `ctx.recordDecision` on every success path (type-assisted; backed by the integration test in §7.6) |
| `pantheons/no-free-text-log` | Logger calls accept only the typed `LogFields` shape (§8.2) |
| `pantheons/flag-registered` | `evaluateFlag('x.y')` keys must exist in some module's `flags.ts` and not be archived (`26` §2.2 "fail CI if still referenced") |
| `pantheons/no-set-role-outside-db` | The strings `set role` / `set local role` appear only in `@pantheons/db`'s `withActor`/`asWriter` (`30` §4.5) |
| `pantheons/admin-client-fence` | The Supabase admin client constructor and the admin key names appear only in `AuthAdminPort` and `StorageAdminPort` adapters (`30` §4.6 item 3) |
| `pantheons/record-no-pay` (import half of `record.no_pay_on_record`, REC-3) | In `modules/record/**`, the only symbols importable from `@pantheons/contracts/pay` are `GetPublicPaySheet` (the ladder's pay steps, REC-3's P4 exception) and `PayRateMethodPublished` (that exception's event); a namespace import or `export *` is itself an error, since it names no symbol. The subscription half is manifest check 7 below; the facts half is the key regex in `modules/record/src/domain/facts.ts` |
| `pantheons/pay-independent-of-invoicing` (test ID `pay.c5.pay_independent_of_invoice`, PAY-I19; also `13` L19) | In `modules/pay/**`: no import from `@pantheons/contracts/labs` of `ListInvoices`, `GetInvoice`, `GetBillingSummary`, `LabsInvoiceIssued`, `LabsInvoiceOverdue`, `LabsInvoicePaid` or `LabsBillingAccountChanged` (13's real invoicing exports), no namespace import of that barrel, and no literal naming a billing query (`labs.ListInvoices`, `labs.GetInvoice`, `labs.GetBillingSummary`) or a `labs.invoice.*` / `labs.billing_account.*` event, the registry resolves a query by name, so L19's "calls no billing query" has no import to inspect. 17 subscribing to such an event is manifest check 7 below |

Module manifest checks (`pnpm arch:graph`):

1. Every event a module consumes is published by exactly one module, at a version the producer publishes (`00` §9.1).
2. Every published event has at least one consumer or is marked `auditOnly: true` (`00` §16.1).
3. The synchronous command graph is acyclic: only kernel commands are called across modules (`03` §2.6 rules 3 and 5).
4. Names follow `00` §6: events `<schema>.<aggregate>.<verb>`, jobs `<schema>.<verb_noun>`, flags `<schema>.<feature>`, permissions `<resource>:<verb>`, parameters `<owner>.<name>` (C-prefixed only in `ops`).
5. Every `consequential` command declares a reason-code family that 18's seed contains.
6. Every page ID in a manifest exists in `design_research/blueprint/00_README.md`.
7. Forbidden subscriptions from module docs: `pay` subscribes to no `labs.invoice.*` event (PAY-I19, `13` L19); `record` subscribes to no `pay.*` event except `pay.rate_method.published`, REC-3's named ladder exception (`REC3_LADDER_EXCEPTIONS` in `tooling/arch/src/checks.ts`; `_integration_notes.md` Check 7). This is the subscription half of both controls; the import and call halves are the two B4 rules above (ADR-0039).
8. **Docs drift report** (warning, not failure): commands, events and jobs in manifests compared with the tables in each module document's §5 and §7; the diff is uploaded as a CI artefact weekly so documents and code converge.
9. Every Decision Record subject type a module passes is registered in `standing.decision_subject_types` (`18` §2.2); without it the failure is a foreign-key violation inside `record_decision`, which reads as an unrelated internal error.
10. No module declares its own descriptor for a query another module owns (`35` R-021, `37` §18): the registry resolves by name and validates the answer against the **owner's** descriptor, so a local copy that drifts is a run-time defect and not a type error. Warning for the shrinking backlog in `tooling/arch/src/generate/local-descriptors.ts`.
11. Every payload key a subscriber reads exists in the owning module's generated descriptor for that event (`31` §3 and the producer's §5.3). Event payloads are `.passthrough()` on purpose (ADR-0038: the §5.3 tables list key fields only, `31` §2.1), so a renamed or misspelled key is a silent `undefined` rather than a validation error, and the handlers that widen the envelope to `Record<string, unknown>` defeat `tsc` as well. Errors on a key no event reaching the read declares; warnings on a key only some of a shared handler's events carry, on a nullable field read with nothing testing it, on the shrinking backlog in `tooling/arch/src/generate/payload-reads.ts`, and on any read shape the scan cannot name, it never counts an unreadable call site as checked.

### 2.6 Root configuration (scaffold verbatim, then adjust)

`pnpm-workspace.yaml`:

```yaml
packages:
  - apps/*
  - modules/*
  - packages/*
  - packages/tooling/*
  - tooling/*
```

`turbo.json` (abridged; tasks are cached unless marked):

```json
{
  "$schema": "https://turbo.build/schema.json",
  "globalDependencies": ["tsconfig.base.json", ".dependency-cruiser.cjs"],
  "tasks": {
    "typecheck":   { "dependsOn": ["^typecheck"], "outputs": [] },
    "lint":        { "outputs": [] },
    "test:unit":   { "outputs": ["coverage/**"] },
    "test:prop":   { "outputs": [], "env": ["FC_NUM_RUNS", "FC_SEED"] },
    "test:contract": { "dependsOn": ["^typecheck"], "outputs": [] },
    "test:int":    { "inputs": ["src/**", "test/**", "$TURBO_ROOT$/supabase/migrations/**"], "outputs": [], "env": ["DATABASE_URL"] },
    "build":       { "dependsOn": ["^build"], "outputs": [".open-next/**", "dist/**"] },
    "test:e2e":    { "cache": false }
  }
}
```

Root `package.json` scripts (the commands used in this document):

| Script | Runs |
|---|---|
| `pnpm dev` | `turbo run dev --filter=@pantheons/web` (Next.js dev server on hosts in §3.4) |
| `pnpm dev:jobs` | `wrangler dev` for `apps/jobs` with local Queues and Workflows (§3.6) |
| `pnpm dev:up` / `pnpm dev:down` | `supabase start -x studio,imgproxy,edge-runtime,logflare,vector` / `supabase stop` |
| `pnpm db:reset` | `supabase db reset` (migrations, no SQL seed) then `pnpm seed --profile=preview` |
| `pnpm db:new <schema>_<desc>` | `supabase migration new` with the naming check |
| `pnpm db:types` | `supabase gen types typescript --local > packages/db/src/database.types.ts` |
| `pnpm seed --profile=<minimal|preview|e2e>` | `tooling/seed` (§3.5) |
| `pnpm check` | `turbo run lint typecheck test:unit test:prop test:contract` + `arch:deps` + `arch:graph` + `copy:lint` + `test:ids` |
| `pnpm test:db` | `supabase test db` (pgTAP) |
| `pnpm test:int` | `turbo run test:int` against the local database |
| `pnpm test:e2e` | Playwright against `opennextjs-cloudflare preview` (workerd) and the local database |
| `pnpm copy:lint` | banned words, placeholders and raw numbers over catalogues, MDX (`content:lint`, `23` §4.1) and seeded templates (`22` lints) |
| `pnpm test:ids` | Test-ID registry check (§7.2) |
| `pnpm preview:worker` | `opennextjs-cloudflare build && opennextjs-cloudflare preview` |

`tsconfig.base.json` compiler options: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`, `isolatedModules`, `moduleResolution: "bundler"`, `module: "esnext"`, `target: "es2022"`, `skipLibCheck: true`. Packages are **just-in-time internal packages**: they export TypeScript source and have no build step; `apps/web/next.config.ts` lists `transpilePackages: ['@pantheons/*']` (expanded), and Wrangler bundles `apps/jobs` with esbuild.

---

## 3. Local development

### 3.1 Prerequisites

| Tool | Why | Install |
|---|---|---|
| Node.js 24 LTS + Corepack | Tooling runtime; Corepack provides the pinned pnpm | `.node-version` read by fnm, nvm or Volta |
| Docker (Docker Desktop, OrbStack, Colima or Podman) | `supabase start` runs Postgres, Auth, Storage, Realtime and the mail catcher in containers | – |
| Supabase CLI | Local stack, migrations, pgTAP, type generation | Dev dependency (`pnpm exec supabase`), so CI and laptops share one version |
| Wrangler | Local workerd for the jobs Worker and the OpenNext preview | Dev dependency |
| Doppler CLI | Secrets for the `dev` config (`02` row 19) | `doppler login`, then `doppler setup` in the repo (project `pantheons`, config `dev`) |
| Stripe CLI (optional) | Forward Stripe test-mode webhooks | `stripe listen --forward-to http://localhost:3000/api/webhooks/stripe` |
| age (optional) | Only for the founder's quarterly restore drill (§10.3) | – |

No provider keys are needed to run the app locally: every port has a **fake adapter** and `ADAPTER_MODE=fake` is the `dev` default (§3.5). A developer who wants a sandbox (Didit sandbox, Stripe test mode, Resend test) sets that one adapter to `sandbox` in Doppler `dev`.

### 3.2 First run

```mermaid
sequenceDiagram
  autonumber
  participant D as Developer or Claude
  participant P as pnpm
  participant S as Supabase CLI
  participant DB as Local Postgres
  participant SD as Seeder
  participant W as next dev
  D->>P: pnpm install
  D->>P: pnpm dev:up
  P->>S: supabase start minus unused services
  S->>DB: apply supabase/migrations in order
  D->>P: pnpm seed --profile=preview
  P->>SD: run module commands as system and staff actors
  SD->>DB: fixtures through commands, DRs and outbox rows
  D->>P: pnpm dev
  P->>W: doppler run --config dev -- next dev
  D->>W: open app.localhost:3000 and sign in as a persona
  Note over D,W: magic links land in the local mail catcher at localhost:54324
```

1. `pnpm install` (Corepack activates the pinned pnpm).
2. `pnpm dev:up` starts the local stack without Studio, imgproxy, edge runtime and the logging containers (faster and lighter; Studio can be started separately when wanted).
3. `pnpm seed --profile=preview` loads the preview personas (§3.5). `supabase/config.toml` has `[db.seed] enabled = false`: reference data lives in migrations (it must exist in production too), fixtures come from the seeder.
4. `pnpm dev` runs Next.js with the `dev` secrets. A banner "Local environment · synthetic data" renders on every page outside production (§4.1).
5. Before pushing changes that touch runtime behaviour on Workers (middleware, streaming, `after()`, bundle size), run `pnpm preview:worker` once: it builds with OpenNext and serves the real bundle in workerd (`02` §4).

### 3.3 Daily commands

| Task | Command |
|---|---|
| Create a migration | `pnpm db:new pay_add_statement_documents` → edit → `pnpm db:reset` → `pnpm db:types` |
| Run the fast suite before pushing | `pnpm check` (lint, typecheck, unit, property, contract, architecture, copy lint, test IDs on affected packages) |
| Run database tests | `pnpm test:db` (pgTAP) and `pnpm test:int` (integration) |
| Run one module's tests | `pnpm --filter @pantheons/pay test:unit` |
| Reproduce a property-test failure | `FC_SEED=<seed> FC_PATH=<path> pnpm --filter @pantheons/pay test:prop` (the seed and path are printed by every failure) |
| Run e2e locally | `pnpm test:e2e --project=chromium` (add `--project=js-off` for the JS-off pass) |
| Fire a cron tick locally | `curl "http://localhost:8787/__scheduled?cron=*+*+*+*+*"` against `pnpm dev:jobs` |
| Call a job by hand | `pnpm ops:job <job> [--slot <iso>] --env local` (mints a local job token, §13 RB-01 uses the same tool against production) |
| See outgoing email | `http://localhost:54324` (Supabase's local mail catcher) |

### 3.4 Hosts locally

The app is host-routed (`01` §2.1). Locally the hosts are `localhost:3000` (marketing), `app.localhost:3000`, `labs.localhost:3000` and `ops.localhost:3000`. Chromium and Firefox resolve `*.localhost` to loopback; Safari users add the three names to `/etc/hosts`. Auth redirect URLs for these hosts are listed in `supabase/config.toml` (`additional_redirect_urls`). Cloudflare Access does not exist locally; the ops shell still requires a staff session with MFA (seeded staff personas have known TOTP secrets, §3.5).

### 3.5 Fake adapters, seed data and personas

**Fake adapters.** `@pantheons/testing` ships a fake for every port: `IdentityVerification` (scripted outcomes: pass, fail, manual review), `PayoutRail` (deterministic provider IDs, scripted failures and returns), `EmailTransport` (writes to the local mail catcher over SMTP), `AnalyticsSink` (in-memory, asserts the C9 property schema), `StatusPort`, `HeartbeatPort` (records pings), `ErrorSink`, `LlmPort` (canned, labelled answers), `Timestamping` (local RFC 3161 stub). Fakes are used by local dev, CI and integration tests; sandbox adapters only in nightly sandbox tests (§7.8) and when a developer opts in.

**Seeder rules** (`tooling/seed`):

| Rule | Detail |
|---|---|
| Through commands | Fixtures are created by calling module commands as `system`, staff or persona actors, so Decision Records, outbox events, clocks and projections exist exactly as in production. Raw SQL inserts are allowed only for reference data that migrations already own |
| Deterministic | A fixed seed drives a seeded PRNG and an injected clock; typed IDs are UUIDv7 generated from that clock and PRNG, so `pnpm seed --profile=e2e` produces the same IDs on every machine and in CI |
| Fictional only | Never real names, CVs, documents, photos, IDs or companies (`02` §4). Names come from an obviously fictional list; tenants are "Example Lab A" and "Example Lab B"; e-mail addresses use `example.test` |
| Canary values | Every direct-identifier field of every seeded practitioner contains a canary token (`CANARY-NAME-7Q2K`, `canary-7q2k@example.test`, a canary phone and country). Contract and e2e tests scan lab-facing responses and pages for the token prefix `CANARY-`/`canary-` (X10, §7.5, §7.9) |
| No invented figures shown as real | Seeded Ledger values are synthetic; every non-production page shows the environment banner, and published-figure components add "synthetic" to their as-of line outside production (CLAUDE.md principle 5) |
| Profiles | `minimal`: reference data, two tenants, one persona per actor kind (CI integration). `preview`: full preview world for local and staging (below). `e2e`: `preview` plus fixed personas with stored login states for Playwright |

`preview` world (each item created through its owning module's commands):

| Area | Fixtures |
|---|---|
| People | Practitioners at each level of the ladder (19), one Referee per MVP field, one Panel Lead, one applicant per application state (12), one restricted practitioner with an open account review and appeal (18), one practitioner on a Protected Assignment with opt-in (25) |
| Labs | Two tenants with every lab role (`00` §5.5), projects in `scoping`, `pilot` and `production`, a published Standard with two releases (one scheduled under Rule Lock), a SOW, a delivery batch accepted and one pending |
| Work and quality | Briefs in every state (15), submissions accepted, in rework and under challenge (16), a gold set and one calibration run |
| Pay | An open cycle, a closed cycle with an approved pay run, lines in every status, one active hold with its case, one pay query, one late-pay incident with compensation (17) |
| Staff | One staff persona per staff role with scoped, expiring grants (10), plus an external reviewer account (K4) |
| Platform | Clocks running, at risk and breached; a dead-lettered event; a maintenance window in the future; a resolved incident with Work log credit |

### 3.6 Workers locally

| Piece | Local behaviour |
|---|---|
| `apps/jobs` | `pnpm dev:jobs` runs `wrangler dev` with local Queues (`domain-events`, `webhooks`, DLQs) and local Workflows; the database binding points at the local Postgres through Hyperdrive's local connection string (`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE`) |
| Cron | Never fires by itself locally; trigger with the `__scheduled` URL (§3.3) or `pnpm ops:job` |
| `/api/jobs/*` callbacks | The jobs Worker calls `http://localhost:3000/api/jobs/...` with tokens signed by the `dev` `JOB_TOKEN_SECRET` |
| Relay nudge (`26` §4.1 step 2) | Service binding to the local jobs Worker when both run; otherwise the next manual tick delivers |
| KV and rate-limit bindings | Local Miniflare instances; the maintenance key can be set with `wrangler kv key put --local` |
| OpenNext preview | `pnpm preview:worker` serves the web bundle in workerd with local bindings (R2 incremental cache emulated locally) |

---

## 4. Environments, configuration and branching

### 4.1 Environment matrix

Extends `02` §4 with the CI environment and a named staging deploy. Preview versions and staging are the same Worker (`pantheons-web-preview`): every pull request uploads a **version** with a preview alias; merging to `main` **deploys** a version, which is what staging hosts serve.

| | Local | CI (ephemeral) | Preview (per PR) | Staging (`main`) | Production |
|---|---|---|---|---|---|
| Purpose | Build and debug | Prove the change | Human review of a branch | Prove the merged build on real Cloudflare + Supabase before production | Real users |
| Web runtime | `next dev`; workerd via `preview:worker` | workerd via `opennextjs-cloudflare preview` | Version of `pantheons-web-preview` with alias `pr-<n>` (`wrangler versions upload --preview-alias`, **[verify alias support in the ADR-0001 spike]**) | Deployed version of `pantheons-web-preview` | `pantheons-web` |
| Jobs runtime | `wrangler dev` | Not run; integration tests drive the dispatcher and relay functions directly | Shares the staging jobs Worker | `pantheons-jobs-preview`, cron on, only `environment_scope = 'all'` schedules (§16 OBS-C11) | `pantheons-jobs`, all schedules |
| Database | Local Supabase (Docker) | Local Supabase in the runner, rebuilt per job | Shared staging project `pantheons-staging` (Free) | Same staging project | `pantheons-prod` |
| Migrations | `pnpm db:reset` | Applied from scratch every job | None (staging only receives migrations from `main`, `02` §4) | Applied by the main pipeline before deploy | Applied by the production pipeline after a fresh backup |
| Data | `preview` seed | `minimal` or `e2e` seed | Staging data | `preview` seed; reset weekly by `staging-reset.yml` (§5.1) | Real |
| Hosts | `*.localhost:3000` | `*.localhost:8787` inside the runner | `pr-<n>-pantheons-web-preview.<account>.workers.dev` with surface chooser (§4.2) | `staging.pantheonsai.com`, `staging-app.`, `staging-labs.`, `staging-ops.` | `pantheonsai.com`, `app.`, `labs.`, `ops.` |
| Access | Developer machine | – | Cloudflare Access (staff and named reviewers); `noindex` | Cloudflare Access; `noindex` | Public; `ops.` behind Access + Supabase MFA |
| Adapters | Fakes (sandbox opt-in) | Fakes | Sandbox: Didit sandbox, Stripe test mode, Resend with allowlisted recipients only | Sandbox, as preview | Live |
| Errors and analytics | Sentry and PostHog off (fakes) | Off | Sentry `environment=preview`; PostHog `environment=preview` | Sentry `environment=staging`; PostHog `environment=preview` (one PostHog project, `02` trap 9) | `environment=production` |
| Flags | Code defaults; override file `flags.local.json` | Code defaults; per-test overrides | Staging flag table | Staging flag table | Production flag table |
| Secrets | Doppler `dev` | Doppler `ci` (fakes need almost none) | Doppler `preview` | Doppler `preview` | Doppler `prd` |
| Banner | "Local · synthetic data" | – | "Preview of PR #n · synthetic data" | "Staging · synthetic data" | none |

### 4.2 Hosts, TLS and the preview surface chooser

- **Two-level subdomain trap.** Cloudflare's free Universal SSL certificate covers `pantheonsai.com` and `*.pantheonsai.com` only; `app.staging.pantheonsai.com` would need Advanced Certificate Manager (paid). Staging therefore uses flat names: `staging.`, `staging-app.`, `staging-labs.`, `staging-ops.` **[verify against the zone's certificate at setup]**.
- **Preview URLs carry one host.** A Workers preview URL cannot be four hosts. Outside production, the edge middleware accepts a `pa_surface` cookie (`marketing`, `app`, `labs`, `ops`) set by a small chooser page at `/__surface` that exists only when `ENVIRONMENT != production`; the middleware maps it to the same shells the hosts select. The chooser is behind Cloudflare Access like the rest of the preview.
- **Auth redirects.** The staging Supabase project's redirect allowlist includes the staging hosts and the wildcard `https://*-pantheons-web-preview.<account>.workers.dev/**`.
- **Search engines.** Every non-production response sends `X-Robots-Tag: noindex, nofollow`; `robots.txt` disallows everything outside production.

### 4.3 Configuration and secrets

1. **One schema for configuration.** `apps/web/src/server/env.ts` and `apps/jobs/src/env.ts` declare every variable and binding with zod (`ENVIRONMENT`, `RELEASE_SHA`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_AUTH_ADMIN_KEY` and `SUPABASE_STORAGE_ADMIN_KEY` (only their two ports, `30` §4.6), the Hyperdrive binding for the `app_server` login role (`30` §4.5), `JOB_TOKEN_SECRET`, `CI_JOB_TOKEN_SECRET`, `ANALYTICS_ID_PEPPER`, `SENTRY_DSN`, provider keys, heartbeat URLs, binding names). A Worker fails its first request with a logged `CONFIG_INVALID` rather than run half-configured.
2. **Build once (DV5).** No `NEXT_PUBLIC_*` values. Public configuration the browser needs (Sentry DSN for the browser SDK, environment name, hosts, Turnstile site key) is rendered by the root layout from server environment into a `<script type="application/json" id="public-config">` tag. The same `.open-next` artefact therefore runs in CI, staging and production.
3. **Secrets flow without Doppler config syncs.** Doppler's free plan allows five config syncs (`02` row 19), and the topology needs more than five targets (two Workers in two environments plus GitHub). Instead: each GitHub Actions workflow holds one **Doppler service token** for the config it needs (`DOPPLER_TOKEN_PREVIEW`, `DOPPLER_TOKEN_PRD`, `DOPPLER_TOKEN_BACKUP`), downloads the secrets at run time (`doppler secrets download --no-file --format env`), and pushes Worker secrets with `wrangler secret bulk` as part of each deploy. Non-human identities are free on Doppler's Developer plan. Secret changes therefore take effect on the next deploy; an urgent rotation runs `deploy-production.yml` with the current SHA (§13 RB-09). Adopted as ADR-0031 (`35` R-151); `migrator`'s password lives in Doppler `prd`/`preview`, not a GitHub environment.
4. **Least privilege per workflow.** The PR workflow sees no production secret at all. Pull requests from forks never receive secrets (GitHub default). The Cloudflare API token for production is scoped to the two production Workers, their routes and KV; the preview token to the preview Workers.
5. **`CI_JOB_TOKEN_SECRET` is not `JOB_TOKEN_SECRET`.** CI must call a handful of production job endpoints (content preflight `23` §7, enforcement-test reporting `25` §4.10, release sync, deploy guard). A separate secret signs tokens that `/api/jobs` accepts **only** for an allowlist of CI-callable, non-money jobs (§17 R-3). CI can never mint a token for `pay.*`, `standing.*` or retention jobs.

### 4.4 Branching, commits and pull requests

Trunk-based development: `main` is production (CLAUDE.md); everything else is a short-lived branch merged by pull request.

```mermaid
gitGraph
  commit id: "main"
  branch claude/pay-holds
  checkout claude/pay-holds
  commit id: "migration expand"
  commit id: "commands and tests"
  checkout main
  merge claude/pay-holds id: "squash PR 41" tag: "rel staging"
  branch fix/autosave-conflict
  checkout fix/autosave-conflict
  commit id: "fix and test"
  checkout main
  merge fix/autosave-conflict id: "squash PR 42"
  commit id: "deploy prod" tag: "rel-2026-10-08-3f2c1ab"
```

| Rule | Detail |
|---|---|
| Branch names | `claude/<slug>` for Claude sessions, `<type>/<slug>` otherwise (`feat`, `fix`, `chore`, `docs`, `migr`); one concern per branch |
| Lifetime | Merge within a few days; rebase on `main` rather than merge `main` in; unfinished surfaces merge behind a release flag (§12) instead of living on a branch |
| Commits | Conventional Commits with the module schema as scope: `feat(pay): approve pay run with two people`, `fix(work): …`, `migr(pay): …`, `docs(arch): …`. Release notes are generated from them (§11.5) |
| Pull requests | Draft while iterating (cheap CI, §5.2); "ready for review" runs the database suite; the PR template is the Definition of Done (§14) |
| Merge | Squash merge only; the PR title becomes the commit message; the branch is deleted |
| Migrations | Allowed in any PR; a PR that changes code depending on a new column must contain or follow the expand migration (§6.2). Migration-only PRs are encouraged for large changes |
| Hotfix | Same path, prioritised: PR → CI → merge → staging → production. No direct pushes to `main` |
| Who merges and deploys | Claude may open, update and merge PRs whose checks are green. **Production deploys are dispatched by the founder** (§11.2); Claude does not dispatch `deploy-production.yml` |

**GitHub Free limits on private repositories [verify at repository setup].** GitHub's documentation restricts, on Free private repositories, protected branches and rulesets (Pro/Team), environments and environment secrets (Pro/Team), and required reviewers on environments (public repositories or Enterprise only); secret scanning on private repositories is a paid add-on. `02` §4, §5 and §7 assume some of these (§16 OBS-C8). This document therefore does not rely on them: the production workflow verifies its own preconditions (§5.4), gitleaks replaces secret scanning, and the paid trigger to GitHub Pro is recorded in §15 and in `02` row 20. SOC 2 CC8.1 evidence is the workflow gate logs. Resolved by `35` R-151; the feature list is verified in the ADR-0001 week-1 spike (R-157).

---

## 5. CI/CD on GitHub Actions

### 5.1 Workflow inventory

| Workflow | Trigger | Jobs | Secrets it can read | Typical billed minutes |
|---|---|---|---|---|
| `ci.yml` | `pull_request` (opened, synchronize, ready_for_review, labeled); path filter skips docs-only changes (`docs/**`, `design_research/**`, `*.md` outside `apps/web/content`) | `verify` (always) · `db` (non-draft and DB-affecting) · `e2e` (label `e2e` or `apps/web/app/**` changed in a non-draft PR) · `preview` (non-draft, after `verify`) | `DOPPLER_TOKEN_PREVIEW` (preview upload only), `CI_JOB_TOKEN` (content preflight) | 3 / 6 / 7 / 3 |
| `main.yml` | `push` to `main` | `build-test` (build once, pgTAP, integration, journey suites, e2e smoke on workerd) → `staging` (migrate staging, deploy, smoke) → `report` (enforcement results to A-27) | `DOPPLER_TOKEN_PREVIEW`, `CI_JOB_TOKEN` | 10 + 3 + 1 |
| `deploy-production.yml` | `workflow_dispatch` with input `sha` (default: last green `main`) | `gate` → `backup` (calls `backup.yml`) → `migrate` → `deploy` → `verify` | `DOPPLER_TOKEN_PRD`, `DOPPLER_TOKEN_BACKUP`, `CI_JOB_TOKEN` | 6 |
| `backup.yml` | `schedule` `17 3 * * *`; `workflow_call` | `dump` → `encrypt` → `upload` → `verify` → heartbeat | `DOPPLER_TOKEN_BACKUP` | 3 |
| `restore-drill.yml` | `schedule` `23 5 3 * *` (monthly); `workflow_dispatch` | Restore the latest dump into an ephemeral local Supabase and run the drill checks (§10.3) | `DOPPLER_TOKEN_BACKUP` | 10 |
| `weekly.yml` | `schedule` `41 4 * * 0` | Full e2e on Chromium, Firefox, WebKit and JS-off; browser journeys; property tests at 10,000 runs; sandbox provider tests; dependency audit; docs drift report | `DOPPLER_TOKEN_PREVIEW` (sandbox keys) | 20 |
| `staging-reset.yml` | `schedule` `11 2 * * 1`; `workflow_dispatch` | Reset staging (guarded by project ref) and run `pnpm seed --profile=preview` against it | `DOPPLER_TOKEN_PREVIEW` | 3 |
| Dependabot | Weekly, grouped | Version updates grouped into one PR per ecosystem per week (npm, GitHub Actions); security updates immediately | – | (counts as `ci.yml` runs) |

All workflows set `permissions:` to the minimum (`contents: read` by default), `concurrency:` per ref with `cancel-in-progress: true` (except `deploy-production.yml` and `backup.yml`, which never cancel), `timeout-minutes` per job, and pin third-party actions by commit SHA.

### 5.2 Pull-request pipeline

```mermaid
flowchart TB
  PR["PR event"] --> F{"docs only?"}
  F -->|"yes"| SKIP["skip · status ok"]
  F -->|"no"| V["verify<br/>install with cache · turbo affected:<br/>lint · typecheck · unit · property · contract<br/>arch deps and graph · copy lint · test IDs<br/>migration lint · gitleaks · contract schema diff"]
  V --> D{"draft?"}
  D -->|"yes"| DONE1["done · cheap loop"]
  D -->|"no"| DBQ{"migrations, modules<br/>or packages/db changed?"}
  DBQ -->|"yes"| DB["db<br/>supabase start · migrations from zero<br/>pgTAP catalogue and RLS · integration tests<br/>types drift check"]
  DBQ -->|"no"| PV
  DB --> PV["preview, on demand<br/>label preview or first ready push<br/>OpenNext build · size check<br/>wrangler versions upload pr-n · comment URL"]
  PV --> EQ{"label e2e or app routes changed?"}
  EQ -->|"yes"| E2E["e2e<br/>Playwright smoke on workerd + local DB<br/>Chromium and JS-off · axe · canary scan"]
  EQ -->|"no"| DONE2["ready to merge when green"]
  E2E --> DONE2
```

`verify` job detail (one job so minutes are billed once):

| Step | Command | Fails on |
|---|---|---|
| Checkout, Node, pnpm, restore pnpm store and `.turbo` caches | `actions/checkout`, `actions/setup-node`, `pnpm/action-setup`, `actions/cache` | – |
| Install | `pnpm install --frozen-lockfile` | Lockfile drift |
| Affected tasks | `pnpm turbo run lint typecheck test:unit test:prop test:contract --affected` (`FC_NUM_RUNS=100`) | Any error; coverage thresholds (§7.11) |
| Architecture | `pnpm arch:deps && pnpm arch:graph` | Boundary rules (§2.5) |
| Copy | `pnpm copy:lint` (catalogues, MDX via `content:lint` with 23's preflight, seeded templates) | Banned words, raw numbers, ungated commitment phrases, placeholders |
| Test IDs | `pnpm test:ids` | Unknown or missing test IDs for built modules (§7.2) |
| Migrations | `pnpm db:lint` (Squawk + custom rules, §6.3), immutability check (no merged migration file modified) | Unsafe DDL, naming, ledger mutations |
| Contracts | `pnpm contracts:check` (regenerate JSON Schemas, diff) | Breaking event change without a version bump (§7.5) |
| Secrets | `gitleaks git --log-opts="origin/main..HEAD"` (CLI binary, not the licensed action) | Any finding not in `.gitleaks.toml` allowlist |
| Dependencies | `pnpm audit --prod --audit-level=critical`; license allowlist check; Workers-compatibility list (no native modules, `02` ADR-0001 consequences) | Critical advisory; disallowed licence (GPL/AGPL in shipped code); denied package |

### 5.3 Main and production pipelines

```mermaid
sequenceDiagram
  autonumber
  participant GH as GitHub main
  participant BT as build-test job
  participant ST as staging job
  participant OPS as A-27 via /api/jobs
  participant F as Founder
  participant DP as deploy-production
  participant R2 as R2 backups
  participant PG as Supabase prod
  participant CF as Cloudflare prod Workers
  GH->>BT: push to main, squash commit
  BT->>BT: build once, upload .open-next artefact
  BT->>BT: supabase start, pgTAP, integration, journey suites, e2e smoke on workerd
  BT->>ST: artefact and SHA
  ST->>ST: supabase db push to staging via session pooler
  ST->>ST: secrets bulk, versions upload and deploy preview Worker
  ST->>ST: release sync preflight and apply, staging smoke
  BT->>OPS: enforcement test results, environment ci, commit SHA
  F->>DP: dispatch with SHA
  DP->>DP: gate: approver list, SHA on main, main.yml green, deploy guard clear
  DP->>R2: pre-migration backup via backup.yml
  DP->>PG: supabase db push, expand migrations only
  DP->>CF: secrets bulk, versions upload of the same artefact
  DP->>CF: release sync preflight, manifest checked by current production
  DP->>CF: versions deploy 100 percent
  DP->>CF: release sync apply, post-deploy smoke
  alt smoke or sync apply fails
    DP->>CF: wrangler rollback to previous version
  end
  DP->>DP: Sentry release finalize, GitHub release, SBOM
```

Steps that need more than the diagram:

1. **Artefact.** `build-test` uploads `.open-next/` and `apps/jobs/dist/` as one artefact named `release-<sha>` (retention 14 days; the free 500 MB artefact storage holds roughly ten of them, **[est]**). `deploy-production.yml` downloads it by SHA; if it has expired it rebuilds from the tag and re-runs `build-test` first.
2. **Migrations reach staging from `main` only** (`02` §4), run as the `migrator` login role (`30` §4.5; its password is in Doppler `preview`/`prd`, fetched by the workflow's service token, §4.3) and use the Supabase **session pooler** connection string: GitHub-hosted runners have no IPv6 and Supabase's direct connection is IPv6-only (`02` R15).
3. **Production gate (§5.4)** runs before anything touches production.
4. **Order: backup → migrate → deploy.** The schema is expanded first; the old Worker version keeps working with it (DV6); if the deploy step fails, production simply keeps the old code on the new, compatible schema.
5. **Release sync (§11.3)** runs in two phases around the traffic switch.
6. **Enforcement results.** `main.yml` posts the result of every registered control test to `POST /api/jobs/ops.record_enforcement_tests` (`25` §4.10) with `environment = ci`; the production probes (`ops.run_control_probes`) cover `environment = production`.

### 5.4 Gates the workflows enforce themselves

Because branch protection, required checks and environment reviewers may be unavailable on a free private repository (§4.4), `deploy-production.yml`'s `gate` job enforces:

| Gate | Check | On failure |
|---|---|---|
| Approver | `github.actor` is in repository variable `RELEASE_APPROVERS` (the founder) and the run was started by `workflow_dispatch` | Stop |
| Provenance | The SHA is an ancestor of `origin/main` | Stop |
| Green build | The `main.yml` run for that SHA concluded `success` (queried with `gh run list --commit <sha>`) and the artefact exists | Stop (or rebuild, step 1 above) |
| Migration safety | Every migration between the production version and the SHA is classified `expand` (or `contract` with its precondition met, §6.2) by `pnpm db:lint --classify` | Stop with the offending file |
| Deploy guard | `GET /api/jobs/platform.deploy_guard` (CI token) returns no blocking window: no pay run in `approved` or `sending`, none in `draft`, `ready` or `late` within `pay.prepare_deadline_hours` of its `send_not_before_at` (`17` §3.5), and none due within `platform.deploy_freeze_before_pay_hours`, no Ledger freeze Workflow running, no maintenance window, no open `critical` incident unless the deploy is its fix (`--incident INC-…`) | Stop with the window and its end time |
| Backup freshness | `backup.yml` (called) uploaded and verified a dump in this run | Stop |

The same checks run in `main.yml` before the staging deploy, minus the approver and deploy guard. Until GitHub Pro is adopted, merging to `main` is also policed after the fact: `main.yml` fails loudly (and Sentry alerts) if a push to `main` did not come from a merged PR whose `ci.yml` run was green.

### 5.5 Minutes budget (2,000 free Linux minutes per month on a private repository, `02` row 20)

Assumptions **[est]**: 40 merged PRs a month, 130 PR pushes, 70 of them non-draft; 15 production deploys (the founder batches merges); jobs billed per started minute.

| Workflow | Runs/month | Minutes/run | Minutes/month |
|---|---|---|---|
| `ci.yml` verify | 130 | 3 | 390 |
| `ci.yml` db | 55 | 6 | 330 |
| `ci.yml` preview | 70 | 3 | 210 |
| `ci.yml` e2e (label or route changes) | 25 | 7 | 175 |
| `main.yml` | 40 | 14 | 560 |
| `deploy-production.yml` (incl. pre-migration backup) | 15 | 6 | 90 |
| `backup.yml` nightly | 30 | 3 | 90 |
| `weekly.yml` | 4 | 20 | 80 |
| `restore-drill.yml` | 1 | 10 | 10 |
| `staging-reset.yml` | 4 | 3 | 12 |
| **Total** | | | **≈ 1,950** |

That is too close to the cap, so the levers below are part of the design, not options. With the first three applied the estimate falls to about **1,450 minutes** (73%):

1. **`preview` only on demand** (label `preview`, or the first non-draft push; not on every push): −150.
2. **`main.yml` reuses PR results.** When the merged tree equals the PR head tree that already passed `db` (squash merge of an up-to-date branch), `main.yml` skips pgTAP and integration and keeps the build and e2e smoke: −200 **[est]**.
3. **Draft by default.** Claude opens PRs as drafts and marks them ready once `pnpm check` and `pnpm test:db` pass locally: −150.
4. Caches: pnpm store, `.turbo`, Playwright browsers (`~/.cache/ms-playwright`), and Supabase images (`docker save` cache only if image pulls exceed 90 s **[verify]**).
5. `supabase start -x` with only the services tests need (Postgres, Auth, Storage, REST, Realtime off unless an integration test needs it).

`platform.check_quota_usage` (`26` §7) reads GitHub's billing API for Actions minutes and alerts at 70% (1,400); at the expected 1,450 that P3 alert fires near month-end and prompts batching merges rather than spending. The paid trigger is in §15: an Actions spending limit of $10/month (overage is $0.006/minute) rather than slowing delivery. With a $0 spending limit, GitHub stops running workflows when minutes run out, which would also stop backups; `backup.yml` therefore has a fallback (§10.2).

### 5.6 Workflow skeletons

`ci.yml` (abridged; actions pinned by SHA in the real file):

```yaml
name: ci
on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review, labeled]
    paths-ignore: ['docs/**', 'design_research/**', 'competitor_research/**', 'reports/**', 'research_notes/**']
permissions: { contents: read, pull-requests: write }
concurrency: { group: ci-${{ github.ref }}, cancel-in-progress: true }
jobs:
  verify:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@<sha>
        with: { fetch-depth: 0 }
      - uses: pnpm/action-setup@<sha>
      - uses: actions/setup-node@<sha>
        with: { node-version-file: .node-version, cache: pnpm }
      - uses: actions/cache@<sha>
        with: { path: .turbo, key: turbo-${{ hashFiles('pnpm-lock.yaml') }}-${{ github.sha }}, restore-keys: turbo-${{ hashFiles('pnpm-lock.yaml') }}- }
      - run: pnpm install --frozen-lockfile
      - run: pnpm turbo run lint typecheck test:unit test:prop test:contract --affected
        env: { FC_NUM_RUNS: '100' }
      - run: pnpm arch:deps && pnpm arch:graph && pnpm copy:lint && pnpm test:ids
      - run: pnpm db:lint && pnpm contracts:check
      - run: ./tooling/ops/gitleaks.sh origin/${{ github.base_ref }}
  db:
    if: github.event.pull_request.draft == false
    needs: verify
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@<sha>
      # setup as above
      - run: pnpm exec supabase start -x studio,imgproxy,edge-runtime,logflare,vector,realtime
      - run: pnpm test:db
      - run: pnpm seed --profile=minimal && pnpm turbo run test:int --affected
      - run: pnpm db:types && git diff --exit-code packages/db/src/database.types.ts
```

`deploy-production.yml` (gate job, abridged):

```yaml
name: deploy-production
on:
  workflow_dispatch:
    inputs:
      sha: { description: 'Commit on main to release', required: true }
      incident: { description: 'INC-xxxxxx if this deploy fixes an open critical incident', required: false }
permissions: { contents: write, actions: read }
concurrency: { group: production, cancel-in-progress: false }
jobs:
  gate:
    runs-on: ubuntu-latest
    steps:
      - run: test "${{ contains(vars.RELEASE_APPROVERS, github.actor) }}" = "true"
      - uses: actions/checkout@<sha>
        with: { fetch-depth: 0 }
      - run: git merge-base --is-ancestor ${{ inputs.sha }} origin/main
      - run: gh run list --workflow main.yml --commit ${{ inputs.sha }} --json conclusion -q '.[0].conclusion' | grep -qx success
        env: { GH_TOKEN: '${{ github.token }}' }
      - run: pnpm --filter @pantheons/release deploy-guard --env production --incident "${{ inputs.incident }}"
        env: { CI_JOB_TOKEN: '${{ secrets.CI_JOB_TOKEN_PRD }}' }
  backup:
    needs: gate
    uses: ./.github/workflows/backup.yml
    secrets: inherit
  # migrate → deploy → verify jobs follow §5.3
```

### 5.7 Supply chain

| Control | Implementation | Target (`01` §3.1) |
|---|---|---|
| Lockfile pinned | `pnpm install --frozen-lockfile` everywhere; `packageManager` pinned; Renovate-style grouping via Dependabot `groups` | – |
| Vulnerability alerts | Dependabot alerts and security updates (free on private repositories); `pnpm audit --prod` in `verify`; weekly full audit in `weekly.yml` | Critical ≤ 72 h, high ≤ 14 days, tracked as issues labelled `security` |
| Secret scanning | gitleaks in `verify` and as a pre-commit hook (`lefthook`); full-history scan weekly | 0 secrets in the repository |
| SBOM | CycloneDX SBOM generated per production release (Syft via `anchore/sbom-action`), attached to the GitHub release and uploaded to R2 `pantheons-artifacts/sbom/<sha>.cdx.json`; 26's security pack includes it for L-20 (§17 R-6) | SBOM per release, downloadable from L-20 |
| Actions hygiene | Third-party actions pinned by full SHA; `permissions` minimal; no `pull_request_target`; OIDC not needed (no cloud IAM) | – |
| Runtime compatibility | A denylist of packages that need native modules or the filesystem (Workers runtime, ADR-0001); new runtime dependencies need a line in the PR description saying why | – |
| Licences | Allowlist (MIT, Apache-2.0, BSD, ISC, MPL-2.0 for unmodified use); copyleft licences fail `verify` for shipped code | – |

---

## 6. Database migrations and RLS testing

### 6.1 Workflow

```mermaid
flowchart LR
  A["pnpm db:new schema_desc<br/>header block filled"] --> B["write DDL, RLS, policies,<br/>triggers, PII comments, grants"]
  B --> C["pnpm db:reset<br/>local apply from zero"]
  C --> D["pgTAP tests for the table<br/>generated skeleton, then edited"]
  D --> E["pnpm db:types<br/>commit generated types"]
  E --> F["PR · verify: db:lint<br/>PR · db: apply from zero, pgTAP, integration"]
  F --> G["merge · main.yml<br/>supabase db push to staging"]
  G --> H["deploy-production<br/>backup, classify, push to prod"]
```

### 6.2 Rules

| Rule | Detail |
|---|---|
| Location and name | `supabase/migrations/YYYYMMDDHHMMSS_<schema>_<description>.sql` (`00` §6), created with `pnpm db:new` |
| One owner | A migration touches objects of the schema in its file name only, plus grants on its own objects. Kernel functions, `app.*` helpers and cross-schema grants live in `platform`, `standing` or `iam` migrations |
| Header | Every file starts with a header the linter parses: `-- module: pay` · `-- class: expand | contract | data | reference` · `-- contract-after: <release sha>` (contract only) · `-- forward-fix: <one sentence>` (there are no down migrations; `01` §3.7 "reversible where possible" means a written forward fix) |
| Immutable once merged | CI fails if a migration already on `main` is modified or deleted |
| Monotonic | A new migration's timestamp must sort after every migration on `main`; a branch that falls behind renames its file before merge (no `--include-all` out-of-order applies) |
| Expand | New tables, new nullable columns or columns with defaults, new indexes, new functions, new policies, new check constraints added `not valid` then validated in a later `expand` file. The previous Worker version must keep working |
| Contract | Drops, renames by copy-and-drop, `set not null` after backfill, removal of old policies. Allowed only when the header's `contract-after` release has been in production for at least `platform.contract_min_days` (7) and the code search shows no reader. The production gate (§5.4) checks the release history |
| Data | Backfills of **mutable** tables only, idempotent, batched, at most 10,000 rows per migration; larger backfills are a manually triggered job (`TriggerJobManually`, audited) |
| Reference | Seeded reference data that production needs (roles and permissions, reason codes, chart of accounts, level ladder, forbidden T&S inputs, contact routes): insert-or-update by natural key, never delete (retire with a status) |
| Ledgers | On append-only tables (`00` §8.1): only `add column` (nullable or with default), new indexes, new tables. Never `update`, `delete`, `truncate`, `drop column`, type changes or grants of `UPDATE`/`DELETE`/`TRUNCATE` to any role (CLAUDE.md principle 2, `02` §5). Corrections are new rows written by commands, never by migrations |
| Privileges | No grant to `service_role`; `anon` grants only together with a `__select__public` policy |
| Concurrency | At current sizes plain `create index` is acceptable. When a table exceeds 1 M rows, indexes on it move to a separate migration created `concurrently`, which the pipeline runs outside a transaction **[verify Supabase CLI transaction handling at bootstrap]** |

Column and constraint lifecycle under expand-then-contract:

```mermaid
stateDiagram-v2
  [*] --> expanded : expand migration adds nullable column or new table
  expanded --> dual_written : release N writes old and new
  dual_written --> backfilled : data migration or manual job fills history
  backfilled --> enforced : expand migration validates constraint, sets default
  enforced --> switched : release N plus 1 reads new only
  switched --> contracted : contract migration after contract_min_days and no readers
  contracted --> [*]
  expanded --> abandoned : feature dropped before use
  abandoned --> contracted : contract migration
  note right of dual_written
    Append-only ledgers stop at enforced or switched:
    columns are never dropped from a ledger
  end note
```

### 6.3 Migration lint (`pnpm db:lint`)

Squawk runs with these rules on (others off): `adding-field-with-default` (volatile defaults), `adding-not-nullable-field`, `adding-foreign-key-constraint` (must be `not valid` on large tables), `ban-drop-column` and `ban-drop-table` (allowed only when `class: contract`), `changing-column-type`, `renaming-column`, `renaming-table`, `disallowed-unique-constraint`, `constraint-missing-not-valid`, `ban-drop-database`, `transaction-nesting`. Rules that contradict `00` (for example Squawk's preference against `char(n)`, which `00` §6 uses for SHA-256 and currency codes) are off.

Custom rules (TypeScript over the Postgres parser output; IDs stable):

| Rule | Check |
|---|---|
| `MIG-NAME` | File name pattern; schema in the name matches the objects created |
| `MIG-HEADER` | Header present and valid; `class` consistent with statements (a `drop` needs `contract`) |
| `MIG-RLS` | Every `create table` in the file is followed in the same file by `enable row level security`, `force row level security` and at least one `create policy` |
| `MIG-POLICY-NAME` | Policies named `<table>__<command>__<audience>` (`00` §5.4) |
| `MIG-APPEND-ONLY` | Tables declared append-only (comment `class:append_only`) have the `forbid_mutation` trigger; no statement in any later migration updates, deletes, truncates, drops columns of or grants mutation on them |
| `MIG-TYPES` | No `float`, `real`, `double precision`, `money`, `numeric` money columns (`*_minor` must be `bigint`), `timestamp without time zone`, `create type … as enum` (`00` §6, §7) |
| `MIG-PK` | `id uuid primary key default app.uuid_v7()` on every table |
| `MIG-DEFINER` | `security definer` functions declare `set search_path = ''` |
| `MIG-PII` | Columns of tables tagged as holding personal data carry a `pii:`/`tenant:`/`public` comment (`00` §14) |
| `MIG-TENANT` | A table with `lab_org_id` exposes `unique (lab_org_id, id)` or references its parent with a composite key (`00` §4) |
| `MIG-NO-SERVICE-ROLE` | No grants to `service_role` |

### 6.4 pgTAP: catalogue tests (whole database)

`supabase/tests/database/_catalogue/*.test.sql` query `pg_catalog` and fail on any violation anywhere, so a table added without the right controls fails even if its author wrote no test. These tests satisfy `00` §5.4's CI checks and `01` §3.1.

| Test ID | Asserts |
|---|---|
| `platform.catalogue.rls_enabled_and_forced` | `relrowsecurity` and `relforcerowsecurity` are true for every table in the 17 module schemas and `app` |
| `platform.catalogue.select_policy_exists` | Every table has at least one `SELECT` policy |
| `platform.catalogue.policy_helpers_wrapped` | Policy expressions call `app.*` helpers and `auth.uid()` only inside `(select …)` (`00` §5.3) |
| `platform.append_only_tables_reject_update_delete` (26 PLT-2, written `plt_append_only_tables_reject_update_delete` in `26`) | For every table with a `*__append_only` trigger: no `UPDATE` or `DELETE` policy exists; no role holds `UPDATE`, `DELETE` or `TRUNCATE`; an update and a delete attempted as each of `authenticated`, every `writer_*`, `app_system` and `service_role` fail |
| `platform.catalogue.definer_search_path_pinned` | Every `security definer` function has `proconfig` containing `search_path=` |
| `platform.catalogue.pii_tags_complete` | Every column of a tagged table has a classification comment |
| `platform.catalogue.no_forbidden_types` | No `float`/`money`/enum types in module schemas |
| `platform.catalogue.writer_roles_scoped` | `writer_<schema>` has privileges only on its schema's tables and `EXECUTE` on the kernel functions (`00` §5.2) |
| `platform.catalogue.storage_policies_prefix_checked` | Every `storage.objects` policy uses the prefix helpers (`00` §4 storage paths) |

### 6.5 pgTAP: per-table behaviour tests

`supabase/tests/database/000_setup.sql` is applied **without** a wrapping transaction so it persists for the run; it creates the `tests` schema (never present in staging or production):

| Helper | Does |
|---|---|
| `tests.make_tenant(name text) → uuid` | A lab org with one member per lab role; returns `lab_org_id`; `tests.lab_admin(lab_org_id)` returns its admin user |
| `tests.make_practitioner(level text default 'practitioner') → uuid` | `auth.users`, `iam.users`, `profile.practitioners` rows with canary PII |
| `tests.make_staff(roles text[], client_scope uuid[] default null, field_scope uuid[] default null) → uuid` | Staff user with an expiring grant |
| `tests.act_as_practitioner(practitioner_id)` / `tests.act_as_lab(user_id, lab_org_id)` / `tests.act_as_staff(user_id)` | `set local role authenticated` and `set_config('request.jwt.claims', …, true)` with `actor_kind`, `user_id`, `practitioner_id`, `session_id` (`00` §5.1) |
| `tests.act_as_anon()` / `tests.act_as_writer(schema)` / `tests.act_as_system()` / `tests.act_as_retention()` / `tests.reset_actor()` | Role switches matching `00` §5.2 |
| `tests.assert_cross_tenant_denied(tbl regclass, own_lab uuid, foreign_lab uuid)` | As a full-permission member of the foreign tenant: `select` returns 0 rows of the own tenant; `insert` with the own tenant's `lab_org_id` raises; same for a staff user whose grant scope excludes the tenant. Emits the assertions `30` §5.3 names, in canonical form: `sec.cross_tenant_select_<schema>_<table>` and `sec.cross_tenant_write_<schema>_<table>` |
| `tests.seed_isolation_world()` | The fixture `30` §5.3 specifies: tenants `lab_a` and `lab_b`, one practitioner placed on each, one placed on both, staff with grants on `lab_a` only |
| `tests.assert_append_only(tbl regclass)` | Update and delete fail for every role with `APPEND_ONLY_VIOLATION` or a privilege error |

Per-table file `supabase/tests/database/<schema>/<table>.test.sql`, generated by `pnpm gen:rls-test <schema>.<table>` from the module document's §6.2 policy table and then edited:

```sql
begin;
select plan(9);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
-- module fixture helper (supabase/tests/database/pay/_fixtures.sql, loaded by 000_setup.sql)
-- inserts a statement with every required column through writer_pay, as publication would
select tests.pay_make_statement(:'prc_1') as stm_1 \gset

select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from pay.statements), 1, 'pay.rls.statements_owner_reads_own');
select tests.act_as_practitioner(:'prc_2');
select is((select count(*)::int from pay.statements), 0, 'pay.rls.statements_other_practitioner_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from pay.statements), 0, 'pay.rls.statements_lab_denied');
select tests.act_as_staff(tests.make_staff(array['finance_preparer']));
select is((select count(*)::int from pay.statements), 1, 'pay.rls.statements_staff_with_grant_reads');
select tests.act_as_staff(tests.make_staff(array['support_agent']));
select is((select count(*)::int from pay.statements), 0, 'pay.rls.statements_staff_without_grant_denied');
select tests.act_as_anon();
select throws_ok($$ select * from pay.statements $$, '42501', null, 'pay.rls.statements_anon_denied');
select tests.reset_actor();
select tests.assert_append_only('pay.statements');            -- emits 3 assertions, part of pay.append_only_all_roles (PAY-I1)
select * from finish();
rollback;
```

Coverage rules, checked by `pnpm test:rls-coverage` (part of `test:ids`) against the live catalogue of the CI database:

1. Every table has a per-table file.
2. Every table with `lab_org_id` calls `tests.assert_cross_tenant_denied` (`01` §3.1 "every tenant table has a foreign-tenant-cannot-read test", C16; `30` §5.3 "a table with `lab_org_id` and no generated test fails the RLS linter"). The rest of `30` §5.3's suite (`sec_cross_tenant_storage_prefix`, `sec_cross_tenant_api_404`, `sec_lab_read_models_pseudonymous`, `sec_pseudonym_not_correlatable`, `sec_no_cached_authenticated_routes`, `sec_webhook_tenant_routing`, …) runs at L5 and L7 with the same IDs.
3. Every append-only table calls `tests.assert_append_only` (`00` §8.2 item 5).
4. Every policy in `pg_policies` is exercised by at least one assertion whose description names its audience (`owner`, `tenant`, `staff`, `public`, `writer`, `system`).
5. Storage: every bucket has a file under `supabase/tests/database/storage/` testing read and write by prefix for owner, foreign tenant and anon.

### 6.6 Generated types and drift

`pnpm db:types` writes `packages/db/src/database.types.ts` from the local database. CI regenerates it in the `db` job and fails on any diff, so the types always match the migrations. Typed rows are the row types of `postgres.js` helpers (the Data API exposes no schema, `30` §4.6, so browsers never query tables); zod schemas in `contracts` remain the source of truth at module boundaries.

### 6.7 Data fixes in production

There are no ad-hoc SQL fixes. A wrong value in a mutable table is corrected by a command (with a DR if consequential) or by a `data` migration reviewed like code. A wrong ledger row is corrected only by the module's correction command (`corrects_id`, `reverses_dr_id`). Superuser access is break-glass only, with the procedure of `30` §4.9 (RB-13 in §13).

---

## 7. Test strategy

### 7.1 The pyramid

```mermaid
flowchart TB
  L8["L8 Production probes and synthetics<br/>25 control probes · Better Stack · post-deploy smoke"]
  L7["L7 End-to-end · Playwright<br/>smoke per surface · JS-off · axe · canary scan · journeys"]
  L6["L6 Worker runtime · vitest-pool-workers<br/>relay, queue retry, Workflow step idempotency"]
  L5["L5 Integration · real Postgres<br/>commands, queries, subscribers, jobs through db.withActor"]
  L4["L4 Database · pgTAP<br/>catalogue rules, RLS per table, triggers, kernel functions"]
  L3["L3 Contract · between modules<br/>queries, events, kernel commands, schema compatibility, privacy"]
  L2["L2 Property-based · fast-check<br/>money, ledgers, chains, suppression, clocks, Work log"]
  L1["L1 Unit · domain code<br/>state machines, policies, value objects"]
  L0["L0 Static<br/>types, lint, architecture, copy, migration lint, secrets"]
  L8 --- L7
  L7 --- L6
  L6 --- L5
  L5 --- L4
  L4 --- L3
  L3 --- L2
  L2 --- L1
  L1 --- L0
```

| Layer | Tool | Location | Runs on | Budget | Owns |
|---|---|---|---|---|---|
| L0 Static | tsc, ESLint, dependency-cruiser, manifest checks, copy lint, Squawk + custom, gitleaks | repo-wide | every PR (`verify`) | < 2 min affected | Boundaries, naming, copy rules, migration safety |
| L1 Unit | Vitest (node) | `modules/*/test/unit/*.test.ts`, `packages/*/test` | every PR | thousands of tests, < 60 s | Domain rules, state machines, guards that return precondition errors |
| L2 Property | Vitest + fast-check | `modules/*/test/property/*.prop.test.ts` | PR at 100 runs; `weekly.yml` at 10,000 runs | < 60 s on PR | Algebraic invariants (§7.4) |
| L3 Contract | Vitest + `@pantheons/testing` harness | `modules/*/test/contract/*.contract.test.ts`; `packages/contracts/schemas` | every PR | < 60 s | Module-to-module agreements (§7.5) |
| L4 Database | pgTAP via `supabase test db` | `supabase/tests/database/**` | non-draft PRs that touch DB; `main` | < 2 min | RLS, append-only, constraints, triggers, kernel functions (§6.4–6.5) |
| L5 Integration | Vitest + local Supabase | `modules/*/test/integration/*.int.test.ts` | non-draft PRs that touch DB or modules; `main` | < 3 min affected | Commands end to end inside Postgres, outbox, receipts, DRs, clocks (§7.6) |
| L6 Worker runtime | `@cloudflare/vitest-pool-workers` (Miniflare) | `apps/jobs/test` | PRs touching `apps/jobs` or `platform/src/worker`; `main` | < 1 min | Cron, queue and Workflow semantics (§7.7) |
| L7 E2E | Playwright | `apps/e2e` | `main` (smoke), labelled PRs, `weekly.yml` (full) | smoke < 4 min | User-visible promises (§7.9) |
| L8 Probes | 25's `ops.run_control_probes`, Better Stack, post-deploy smoke | production | continuous | – | Controls exist in the running system (§7.10) |

### 7.2 Test IDs and the registry

Module documents name tests in their §1.3 and §10.1 tables, and 25 stores the same strings in `ops.enforcement_controls.test_name` ("same string as the test in the repo"). The registry makes that true mechanically.

| Rule | Detail |
|---|---|
| Canonical form | `<owner>.<segment>[.<segment>…]`, lower-case snake segments, regex `^(iam|profile|vetting|labs|staffing|work|quality|pay|standing|record|ledger|delivery|comms|content|support|ops|platform|sec|e2e)(\.[a-z0-9_]+)+$`. Owners are the 17 module schemas plus two cross-cutting owners: `sec` (the security suites of `30`, e.g. §5.3) and `e2e` (the journey suites of `32` §12.3). Example: `pay.c5.no_negative_without_fraud_finding` |
| Legacy spelling | Modules 10, 11, 12, 13, 15 and 26, and `30`, wrote IDs as `<code>_<rest>` (`plt_outbox_atomic_with_state`, `prf_c4_unverifiable_requires_human`, `vet_…`, `labs_…`, `wrk_…`, `iam_…`, `sec_…`). The registry normalises the prefix (`plt_`→`platform.`, `prf_`→`profile.`, `vet_`→`vetting.`, `labs_`→`labs.`, `wrk_`→`work.`, `iam_`→`iam.`, `sec_`→`sec.`) and reports a rename warning; code and `ops.enforcement_controls` use the canonical form only (§16 OBS-C1) |
| Carrying the ID | Vitest: the test or `describe` title starts with the ID (`test('pay.c5.no_negative_without_fraud_finding', …)`); several cases may share one ID. pgTAP: the assertion description starts with the ID, optionally followed by `: detail`. Playwright: the title starts with the ID; commitment controls also carry the tag `@control` |
| Collection | `pnpm test:ids` reads the ID columns of every module document (`docs/architecture/1*.md`, `2*.md`), the test tables of `30` and `32` §12.3, this document's catalogue and drill tests, `vitest list --json`, pgTAP descriptions and `playwright test --list` |
| Errors | An ID named in a document whose module is marked built (`manifest.status = 'built'`) or whose command exists in a manifest, with no test carrying it; two tests in different modules claiming one control (§16 OBS-C2); an ID that does not match the canonical regex in code |
| Warnings | Test IDs in code with no document row (docs drift); legacy spellings in documents |
| Output | `test-ids.json` (ID → layer, file, module, commitment) uploaded as a CI artefact; it is also what the A-27 reporter uses |

**Reporting to A-27 (`25` §4.10).** `main.yml`'s `report` job merges Vitest JSON, pgTAP TAP and Playwright JSON into `{test_id, outcome}` rows, asks production for the registered control test names (`GET /api/jobs/ops.list_enforcement_tests`, CI token), and posts one result per registered name to `POST /api/jobs/ops.record_enforcement_tests` with `environment = ci`, `run_kind = ci`, the commit SHA and the run URL. A registered name that did not run is posted as `error`, never omitted, so a deleted test revokes claimability instead of hiding (`25` auto-revoke on fail).

### 7.3 Unit tests and state machines

1. **Domain only.** L1 tests import `src/domain/**` and nothing with I/O. Time comes from an injected `Clock`, randomness from a seeded PRNG (`pantheons/no-clock-in-domain`).
2. **Transition tables are tested exhaustively.** Each stateful entity exports `transitions` (from the module document's §3 table). A shared helper `assertStateMachine(machine)` checks: every listed transition is accepted when its guard holds; every other `(state, command)` pair returns `CONFLICT` with `INVALID_TRANSITION`; terminal states have no outgoing transitions. An integration test per module (`<schema>.state_values_match_schema`) compares `machine.states` with the `status` check constraint read from the catalogue, so the diagram, the code and the schema cannot drift (`00` §15).
3. **Guards return precondition errors with the documented codes** (`00` §11), for example `STAFFING.WIND_DOWN_UNAVAILABLE`, `PAY.NEGATIVE_ADJUSTMENT_REQUIRES_FRAUD_FINDING`; the error-code list in each module manifest is checked against the codes the tests assert.
4. **Parameters are read, never literal.** Tests run with a parameter fixture (`withParameters({ 'C4.appeal_sla_business_days': 10 })`); a domain function that compiles a numeric literal where a parameter exists is caught by the per-module lint the documents name (e.g. `ledger.no_literal_thresholds`).

### 7.4 Property-based tests

fast-check properties run in L2 for pure functions and, as **model-based tests**, in L5 against Postgres for the ledgers. Every failure prints `seed` and `path`; the pair is added to `test/property/regressions.json` and replayed on every run thereafter.

| Property ID (module document ID where one exists) | Property |
|---|---|
| `pay.money.hourly_amount_rounds_half_up` (new) | For all `rate_minor ≥ 0`, `seconds ≥ 0`: amount = `(rate × seconds + 1800) / 3600` in bigint; a total equals the sum of rounded lines; no float appears (`00` §7.1) |
| `pay.journal.entry_balanced_per_currency`, `pay.journal.balance_projection_matches_postings`, `pay.journal.practitioner_liability_never_negative`, `pay.journal.subledger_equals_line_states`, `pay.line.status_is_fold_of_events`, `pay.journal.reversal_mirrors_entry`, `pay.payout.failure_carries_forward` (PAY-I2–I6, I16) | Model-based: random sequences of `AccrueWorkTime`, `AcceptLines`, `ApproveHold`, `ReleaseHold`, `SupersedePayLine`, `PreparePayRun`, `ApprovePayRun`, `ApplyPayoutResult(paid | failed | returned)` run against both the real `pay` commands and a pure model; after every step the invariants hold and real balances equal model balances (diagram below) |
| `pay.c2.never_below_promised_amount` (PAY-I20) | `CalculateWindDown` is deterministic, and the accrued amount ≥ the amount stated in the notice for all valid inputs |
| `pay.payout.crash_after_call_does_not_duplicate` (PAY-I15) | For any interleaving of "provider call succeeded, crash before commit" and retries, at most one live attempt per item moves money |
| `pay.c6.statement_rederivation_matches` (PAY-I21) | Any statement's `document_sha256` re-derives from its lines under any line ordering |
| `standing.dr_chain_verifies` (STD-2) | Any sequence of DR inserts across day boundaries verifies; any single-byte change to any row or a reordering fails verification; erasing a companion text row leaves the chain verifiable (`00` §8.4) |
| `ledger.complementary_suppression_blocks_differencing` (LED-7), `ledger.public_figures_never_below_min_n`, `ledger.lab_figures_never_below_min_n` (LED-6) | For random breakdowns, nested periods and tenant shares: no published cell has `1 ≤ n < k`, and no remainder derivable from published additive cells (siblings, parent minus children, public minus one tenant) has `1 ≤ n < k` (`20` §4.3 rules 1–7) |
| `ledger.freeze_replay_matches_hash` (LED-4), `quality.c6.agreement_run_is_reproducible` (Q-INV-6) | Recomputing from the same inputs, method version and seed yields identical bytes |
| `staffing.placement_rate_never_decreases` (X1) | No sequence of staffing commands lowers a locked rate, currency, unit or notice days |
| `work.i7_client_clock_cannot_inflate` (`wrk_i7_…`, I7) | For random client clock skews, offline gaps and late deliveries, counted time ≤ server-observed span + `work.clock_skew_tolerance_seconds`, and intervals never overlap |
| `platform.business_days_monotonic` (new) | For any calendar and start instant, `addBusinessDays(n + 1) > addBusinessDays(n)`, never lands on a holiday, and fails closed when a year's holidays are missing (PLT-12) |
| `platform.typed_id_round_trip` (new) | For all UUIDs: `parseTypedId(formatTypedId(prefix, uuid)) = uuid`; case-insensitive input (`00` §3.2–3.3) |
| `platform.idempotency_key_reuse_rejected` (PLT-24) | For any two distinct requests with one key, the second never executes |

Model-based ledger test (one run):

```mermaid
flowchart LR
  GEN["fast-check generates<br/>a command sequence<br/>and parameter values"] --> STEP{"next command"}
  STEP --> REAL["run real pay command<br/>in Postgres as actor"]
  STEP --> MODEL["apply to pure model<br/>balances, line states"]
  REAL --> CMP{"invariants hold and<br/>real equals model?"}
  MODEL --> CMP
  CMP -->|"yes"| STEP
  CMP -->|"no"| SHRINK["shrink to minimal sequence<br/>print seed and path"]
  SHRINK --> REG["add to regressions.json"]
```

Each model-based run uses fresh practitioner and cycle IDs, so runs never interfere and nothing has to be truncated (append-only tables cannot be). PR runs: 25 sequences of up to 30 commands; weekly: 1,000 sequences of up to 200.

### 7.5 Contract tests between modules

The module boundary is the contract package (§2.4); contract tests prove both sides keep to it.

```mermaid
sequenceDiagram
  autonumber
  participant CON as contracts/pay
  participant PRV as pay provider tests
  participant CNS as iam consumer tests
  participant SCH as JSON Schema snapshots
  CON->>PRV: GetPayOwed output schema
  PRV->>PRV: run real query on seeded data, parse output with schema
  CON->>CNS: arbitraries generated from the same schema
  CNS->>CNS: run iam guard with a fake GetPayOwed returning each arbitrary
  CNS->>CNS: assert fail closed on unknown and positive owed
  CON->>SCH: generate JSON Schema per event version
  SCH->>SCH: diff with committed snapshot, classify breaking or additive
```

| Contract | Provider side (in the producing module) | Consumer side (in each consuming module) |
|---|---|---|
| Queries | `verifyQueryContract(descriptor, cases)`: the real query, on seeded data, returns values that parse with the output schema; documented error codes are the only errors | `fakeQuery(descriptor, arbitrary)`: the consumer's logic handles every schema-valid output, including `unknown`/unavailable variants, and fails closed where AP11 says so |
| Events | Every command test asserts each emitted event parses with the published schema at the declared version and has `pii` of `none` or `pseudonymous` (PLT-5) | `deliverTwice(handler, sampleEvent)`: the subscriber produces one effect for two deliveries (PLT-3); `deliverOutOfOrder` for `ordered: true` consumers (PLT-4) |
| Kernel commands | 18 and 26 test `RecordDecision`, `ImposeRestriction`, `AppendOutbox`, clock commands etc. against their schemas and guards | Every consequential command: the generic integration test in §7.6 |
| Schema compatibility | `pnpm contracts:check` regenerates `packages/contracts/schemas/events/<type>.v<n>.json` (zod's JSON Schema output) and diffs against the committed files. Removing or renaming a field, narrowing a type, or making a field required is **breaking**: allowed only as a new `v<n+1>` file while the old version stays published for one release (`00` §9.1) | Consumers declare the versions they read; `arch:graph` fails if a consumer reads a version no longer published |
| Read-model privacy (X10) | Lab-facing and public query output schemas are scanned: no field whose zod metadata says `pii:direct`, no names `email`, `name`, `country`, `photo`, per-person time fields (D-07) | Integration test `<schema>.lab_read_models_have_no_direct_identifiers` per module with lab queries: runs each lab-facing query on the `preview` seed and fails if any response contains a canary token (§3.5) |
| Lab API (v1) | OpenAPI document generated from the zod route schemas, snapshotted and diffed like events | – |
| Event registry (`35` R-031, ADR-0022) | `31` §3 is the canonical event registry; in code it is the union of each module's `events.ts` (a zod schema per version), and `pnpm events:catalogue` regenerates `31` §3 and the "Publishes"/"Consumes" lines of `03` §3 from code. CI `events_schema_matches_producer` fails when a module emits an event outside its registered schema; in a name mismatch the producer's name wins | CI `events_subscribers_resolve` fails when a `subscribers.ts` entry names an event type or version that no producer registry contains. The consumer's subscriber registry is normative and producers' "Consumers" columns are informational (R-032); CI `events_consumer_columns_match` warns on documentation drift |
| Journey hand-offs (`32` Q-32-1) | – | One generated test per row of `32` §3.12, §4.11 and the fan-out tables: the named consumer has a registered subscriber for the event type and version, and every payload field the handler reads exists in the producer's schema. Test IDs `e2e.handoff_<nn>`; runs in `verify` from `subscribers.ts` registrations, no database |

### 7.6 Integration tests against real Postgres

Harness (`@pantheons/testing/db`): connects to the local Supabase Postgres, builds actors with `actorFor(persona)`, runs commands through the same `db.withActor` and `asWriter` path as production (`00` §5.2), with fakes for every external port.

Isolation: each test creates its own tenant, practitioners and staff through fixtures with fresh IDs; nothing is truncated between tests (append-only tables forbid it), and the database is rebuilt from migrations once per CI job. Tests in one file run serially; files run in parallel workers.

Generic tests every module gets for free (generated from the manifest; IDs per module):

| Test ID | Asserts |
|---|---|
| `<schema>.consequential_commands_write_dr` (e.g. 17's `pay.consequential_commands_write_dr`) | Each `consequential: true` command, on success, writes exactly one Decision Record in its transaction, with a reason code of the declared family, and its outbox events carry that `decision_record_id` (`01` §3.2 decision coverage 100%) |
| `<schema>.commands_emit_declared_events_only` | Events written to the outbox by a command are a subset of the manifest's `publishes` |
| `platform.outbox_atomic_with_state` (PLT-1) | A command that throws after writing state leaves neither state nor outbox rows |
| `<schema>.state_values_match_schema` | §7.3 item 2 |
| `<schema>.writer_cannot_touch_other_schemas` | A module's writer role cannot write another schema's tables (B6, `01` §3.7 "0 cross-schema writes") |
| `<schema>.idempotent_commands_replay_safe` | Commands with an `idempotencyKey` return the stored result on replay and never execute twice |
| `<schema>.subscribers_idempotent` | Every subscriber via `deliverTwice` against Postgres receipts |

Module-specific integration tests are the invariant tests in each module document's §10.1 whose "Enforced by" names the database or a command guard.

### 7.7 Jobs and Worker runtime

| Test | Layer | Asserts |
|---|---|---|
| `platform.dispatcher_no_double_run` (PLT-6) | L5 | Two overlapping ticks and a manual trigger for one slot produce one `succeeded` run and `skipped` rows |
| `platform.relay_preserves_events_on_send_failure` (new) | L5 + fake `EventBus` | A failed `sendBatch` leaves `outbox_pending` rows with backoff; nothing is lost |
| `platform.ordering_guard_defers_out_of_order` (PLT-4) | L5 | As named in 26 |
| `platform.redelivery_is_noop`, `platform.concurrent_delivery_single_effect` (PLT-3) | L5 | Two deliveries race; one effect |
| `jobs.queue_retry_backoff_and_dlq` (new, app test) | L6 | Queue consumer retries with `min(30 × 2^attempts, 3600)` s and routes to the DLQ after `platform.consumer_max_attempts` |
| `jobs.workflow_step_keys_deterministic` (new, app test) | L6 | Re-running a Workflow instance re-uses step keys, so `/api/jobs/<job>/<step>` is never called twice with different keys |
| `jobs.cron_tick_runs_relay_then_dispatch_then_heartbeat` (new, app test) | L6 | Order and the "withhold heartbeat when relay lag > threshold" rule (`26` §4.4 step 5) |

### 7.8 Provider adapters

1. **Recorded contract tests (every PR when the adapter changes).** Each adapter is tested against recorded provider responses and webhook payloads stored in `packages/adapters/test/recordings/<provider>/` (Stripe test-mode events, Didit sandbox results, Resend events, Better Stack incident webhooks, Wise sandbox transfers). Signature verification is tested with real signing secrets from the sandbox (stored only in Doppler `ci`) and with tampered bodies.
2. **Sandbox tests (weekly).** `weekly.yml` runs `@sandbox` tests against Stripe test mode, Didit sandbox and Wise sandbox to catch API drift; failures open an issue, not a page.
3. **Fakes are verified against the same contract suite** as the real adapters, so a fake cannot drift from the behaviour the tests assume.

### 7.9 End-to-end tests (Playwright)

Run against the OpenNext build in workerd (`opennextjs-cloudflare preview`) with the local Supabase and the `e2e` seed, in CI and locally; the staging smoke runs a subset against `staging-*.pantheonsai.com` behind a Cloudflare Access service token.

| Project | Browsers | Runs | What it proves |
|---|---|---|---|
| `smoke` | Chromium | `main`, labelled PRs | Each MVP surface loads for its persona; one golden action per surface (apply, open and submit a brief, review, approve a pay run as two staff, publish a Standard release, accept a delivery) |
| `js-off` | Chromium, `javaScriptEnabled: false` | `main` (MVP read pages), weekly (all MVP pages and forms) | `01` §3.5 "every MVP read page renders its facts; every MVP form posts without JS" (AP8) |
| `a11y` | Chromium | with `smoke` | `@axe-core/playwright` with WCAG 2.0/2.1/2.2 A and AA tags on every visited page: 0 violations (`01` §3.7) |
| `privacy` | Chromium | with `smoke` | On every `labs.` page the HTML and every response body contain no canary token (X10, C15); on `/w/*` every network request goes to our hosts only (`platform.csp_blocks_third_party_on_workspace`, PLT-20, C9); no analytics request before consent (`platform.analytics_requires_consent`) |
| `resilience` | Chromium | weekly | Workspace autosave with `context.setOffline(true)` mid-answer, reload, recovery from the IndexedDB mirror: 0 lost verdicts, ≤ 1 field lost (`01` §3.4); Work log time does not count while offline beyond the heartbeat timeout |
| `journeys` | Chromium | weekly and before releases that touch them | One browser walk-through per journey of `32` (practitioner lifecycle, lab lifecycle, money flow, Good Standing, wind-down, deletion and export, pay-run incident) on the screens a person sees |
| `cross-browser` | Firefox, WebKit | weekly | `smoke` and `js-off` |

**Journey suites (`32` §12.3).** `e2e.j1_practitioner_lifecycle`, `e2e.j2_lab_lifecycle`, `e2e.j3_money_flow`, `e2e.j4_good_standing`, `e2e.j5_wind_down`, `e2e.j6_deletion_export` and `e2e.j7_pay_run_incident` run below the browser, in `apps/web/test/journeys/` (the composition root is the only package allowed to load every module) on the L5 harness: commands are called as the personas, the outbox is drained synchronously after each step (`drainOutbox()` runs the relay and every subscriber in-process with receipts), providers are fakes with injected faults, and each suite asserts the per-step facts `32` lists (hand-offs fired once, DR counts, journal balanced after each step, statement before payout, no duplicate transfer). They run on every `main` build (about 2 minutes **[est]**) and are the cheapest proof that modules still compose; the browser `journeys` project above runs weekly.

Authentication in e2e: personas sign in once per run through Supabase's admin `generateLink` (local service key) and reuse stored `storageState`; staff personas complete TOTP with their seeded secret. Tests never sleep: they wait for visible state, and pages expose stable `data-testid`s only where roles and labels are not enough.

### 7.10 Invariant and commitment-control tests

1. **Every** row of every module document's §1.3 ("Test name") and §10.1 ("Test name") is a test with that ID at the layer its "Enforced by" column implies: `DB …` → pgTAP or integration; `Domain …` → unit, plus integration when the guard reads data; `job …` → integration of the job; `lint`/`module-graph` → architecture test in `tooling/arch`; UI behaviour (`gate fails closed to pre-live`) → integration of the render function plus one e2e assertion.
2. Cross-module invariants X1–X13 (`03` §7) are owned by the module named there; the other module named in "Enforced at" contributes a contract test.
3. **Production probes.** Controls with `probe_kind` `prod_probe` or `both` (`25` §2.2.22) are also exercised in production by `ops.run_control_probes` inside rolled-back transactions; the CI test and the probe share the ID.
4. A commitment is claimable only while its control tests pass in CI and in production (`25` §4.10, A-27); a failing control test therefore blocks the deploy (it fails `main.yml`) and, if it fails in production, auto-revokes claimability and the copy gates fall back to their pre-live variants (`23` §4.2).

### 7.11 Coverage and quality gates

| Scope | Gate |
|---|---|
| `modules/pay`, `modules/standing`, `modules/platform` kernel functions, `packages/kernel` (money, IDs, time) | Branch coverage ≥ 90% (`01` §3.7), enforced per package by Vitest v8 thresholds |
| Other modules | Branch coverage ≥ 70% on `src/domain/**`; no threshold on `infra/` (covered by integration) |
| RLS | Coverage rules of §6.5 (every table, every policy audience, every tenant table cross-tenant, every append-only table) |
| Commitment controls | 100% of registered controls have a passing test on `main` (§7.2) |
| E2E | 100% of MVP pages visited by `smoke` or `js-off` at least weekly; list derived from `pageId` exports with priority MVP |
| Mutation testing | Not at MVP. Trigger: first production defect in `pay` or `standing` that tests should have caught → StrykerJS weekly on those two modules |

### 7.12 Flaky tests

A test that fails and then passes on retry is flaky. CI never retries L1–L5 tests automatically; Playwright retries once in CI and reports flakes. A flaky test is quarantined only by moving it to a `quarantine` project with an issue link and an owner, for at most 14 days; commitment-control tests can never be quarantined (they must be fixed, or the commitment's claimability is revoked by the missing result, §7.2).

---

## 8. Observability

### 8.1 Signal map

```mermaid
flowchart LR
  subgraph cf["Cloudflare Workers"]
    WEB["pantheons-web"]
    JOB["pantheons-jobs"]
  end
  subgraph pg["Supabase Postgres"]
    OPSD[("job_runs · consumer_receipts<br/>outbox_pending · sla_clocks<br/>webhook_inbox · deletion_receipts")]
    AUD[("audit_log · decision_records<br/>ledgers: the record, not telemetry")]
  end
  WL["Workers Logs<br/>structured JSON · 7 days"]
  SEN["Sentry<br/>errors · traces · releases"]
  BS["Better Stack<br/>uptime · heartbeats · status page"]
  PH["PostHog<br/>product analytics only"]
  CFA["Cloudflare analytics<br/>requests · CPU · errors"]
  A01["A-01 platform tile<br/>A-29 Platform tab"]
  F["Founder<br/>email · Slack · push"]
  WEB -->|"console JSON"| WL
  JOB -->|"console JSON"| WL
  WEB -->|"internal and dependency errors, spans"| SEN
  JOB -->|"errors, spans, cron monitor"| SEN
  JOB -->|"heartbeats"| BS
  BS -->|"checks"| WEB
  WEB -->|"TrackEvent via 26, consented"| PH
  WEB --> CFA
  JOB --> CFA
  WEB --> OPSD
  JOB --> OPSD
  WEB --> AUD
  OPSD -->|"GetOpsHealth"| A01
  BS -->|"P1 and P2 alerts"| F
  SEN -->|"issue and metric alerts"| F
```

The split matters: **logs, traces and errors are diagnostics** (short retention, sampled, may be lost); **operational facts** (job runs, receipts, clocks, deletions) live in Postgres and are queried; **accountability facts** (DRs, audit, ledgers) are never derived from telemetry (DV7).

### 8.2 Logging

Every log line is one JSON object written with the `@pantheons/observability` logger (the only code allowed to call `console`, §2.5). Workers Logs indexes the JSON fields; `wrangler.jsonc` sets `observability.enabled = true` and a head sampling rate for `info` in production (`platform.log_info_sample_bps`, default 10,000 = all until volume requires less).

```json
{
  "ts": "2026-10-16T09:12:03.120Z",
  "level": "info",
  "event": "command.completed",
  "service": "web",
  "env": "production",
  "release": "3f2c1ab",
  "correlation_id": "0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e55",
  "surface": "ops",
  "page_id": "A-16",
  "route": "/pay/runs/[id]",
  "actor_kind": "staff",
  "actor_id": "usr_01J8ZKQ3M4…",
  "tenant_id": null,
  "command": "pay.ApprovePayRun",
  "outcome": "ok",
  "error_code": null,
  "ref_code": null,
  "duration_ms": 42,
  "db_ms": 31
}
```

| Rule | Detail |
|---|---|
| Typed fields only | `LogFields` admits typed IDs (`prc_…`, `lab_…`), pseudonyms (`P-7Q2K`), reference codes (`ERR-…`, `TK-…`), enums, numbers, booleans and ISO instants. There is no free-text `message` field beyond the `event` name from a closed list (`request.completed`, `command.completed`, `command.failed`, `query.slow`, `job.run.started`, `job.run.finished`, `event.delivered`, `event.deferred`, `event.failed`, `webhook.received`, `provider.call`, `auth.denied`, `config.invalid`, `security.denied`, …) (`00` §14, DV8) |
| Routes, not URLs | The logger records the route pattern (`/auth/confirm`), never the raw URL, so magic-link tokens, signed-URL signatures and search terms never reach logs |
| Provider calls | `provider.call` with `provider`, `operation`, `status`, `attempt`, `duration_ms`, provider request ID; never request or response bodies |
| Errors | `command.failed` carries `error_code` and `ref_code` (`ERR-…`, `26` §4.9); the stack trace goes to Sentry, not to the log line |
| Levels | `debug` off outside local; `info` per request and per command; `warn` for degraded paths (fallbacks, retries); `error` only with an `ERR-` reference |
| Retention | Workers Logs 7 days on Paid (3 on Free); Supabase logs 1 day (Free) and 7 days (Pro). Nothing needed for audit is in logs (DV7). Longer searchable retention for SOC 2 evidence is a paid trigger (§15; `02` row 18) |
| Local | Pretty-printed by the same logger when `ENVIRONMENT = local` |

### 8.3 Correlation and tracing

1. **Correlation ID.** The edge middleware generates a UUIDv7 `correlation_id` per inbound request (or accepts `x-correlation-id` only on `/api/jobs/*` with a valid job token), returns it as `x-correlation-id`, and places it in the `ActorContext` (`00` §5.1). It is written to every outbox envelope (`correlation_id`, with `causation_id` = the triggering event, `00` §9.1), every audit row, every `ERR-` reference and every log line, and it is the Sentry tag (`26` §2.2 `reference_codes`).
2. **One trace per causal chain.** Sentry's trace ID is 32 hex characters, which is exactly a UUID without dashes. The web Worker starts its Sentry trace with `trace_id = correlation_id` (hex); the jobs Worker, when it calls `/api/jobs/platform.deliver_event` or a Workflow step for an event, sends `sentry-trace: <correlation hex>-<new span id>-<sampled>`. A practitioner's click, the outbox event it caused, the subscriber that sent the email and the Workflow step that paid them therefore appear as one trace, without adding any field to the event envelope.
3. **Spans.** Request, Server Action, command, query, each database transaction (statement name only, never SQL with values), each provider call and each job step. Spans are named by the command or query (`pay.ApprovePayRun`), never by user data.
4. **Sampling.** `tracesSampler`: 100% for `/api/jobs/*` of commitment-critical jobs and for any transaction with an error; `platform.trace_sample_bps` (1,000 = 10%) for page requests; 1% for autosave and heartbeats (they are the request-heavy path, `15` §8). At the `02` §6 1,000-practitioner volume this stays well inside Sentry Developer's 5 M spans/month **[est]**.

### 8.4 Errors (Sentry)

| Setting | Value | Why |
|---|---|---|
| SDK | Sentry's Next.js SDK on the Workers runtime, or `@sentry/cloudflare` wrapping the OpenNext worker entry and `apps/jobs` **[decide in the ADR-0001 week-1 spike]** | OpenNext on Workers is not the Node runtime Sentry's Next.js guide assumes |
| `environment`, `release` | `ENVIRONMENT`, `RELEASE_SHA` | Releases tie errors to deploys and enable "suspect commit" |
| What is sent | Only `AppError` categories `internal` and `dependency`, and unhandled exceptions. `validation`, `not_found`, `forbidden`, `conflict`, `precondition` and `rate_limited` are expected outcomes, counted as metrics, not errors. `precondition` errors are additionally counted as control-bypass attempts (`00` §11) | Keeps the 5,000 errors/month free quota for real faults |
| Fingerprint | `AppError.code` + route | One issue per fault, not per message |
| PII | `sendDefaultPii: false`; `beforeSend` drops request bodies, cookies, query strings and all headers except an allowlist; user context is `{ id: typed user ID }` only; server-side data scrubbing on in the project (`02` §7 step 7) | `00` §14 |
| Browser SDK | Errors only; no replay integration loaded (C9, `02` row 15); UI-click and console breadcrumbs disabled (they can capture element text); `sampleRate` 0.5 for browser errors in production | C9, quota |
| Source maps | Uploaded in the deploy job with `SENTRY_AUTH_TOKEN`, then removed from the artefact so they are never served | – |
| Quota guard | Spike protection on; inbound filters for browser extensions and bots; `platform.check_quota_usage` alerts at 70% (3,500 errors) | `02` row 15 trigger: > 4k/month for two months → Team |
| Second channel | Sentry's one free cron monitor watches the dispatcher (`26` §8); its one free uptime monitor watches `app.pantheonsai.com/api/health/deep` | Alerts still arrive if Better Stack is down |

### 8.5 Metrics and SLIs

There is no metrics database. Each SLI is read from the system that already holds it:

| Source | Signals | Read by |
|---|---|---|
| Postgres operational tables (`26`) | Relay lag (oldest `outbox_pending.recorded_at`), failing and dead receipts per consumer, job run outcomes and durations, timed-out runs, clock sweep gap, at-risk and breached clocks, unprocessed webhook inbox rows, deletion lag, email acceptance latency (22's message deliveries), pay run states (17) | `platform.GetOpsHealth` (A-01 platform tile, A-29 Platform tab, `/api/health/deep`) and `platform.evaluate_slos` (§17 R-5) |
| Sentry transactions | p50/p95/p99 server time per route and per command; error rate per route | Sentry dashboards and metric alerts |
| Cloudflare Workers analytics (GraphQL Analytics API) | Requests, 5xx, CPU time and exceeded-CPU errors per Worker | `platform.check_quota_usage` daily; `platform.evaluate_slos` hourly |
| Better Stack | Uptime per monitor, response times, heartbeat history | Better Stack dashboards; availability SLI |
| Supabase Management API | Database size, egress, Auth MAU, Storage size | `platform.check_quota_usage` (`26` §7) |
| GitHub API | Actions minutes used, artefact storage | `platform.check_quota_usage` |
| PostHog | Product analytics only (funnels, dead ends), never an operational or published figure (C6, `02` trap 9) | Founder, product reviews |

### 8.6 Health endpoints

| Endpoint | Returns | Used by |
|---|---|---|
| `GET /api/health` (every host) | `{"ok":true,"release":"3f2c1ab","environment":"production"}`; no I/O | Post-deploy smoke, load balancer checks |
| `GET /api/health/deep` | `ok` plus booleans for `db` (`select 1` through Hyperdrive, 2 s timeout), `auth` (Supabase Auth health), `storage`, `relay` (lag < `platform.relay_lag_alert_seconds`), `dispatcher` (last tick < 3 min), each with an as-of instant; HTTP 503 when any is false. Cached 30 s at the edge, rate-limited, no internal detail | Better Stack U2, Sentry uptime monitor, S-07 incident card hints |
| `GET /health` on `pantheons-jobs` | Last cron tick instant and last relay pass | Dispatcher debugging |
| `GET /status/pay-runs.json` | `26` §4.12 S-12 pay-runs panel | S-12 |

### 8.7 Monitors and heartbeats (Better Stack free: 10)

`26` §8 allocated all ten slots (six heartbeats and four uptime monitors), while 17, 24 and 25 asked for more heartbeats (§16 OBS-C3). This allocation replaces it and leaves room to grow; it is adopted as ADR-0030 (`35` R-138), 26 uses 18's job names, and 17's, 24's and 25's "send a heartbeat" becomes "covered by H3":

| Slot | Kind | Target | Expectation | Severity |
|---|---|---|---|---|
| U1 | Uptime, keyword | `https://pantheonsai.com/` | 200 and a fixed footer string, every 3 min | P1 |
| U2 | Uptime, keyword | `https://app.pantheonsai.com/api/health/deep` | `"ok":true`, every 1 min from 2 regions | P1 |
| U3 | Uptime | `https://labs.pantheonsai.com/api/health` (v1: `/api/v1/health`) | 200, every 3 min | P1 |
| H1 | Heartbeat | Dispatcher (`platform.dispatch_due_jobs`, withheld when relay lag is over threshold) | Every minute, grace 3 min | P1 |
| H2 | Heartbeat | Pay day: pinged daily by `pay.prepare_deadline_check` when no run is due today, and on a pay day only when every run due today is `sent` | Every 24 h by 10:00 in `pay.reference_time_zone`, grace 1 h | P1, runbook RB-01 |
| H3 | Heartbeat | Composite critical-schedules heartbeat `platform.check_critical_schedules` (`31` §9.4, X-25; ADR-0030): pings every 5 minutes only when every `is_commitment_critical` schedule's latest due slot succeeded within its `graceSeconds` and no critical consumer is `dead` (covers `platform.sweep_clocks`, `standing.seal_chain_day`, `standing.anchor_chain_day`, `standing.verify_chain` (which succeeds only if yesterday is sealed and anchored, `31` X-13), `platform.execute_retention`, `pay.close_cycle`, `pay.resolve_unknown_payouts`, `pay.detect_late_pay`, `pay.enforce_hold_limits`, `ops.run_control_probes`, the restore drill record, and any other schedule marked `is_commitment_critical` such as `comms.rights_delivery_watch`). `support.helpdesk_bridge_probe` no longer exists: there is no helpdesk bridge (ADR-0021, `35` R-149) | Every 5 min, grace 10 min | P1; A-01 and A-29 show which schedule broke it |
| H4 | Heartbeat | Nightly backup (`backup.yml`, after verification) | Every 24 h, grace 3 h | P2 |
| – | spare | v1 lab API host, status-page fallback writer, SIEM endpoint | – | – |

Every other job records its outcome in `platform.job_runs`; a failure raises an A-01 alert and, for P2 and above, an email. `31` §9.4 (X-25) reaches the same allocation of heartbeats independently; this section adds the uptime monitors and the spare slots. Sentry's free cron monitor also watches the dispatcher and its uptime monitor watches U2's target, as the second alert channel (R-138). The paid trigger stays the 11th monitor or a lab 24×7 SLA (responder licence, `02` row 17).

### 8.8 Where to look

| Question | First place | Then |
|---|---|---|
| Is the site up? | Better Stack (U1–U3) | Cloudflare dashboard, Supabase status |
| Did the pay run go? | A-16 run page; H2 | A-29 Platform tab: `job_runs` for `PayRunWorkflow`; Sentry trace for the run's correlation ID |
| Why did this user get `ERR-7F3K`? | Support's `LookupErrorReference` (`26` §4.9) → correlation ID | Sentry issue by tag; Workers Logs filtered by `correlation_id` |
| Are events flowing? | A-01 platform tile (relay lag, dead letters) | A-29 dead letters → `RequestEventReplay` (RB-03) |
| Is a commitment control healthy? | A-27 enforcement test results | CI run URL in the result row |
| Are we near a free-tier limit? | Daily quota report (`platform.check_quota_usage`) | §15 triggers |

---

## 9. SLOs and alerts

### 9.1 Service level objectives

Internal objectives, not public promises (`01` §3.4). Commitment-backed objectives have a zero error budget: a miss is an incident, not a budget spend.

| ID | Objective | SLI (how measured) | Target | Window | Source |
|---|---|---|---|---|---|
| SLO-01 | App and API availability | Share of U2 checks passing | 99.5% (≈ 3 h 36 min budget) | 30 days rolling | `01` §3.4 |
| SLO-02 | Marketing availability | Share of U1 checks passing | 99.9% (≈ 43 min) | 30 days | `01` §3.4 |
| SLO-03 | App read latency | Server time of page requests (Sentry) | p95 ≤ 500 ms, p99 ≤ 1.5 s | 7 days | `01` §3.5 |
| SLO-04 | Autosave | Round trip of `PATCH /api/work/briefs/:id/draft` | p95 ≤ 300 ms; failure < 0.1% | 7 days | `01` §3.5, W §0.5 |
| SLO-05 | Lab dashboards | Server time of L-11/L-12 class pages | p95 ≤ 2 s | 7 days | `01` §3.5 |
| SLO-06 | Server errors | `internal` + `dependency` responses ÷ requests | < 0.5% per hour | 1 h and 30 days | – |
| SLO-07 | Event delivery | Events processed by every subscriber within 15 min of `recorded_at`; relay lag p99 | 99.9%; ≤ 120 s; 0 dead letters for critical consumers | 30 days | `26` §4.1 |
| SLO-08 | Transactional email | Accepted by Resend ≤ 60 s after the triggering event | 95% | 30 days | `01` §3.5 |
| SLO-09 | Rights messages (C2, C4, C5 templates) | Sent within `comms.rights_email_alert_minutes` (60) | 100% (zero budget) | per message | `22` §7 |
| SLO-10 | Pay runs | Sent on the published date | 100% (zero budget, C5) | per run | `01` §3.4 |
| SLO-11 | Clock sweeps | Gap between successful `platform.sweep_clocks` runs | ≤ 15 min, 99.9% | 30 days | `26` §7 |
| SLO-12 | DR chain | Day sealed by 01:00 UTC; anchored within 24 h | 100% | per day | `01` §3.2, `18` §7 |
| SLO-13 | Retention | Due deletions executed within `platform.retention_max_lag_days` (7) | 100% | per policy | `01` §3.3, PLT-18 |
| SLO-14 | Data export | Ready within 48 h of request | 100% | per request | E-49 |
| SLO-15 | Backups | Verified dump age ≤ 26 h (RPO 24 h); restore drill passes monthly within 8 h (RTO) | 100% | per day / month | `01` §3.4, ADR-0002 |
| SLO-16 | Audit visibility | Client-relevant audit rows visible in L-19 | ≤ 5 min | 30 days | `01` §3.2 |
| SLO-17 | Workspace data loss | Lost verdicts | 0 (zero budget) | – | `01` §3.4 |

**Error budget policy.** When SLO-01 to SLO-08 exhaust their 30-day budget, merges pause except for fixes and reliability work until the 7-day rate is back under target, and the decision is noted in the ops log. A miss of a zero-budget SLO (SLO-09, -10, -12, -13, -14, -15, -17) opens a P1 incident, a post-incident review within 5 business days, and whatever the commitment requires (late-pay compensation for SLO-10, Ledger-visible breach records through the SLA clocks, `26` §4.5).

`platform.evaluate_slos` (hourly, §17 R-5) computes the SLIs from §8.5 sources and writes one row per SLO per hour; A-29's Platform tab shows the 30-day view; the monthly ops review reads it.

### 9.2 Severity and routing

| Severity | Meaning | Channel | Response target (best effort, one founder) |
|---|---|---|---|
| P1 | A commitment is at risk (pay, notices, appeals, rights messages), data integrity or security is in doubt, or the app is down | Better Stack alert (email, Slack, mobile push **[verify push on the free plan]**) and Sentry alert; a user-visible P1 opens an S-12 incident | Acknowledge within 15 min in waking hours; out of hours the runbook path that protects the commitment (for example RB-01 the same day) |
| P2 | Degradation without a commitment at risk | Email and Slack | Same business day |
| P3 | Hygiene: quota at 70%, new non-critical Sentry issue, flaky test | Email digest; GitHub issue | Weekly review |

P-levels classify **alerts**; `30` §12.1's SEV-1 to SEV-4 classify **security and data incidents**. An alert that may indicate a SEV-1 or SEV-2 (for example AL-08 chain mismatch, AL-17 break-glass use) is always P1, and the incident then follows `30` §12.3 (containment, evidence, breach assessment) as well as the runbook named here. A user-visible P1 opens one `platform.incidents` record that serves both (`30` §12).

```mermaid
flowchart LR
  SRC1["Better Stack<br/>uptime and heartbeats"] --> SEV{"severity"}
  SRC2["Sentry<br/>issue and metric alerts"] --> SEV
  SRC3["Postgres facts via jobs<br/>dead letters, lag, integrity"] --> SEV
  SRC4["Module events<br/>chain failed, ledger unbalanced,<br/>enforcement test failed"] --> SEV
  SEV -->|"P1"| PAGE["Founder paged<br/>email, Slack, push"]
  SEV -->|"P2"| DAY["Email and Slack<br/>same business day"]
  SEV -->|"P3"| WEEK["Digest and GitHub issue<br/>weekly review"]
  PAGE --> RB["Runbook link in every alert"]
  PAGE --> INC["S-12 incident if user-visible<br/>26 DeclareIncident"]
  DAY --> RB
```

**On-call reality.** One founder, no rota (K1). Phone paging and a second responder are paid triggers (`02` row 17: responder licence; §15). Lab P1 support "24×7" (`24` §4.6) can only be honoured as best effort until then; L-25 must not promise a response time out of hours that the paging set-up cannot deliver (§17 Q-3).

### 9.3 Alert catalogue

| ID | Condition | Source | Severity | Runbook |
|---|---|---|---|---|
| AL-01 | Pay-day heartbeat H2 missed | Better Stack | P1 | RB-01 |
| AL-02 | Dispatcher heartbeat H1 missed (> 3 min) | Better Stack + Sentry cron monitor | P1 | RB-02 |
| AL-03 | Composite critical-schedules heartbeat H3 missed | Better Stack | P1 | RB-02 |
| AL-04 | U2 deep health failing 3 consecutive checks, or U1/U3 down | Better Stack | P1 | RB-04 |
| AL-05 | 5xx rate > 2% over 10 min (P1) or > 0.5% over 1 h (P2) | Sentry metric alert / `evaluate_slos` | P1/P2 | RB-04 |
| AL-06 | Critical consumer dead-lettered (`pay.*`, `standing.*`, `comms.notify` for C2/C4/C5) | `platform.mark_consumer_dead` → Better Stack + Sentry | P1 | RB-03 |
| AL-07 | Other consumer dead-lettered; relay lag > 300 s | 26 jobs | P2 | RB-03 |
| AL-08 | DR chain verification failed (`standing.chain.verification_failed`) or day unsealed at 01:00 | 18 jobs | P1 | RB-05 |
| AL-09 | Pay ledger unbalanced, statement re-derivation mismatch, reconciliation blocking exception (`17` §7) | 17 jobs | P1 | RB-12 |
| AL-10 | Rights message not sent within 60 min (`22` §7) | 22 job | P1 | RB-10 |
| AL-11 | Enforcement control test failed in production (`ops.enforcement_test.failed`) | 25 probes | P1 | RB-11 |
| AL-12 | Clock sweep gap > 15 min | H3 / `evaluate_slos` | P1 | RB-02 |
| AL-13 | No verified backup in 27 h (H4) or restore drill failed/overdue > 35 days | Better Stack / `restore-drill.yml` | P2 | RB-06 |
| AL-14 | Resend daily sends ≥ 70, or rights mail deferred by the daily cap | 22 budget | P2 | RB-10 |
| AL-15 | Any free-tier quota ≥ 70% (DB size, egress, MAU, emails, Workers CPU, queue ops, Workflow steps, Sentry errors, PostHog events, Actions minutes, R2 storage) | `platform.check_quota_usage` | P3 | §15 |
| AL-16 | Retention lag over limit; file deletion pending > 24 h | 26 jobs | P2 | RB-07 |
| AL-17 | Break-glass `service_role` use; invalid-signature webhook flood; gitleaks finding on `main` | audit event / 26 / CI | P1 | RB-09, `30` incident runbook |
| AL-18 | Maintenance overrunning into a pay run | `platform.sweep_maintenance` | P1 | RB-01 |
| AL-19 | New production Sentry issue (internal) | Sentry | P3 (P2 at > 50 events/h; P1 on `/api/jobs/pay.*` or `standing.*`) | RB-04 |
| AL-20 | Timed-out job runs | `platform.sweep_stuck_job_runs` | P2 | RB-02 |
| AL-21 | `main` pushed without a green PR, or deploy of a SHA with failing controls attempted | `main.yml` | P2 | §5.4 |

---

## 10. Backups and restore drills

### 10.1 What is backed up

**Split of ownership** (ADR-0028, `35` R-130). `34` §5 owns *what* is backed up, for how long, erasure semantics and what a restore must re-apply (inventory, ages, erasure disclosure, residency). This section owns *how*: the runner, credentials, encryption mechanics, verification, drills and the operational runbook RB-06. The disagreements recorded in §16 OBS-C5, C6, C7 and C16 are resolved by R-130.

| Data (inventory and ages from `34` §5.1) | Method (this document) | Where | Retention (`34`) | Notes |
|---|---|---|---|---|
| Postgres: all schemas including `auth` and `storage` metadata | `pg_dump -Fc` (custom format, ADR-0002) of the whole database, plus `supabase db dump --role-only` for roles, so the dump restores into a fresh Supabase project | R2 `pantheons-backups/db/daily/YYYY/MM/DD/` | 30 daily + 12 monthly (`platform.backup_monthly_copies`, proposed by `34`); the dump of the 1st is copied to `db/monthly/YYYY-MM/` | Nightly from `backup.yml` and before every production migration (`db/predeploy/<sha>/`, 30 days) |
| Storage objects that cannot be rebuilt: buckets `evidence`, `statements`, `tax-forms`, `record-documents`, `certificates`, `diligence`, `cv-documents` (whole bucket; `34` §5.1, R-130) | Incremental per-object copy: objects whose `platform.files` row is `available` and newer than the last run are streamed from Supabase Storage, `age`-encrypted per object, and written once (objects never change: `upsert: false`); objects whose `platform.files.deleted_at` is set are removed from the copy in the same run | R2 `pantheons-backups/storage/<bucket>/<file id>.age` | Same ages as the dumps | Not backed up by design: `item-content`, `deliveries`, `screening`, `data-exports`, `ledger-exports`, `audit-exports`, `support-attachments` (`34` §5.1: re-supplied by the lab, rebuilt, or short-lived) |
| Deletion replay log | After every deletion receipt commits, 26's consumer `platform.mirror_deletion_receipt` writes one JSON line (receipt id, target, erase function, pseudonymous ids or object keys, `executed_at`), retried like any consumer (`34` §5.1, R-130) | R2 `pantheons-backups/deletion-replay/YYYY/MM/DD/` | 400 days (retention category `deletion_replay`) | Read by every restore and every drill before reopening (§10.4) |
| Repository | Weekly `git bundle --all` (this document) | R2 `pantheons-backups/repo/` | 90 days | Insurance against GitHub account loss |
| Cloudflare DNS zone | Monthly zone export through the API (this document) | R2 `pantheons-backups/config/` | 12 months | Everything else on Cloudflare is code (`wrangler.jsonc`) |
| Secrets | Doppler keeps versions; no export (an exported secrets file is a liability) | – | – | Rotation runbook RB-09; key escrow per `30` §6 |
| R2-only data (outbox archive, SBOMs, status fallback) | Not copied to a second provider at MVP; R2 is itself the off-platform copy | – | – | Trigger: SOC 2 work or a lab contract requiring a second provider (§15) |

**Not backed up:** Workers Logs, Sentry, PostHog and Better Stack data. None of them is a record (DV7). (There is no helpdesk vendor: support tickets live in Postgres, ADR-0021.)

### 10.2 Nightly backup

```mermaid
sequenceDiagram
  autonumber
  participant GA as GitHub Actions backup.yml
  participant DP as Doppler backup config
  participant PG as Supabase prod via session pooler
  participant APP as Web Worker /api/jobs
  participant ST as Supabase Storage, signed URLs
  participant R2 as R2 pantheons-backups
  participant BS as Better Stack H4
  GA->>DP: service token, download secrets
  GA->>PG: supabase db dump role-only, pg_dump -Fc whole database as backup_reader
  GA->>PG: manifest facts: row counts of ledger tables, max recorded_at, last sealed DR day root, migration version
  GA->>GA: zstd, age encrypt to two recipients, sha256 each file
  GA->>R2: upload files and manifest.json under db/daily/date
  GA->>PG: list platform.files available since last run in backed-up buckets
  GA->>APP: platform.issue_backup_urls file ids, backup token
  APP-->>GA: short-lived signed download URLs from StorageAdminPort
  GA->>ST: stream each new object through its signed URL
  GA->>R2: age-encrypted objects under storage/bucket
  GA->>R2: remove copies of objects whose files.deleted_at is set
  GA->>R2: read back, verify sha256 and age header, pg_restore --list after decrypt
  GA->>BS: heartbeat only when every step passed
```

| Rule | Detail |
|---|---|
| Runner | GitHub Actions, not the jobs Worker: Workers cannot run `pg_dump` (no subprocesses). The backup therefore does not sit in `platform.schedules`; heartbeat H4 is sent by the workflow after verification (ADR-0028, `35` R-130; §16 OBS-C5) |
| Time | `17 3 * * *` UTC: after `platform.execute_retention` (02:17) and `standing.verify_chain` (02:30) in `31` §9.5's nightly window, so each dump already excludes that night's deletions and follows a verified chain (`34`'s earlier 01:47 proposal is superseded by R-130). The same workflow also runs before every production migration (`db/predeploy/<sha>/`, 30 days) |
| Connection | Supabase session pooler (IPv4): GitHub-hosted runners have no IPv6 and the direct connection is IPv6 (`02` R15). `pg_dump`'s major version must be ≥ the server's; the workflow reads `server_version` and installs the matching client |
| Credential | Login role `backup_reader` (`35` R-073, ADR-0016): `LOGIN`, `BYPASSRLS` (with RLS forced, `pg_dump` otherwise refuses or dumps filtered rows), `SELECT` on all schemas, no write privileges, password only in Doppler `backup`. It is one of three login roles, beside `app_server` (the Workers; `noinherit`, `nobypassrls`, may only `set local role` through `db.withActor`) and `migrator` (owner roles; password in Doppler `prd`/`preview`, used only by the CI migration step). **[verify in the week-1 spike (ADR-0001) that a `BYPASSRLS` role can be created on Supabase; fallback: the `postgres` role's password in Doppler `backup` only]** |
| Encryption | `age` to two recipients: the founder's offline key (ADR-0002) and a **drill key** held in Doppler `backup` so the monthly drill can run unattended (§10.3, §16 OBS-C6). Anyone who can read Doppler `backup` can already read the live database through `backup_reader`, so the drill key adds no new reader; columns encrypted at the application layer (`30` §6.3) stay ciphertext for the drill key because their key-encryption keys are escrowed to the offline identity only |
| Storage credential | **None of its own** (integration round 2). Supabase Storage S3 access keys cannot be scoped read-only (they carry full object rights across buckets and bypass Storage RLS), so a key in CI would be a third admin credential against `35` R-072. Instead the workflow posts batches of up to 500 file IDs (listed from `platform.files` as `backup_reader`) to `POST /api/jobs/platform.issue_backup_urls`; the web Worker checks each file is in one of the seven backed-up buckets and returns signed download URLs (TTL 900 s) issued by the kernel `IssueSignedUrl` through `StorageAdminPort`, audited as one `download` entry per batch with actor `ci:backup`. The request carries a token signed with `BACKUP_JOB_TOKEN_SECRET`, held only in Doppler `backup` and accepted only for this endpoint, so the set of people who can mint these URLs equals the set who can already read the live database through `backup_reader`. If the app is down, that night's object copy is skipped and caught up next run (the dump does not depend on the app); RB-06 restores objects through the founder's console session, not a stored key |
| Integrity | `manifest.json` per run: file names, sizes, SHA-256 of encrypted files, row counts of every append-only table, `max(recorded_at)` per ledger, the last sealed DR day and its root hash (`18`), the latest migration version, the production release SHA |
| Immutability | R2 bucket lock rule (30 days) on `db/`, `storage/` and `deletion-replay/` prefixes, so a leaked token cannot delete recent backups **[verify R2 bucket-lock availability]**; lifecycle rules delete `db/daily/` after 31 days and `db/monthly/` after 366 |
| Token scope | R2 API token limited to `pantheons-backups` with object read and write (R2 has no write-only token); separate from the Workers' R2 bindings |
| Minutes fallback | If GitHub Actions minutes are exhausted (spending limit $0, §5.5), scheduled workflows stop. `platform.check_quota_usage` alerts at 70% of minutes; at 95% the founder raises the spending limit or runs `pnpm ops:backup` locally, which runs the same script |
| Cost | R2 free tier 10 GB-month: dumps, object copies and the replay log fit until the database passes ~350 MB **[est]**; about 30 dumps of a 1.5 GB database compressed to ~300 MB each reach the limit **[est]**; alert at 7 GB; beyond 10 GB $0.015/GB-month (`02` row 8, R-150) |

### 10.3 Restore drills

| Drill | When | Where | What it proves |
|---|---|---|---|
| **Automated monthly drill** (`restore-drill.yml`) | 3rd of each month, 05:23 UTC, and on demand | A fresh local Supabase stack inside the runner (Supabase Free allows only two projects, both in use, so a "scratch project" is not available; §16 OBS-C6, resolved by R-130); decrypted with the drill key; deletion replay included | The latest daily dump decrypts, restores and passes the checks below; elapsed time is recorded as the RTO measurement |
| **Quarterly founder drill** | First week of each quarter | Founder's machine with the offline key | The offline key works; the procedure in RB-06 is followable by a human; a random sample of 20 storage objects decrypts and matches `platform.files.sha256` |
| **Pre-deploy spot check** | Every production deploy | Runner | The pre-migration dump passes `pg_restore --list` (structure readable) |

Automated drill checks (each is a named test so A-27 can cite them):

| Test ID | Check |
|---|---|
| `platform.drill.restore_completes` | Roles, schema and data restore with `session_replication_role = replica` (so insert triggers such as the DR hash computation do not rewrite stored values) and no errors |
| `platform.drill.row_counts_match_manifest` | Every append-only table's row count equals the manifest |
| `standing.drill.dr_chain_verifies` | The chain verification function passes over every day in the restored database and the last day root equals the manifest |
| `pay.drill.journal_balanced` | Every journal entry balances per currency and balances equal the fold of postings (PAY-I2, I3) |
| `pay.drill.statements_rederive_sample` | A 2% sample of statements re-derives to its `document_sha256` (PAY-I21) |
| `platform.drill.deletion_replay_applied` | Every `deletion-replay/` entry executed after the dump time is re-applied before any check reads data, and the count is recorded; a drill that skips the replay fails (`34` §5.2 item 5) |
| `ledger.drill.frozen_snapshots_verify` | `ledger.verify_frozen_snapshots` passes: every frozen quarter re-hashes to its `snapshot_sha256` (`34` §5.2 item 3, LED-4) |
| `platform.drill.catalogue_tests_pass` | §6.4 catalogue pgTAP tests pass on the restored database (RLS, policies and grants survived) |
| `platform.drill.app_boots` | The `release-<sha>` artefact boots in workerd against the restored database and `/api/health/deep` is OK; three read-only smoke pages render for a synthetic staff user created in the restored copy |
| `platform.drill.rto_within_target` | Elapsed time from download to `app_boots` ≤ 8 h (in practice minutes; the target matters for a full project rebuild) |

Results are posted to `POST /api/jobs/platform.record_restore_drill` (CI token, §17 R-8, R-130), stored as a `platform.job_runs` row for `platform.restore_drill`, shown on A-29, and checked by the composite heartbeat (H3): no successful drill in 35 days raises AL-13.

### 10.4 Restore procedure (summary of RB-06)

`34` §5.2 defines the data steps of a restore (restore point, deletion replay, integrity checks, outbox). RB-06 is the operational runbook that carries them out together with the provider-side reconciliation below. Order (R-130): restore the dump → replay every deletion-replay entry with `executed_at` after the dump time as `app_retention` → run retention once → integrity checks (chain, pay journal, frozen Ledger) → resume the relay.

```mermaid
sequenceDiagram
  autonumber
  participant F as Founder
  participant CF as Cloudflare
  participant NEW as Target Supabase project
  participant R2 as R2 backups
  participant PROV as Stripe, Wise, Didit, Resend
  participant APP as Restored app
  F->>CF: maintenance window on app, labs, ops, dispatcher off, pay payouts kill switch off
  F->>R2: choose restore point, latest verified daily or predeploy dump
  F->>NEW: restore roles, schema, data, replica mode
  F->>NEW: supabase db push newer migrations
  F->>CF: repoint Hyperdrive and secrets if the project changed, redeploy same release
  F->>APP: replay deletion-replay log after dump time, run retention executor
  F->>APP: run drill checks against the restored database
  F->>PROV: ingest provider reports and events since dump time
  F->>APP: reconcile payouts, IDV results, webhooks, record gaps as findings
  F->>CF: cancel Workflow instances started after dump time
  F->>CF: dispatcher on, pay switch on after reconciliation is clean, end maintenance
  F->>APP: S-12 incident update, notices to affected people, L-20 if tenant data affected
```

Post-restore reconciliation is where a logical restore is dangerous; these rules are part of RB-06:

1. **Money first.** `pay.payouts_enabled` (kill switch) stays off until every provider transfer since the dump time is matched: ingest provider reports for the gap (`IngestProviderReport`, `ReconcileProviderAccount`, `17` §4); unmatched provider lines become reconciliation exceptions resolved by finance with a DR. A pay run is never re-sent while any of its attempts might exist at a provider (Stripe idempotency keys expire after 24 h; Wise's `customerTransactionId` dedupes).
2. **Decisions after the dump are lost**, along with their DRs (RPO 24 h is the accepted bound; PITR is the paid trigger in ADR-0002). Staff re-record each affected decision as a new DR that cites the incident, using the evidence that survives outside the database (sent emails in Resend's 30-day log, inbound support mail still held by Resend, provider records). The missing chain days are recorded as a finding; their external anchors (`18`) prove what roots existed.
3. **Erasure is re-applied before reopening.** Replay `34`'s deletion replay log for every entry after the dump time, as `app_retention`, then run `platform.execute_retention` once with `as_of = now`, so no erased personal data or deleted tenant content comes back (C15, C16; `34` §5.2 item 2).
4. **Inbound gaps.** Replay provider webhooks for the gap from provider event APIs (Stripe lists past events), re-fetch Didit results by vendor reference, and run `platform.reconcile_files` to find storage objects without `files` rows (quarantined, never auto-deleted).
5. **Queues and Workflows.** Messages still in Cloudflare Queues may name events that no longer exist; `DeliverEvent` treats an unknown event ID as a no-op with a log line (§17 R-9, confirmed by R-130 and ADR-0020). Workflow instances created after the dump time are terminated before the dispatcher is re-enabled.
6. **Tell people.** An S-12 incident with the time window; notices through 22 to practitioners and labs whose actions in the window were lost; L-20 incident status for affected tenants; `30`'s breach assessment if personal data was exposed rather than lost.

**Disclosure** (`34` owns the text, R-130). E-49, S-14 and L-20 certificates say that erased data may remain in encrypted backups until they age out (rendered from the backup-age parameters) and is re-deleted on any restore; Legal confirms the period under D-08.

---

## 11. Release process

### 11.1 Release lifecycle

A release is one commit on `main`, identified by its short SHA (the `producer.release` field of every event, `00` §9.1).

```mermaid
stateDiagram-v2
  [*] --> built : main.yml build-test green / artefact release-sha
  built --> on_staging : staging job / migrations, deploy, sync, smoke
  on_staging --> superseded : a newer SHA reaches staging first
  on_staging --> approved : founder dispatches deploy-production [gates pass]
  approved --> migrating : pre-migration backup verified
  migrating --> uploaded : supabase db push ok / versions upload
  uploaded --> deployed : release sync preflight ok / versions deploy 100 percent
  deployed --> verified : release sync apply ok and post-deploy smoke ok
  deployed --> rolled_back : sync apply or smoke fails / wrangler rollback
  migrating --> failed : migration error / production keeps old code
  uploaded --> failed : preflight rejects / nothing switched
  verified --> rolled_back : regression found later / wrangler rollback
  verified --> [*]
  rolled_back --> [*]
  failed --> [*]
  superseded --> [*]
```

### 11.2 Steps and freeze windows

1. **Merge** a green PR; `main.yml` builds the artefact, tests it, deploys it to staging and reports control test results (§5.3).
2. **Look at staging.** The founder (or a reviewer) checks the staging smoke result and anything the PR description asks to be checked by hand.
3. **Dispatch** `deploy-production.yml` with the SHA. Batch merges: dispatch the newest green SHA, not each merge (saves minutes, §5.5).
4. The workflow runs the gates (§5.4), the backup, migrations, upload, release sync preflight, traffic switch, release sync apply, smoke, and the release record (§11.5).
5. **Watch** for 30 minutes: Sentry release health and new issues, A-01 platform tile, U2. Deploy only when that is possible; a dispatch outside waking hours needs a reason in the input.

Deploy freeze windows, enforced by `platform.deploy_guard` (§17 R-1):

| Window | Source | Why |
|---|---|---|
| From `pay.prepare_deadline_hours` before a run's `send_not_before_at` until the run is `sent` (and `platform.deploy_freeze_before_pay_hours`, default 12, before any scheduled pay date) | 17 `ListUpcomingPayRuns` | C5: the run should not meet a new release mid-flight |
| While a `LedgerFreezeWorkflow` instance runs, and on publication day | 20 | C6 reproducibility of the freeze |
| During a maintenance window | 26 | S-08 |
| While a `critical` incident is open, unless the deploy names it | 26 | Change only what fixes the incident |

A data release (a Standard version, a rate method, a parameter, a template) is **not** a code release: it follows its own versioned, two-person path in its module (C3, C17, A-27) and is never shipped as a migration or a code constant.

### 11.3 Release sync (two phases)

Several modules mirror code-declared catalogues into tables at deploy time, and some say the deploy must fail when the catalogue is invalid (`15` brief-type registry, `20` metric consumers, `22` notification catalogue, `24` contact routes, `26` schedules), while `23` runs its content sync after deploy and blocks the next deploy on failure. One mechanism covers all of them (§16 OBS-C12; adopted as ADR-0032, `35` R-143; the owning documents `15`, `20`, `22`, `23`, `24`, `26` §7 follow it):

| Phase | When | How | On failure |
|---|---|---|---|
| **Build manifest** | `main.yml` build | The build writes `release-manifest.json` into the artefact: schedules (`jobs.ts`), flags (`flags.ts`), brief-type plugin hashes (15), Ledger metric keys used by pages (20), notification types (22), contact routes (24), content manifest (23) | Build fails on an internally inconsistent manifest |
| **Preflight** (read-only) | Before the traffic switch | CI posts the manifest to the **current** production `POST /api/jobs/platform.release_preflight` (CI token). Each owning module validates its part against production data: unknown metric keys (`LEDGER.UNKNOWN_KEY`), changed plugin hash for an existing brief-type version (`PLUGIN_HASH_CHANGED`), notification type without a published template (`comms.catalogue_complete`), contact route without a clock definition (`support.routes_have_clock_definitions`), critical schedule removed without a change proposal (`26`), content consents and gates (`23` preflight) | Deploy stops before any traffic moves; nothing changed |
| **Apply** | Right after `versions deploy` | CI calls `POST /api/jobs/platform.release_sync` with the release SHA, now served by the new version. It runs, in order and each in its own transaction, idempotent by release SHA: `platform.sync_schedules`, `platform.sync_flags`, `work.sync_brief_type_registry`, `ledger.sync_metric_consumers`, `comms.sync_catalogue`, `support.sync_contact_routes`, then `content.sync_release` | Steps before `content.sync_release`: automatic `wrangler rollback` and the release is `rolled_back` (the syncs are upserts that never delete, so the previous version keeps working with what was applied). `content.sync_release`: retried ×5, release marked `content_unsynced`, next deploy blocked until it succeeds (`23` §4.1 step 6) |

The dispatcher must not run a schedule whose job the running release does not register (after a rollback, a newly synced schedule may name a job the old code lacks): it records `skipped` with reason `not_in_release` (§17 R-1, R-143). `platform.deploy_guard` (§5.4, §11.2) refuses deploys inside pay-run and Ledger-freeze windows.

### 11.4 Rollback and forward fix

```mermaid
flowchart TB
  P["Problem after deploy"] --> K{"Can a kill switch or<br/>release flag contain it?"}
  K -->|"yes"| FLAG["Flip the flag<br/>26 SetFeatureFlag, audited"]
  K -->|"no"| C{"Code or schema?"}
  C -->|"code"| RB["wrangler rollback web and jobs<br/>to previous version ids"]
  C -->|"schema"| FF["Forward-fix migration<br/>expand only, through the normal pipeline"]
  RB --> D{"Wrong data written?"}
  FLAG --> D
  FF --> D
  D -->|"mutable tables"| CMD["Correct through module commands<br/>DR if consequential"]
  D -->|"ledger rows"| COR["Correction rows only<br/>corrects_id, reverses_dr_id"]
  D -->|"no"| PIR["Post-incident review"]
  CMD --> PIR
  COR --> PIR
```

- Code rollback is always safe because migrations are expand-only until contract (DV6). The deploy job records both Workers' previous version IDs so the rollback targets a known pair.
- There is no schema rollback. A bad migration is followed by a forward-fix migration; the pre-migration dump (`db/predeploy/<sha>/`) exists for inspection and, in the worst case, RB-06.
- Data is never rolled back. Ledgers are corrected by new rows; DRs are reversed by new DRs (`00` §8, §12.1).

### 11.5 Versioning and release records

| Item | Rule |
|---|---|
| Release ID | Short SHA (7 characters) in `RELEASE_SHA`, events, logs, Sentry release, `/api/health` |
| Tag | `rel-YYYY-MM-DD-<sha7>` pushed by `deploy-production.yml` after `verified` |
| Notes | GitHub Release generated from Conventional Commits since the previous tag, grouped by module scope; plus migrations applied (with class), flags created or archived, events added or version-bumped (from `contracts:check`), and the SBOM |
| Sentry | Release created at upload with commits; deploy recorded at `verified`; source maps uploaded |
| A-27 | Control test results for the SHA were posted by `main.yml`; production probes follow |
| Lab-visible changes | Lab API changes (v1) and anything L-20 lists follow 22/23 notice rules, not release notes |

---

## 12. Feature flags

Flags are Platform's (`26` §2.2 `platform.feature_flags`, §4.8): server-side, versioned, audited, evaluated in Server Components so they work with JavaScript off, and propagated within seconds through the KV version stamp. PostHog's feature flags are **not** used (§16 OBS-C4).

### 12.1 Kinds and rules

| Kind (`26`) | Use | Default | Removal | Changes |
|---|---|---|---|---|
| `release` | Hide an unfinished or v1 surface while code merges to `main` (AP14) | Off in production; on in local and staging when the owner says so | `removeBy` date required (≤ 90 days after reaching 100%); CI warns 14 days before and fails after | One person |
| `kill_switch` | Stop a feature fast in an incident | Declares a `safeState`; permanent | Never removed while the feature exists | To the safe state: one person; away from the safe state where that disables a protection: two people (`26` §4.8 item 4) |
| `experiment` | Variant tests on non-commitment surfaces | Control | Ends with a decision recorded in the flag's last version reason | One person |
| `ops` | Operational toggles (for example AI assist on a route) | As declared | When no longer needed | One person; audited |

Starter kill switches (owners add theirs in `flags.ts`):

| Flag | Safe state | Effect when safe | Needs |
|---|---|---|---|
| `pay.payouts_enabled` | `false` | `SendPayRun` and `ExecutePayoutAttempt` refuse with `PAY.PAYOUTS_PAUSED`; runs wait (late-pay compensation still applies, C5) | 17 to honour it (§17 R-10) |
| `iam.signups_enabled` | `false` | New sign-ups show a waitlist message; existing users unaffected | 10 |
| `support.ai_answers` | `false` | Already defined by `24` §7 (`support.ai_spend_check` turns it off at the hard cap) | – |
| `profile.cv_import_ai` | `false` | E-02 falls back to manual entry | 11 |
| `comms.non_rights_email_enabled` | `false` | Non-rights emails deferred; rights messages (C2, C4, C5) are never behind a flag (COM-2) | 22 |

**Two rules that protect commitments.** (1) A flag can switch a feature off, never a protection off: commands registered as enforcement controls in 25 may read only kill switches whose safe state *blocks* the action (fail closed, AP11). (2) No experiments on pay, rates, notices, Standing, appeals or anything stated by a commitment; the manifest check rejects an `experiment` flag owned by `pay`, `standing` or referenced from a gated copy string.

### 12.2 Declaring and using flags

```ts
// modules/labs/src/flags.ts
export const flags = defineFlags({
  'labs.workflow_designer': {
    kind: 'release', owner: 'labs', default: false,
    removeBy: '2027-03-31', pages: ['L-06'],
    description: 'Lab-editable workflow graphs (v1); MVP uses the seeded default',
  },
});
```

1. Keys follow `00` §6 (`<schema>.<feature_snake>`); `arch:graph` checks them.
2. The release sync (`platform.sync_flags`, §11.3) creates a missing flag with version 1 equal to the code default and never changes an existing flag's rules (staff own them after creation, through `SetFeatureFlag`).
3. Evaluation: `await ctx.flags.evaluate(['labs.workflow_designer'])` inside Server Components, actions and commands; client components receive booleans as props. No flag is evaluated in the browser.
4. Tests: release flags are tested in both states (`describe.each(flagStates('labs.workflow_designer'))`); e2e runs production defaults, and `weekly.yml` adds a `flags-on` project with every flag that is in rollout.
5. Preview and staging have their own flag tables, so turning a v1 surface on there does not touch production.

### 12.3 Lifecycle

```mermaid
stateDiagram-v2
  [*] --> declared : flags.ts in a PR
  declared --> created : release sync creates version 1 from the code default
  created --> internal : rules on for staff and named testers
  internal --> rolling_out : named labs or rollout_bps
  rolling_out --> fully_on : default true in production
  fully_on --> code_removed : PR deletes the branch and the flag reference
  code_removed --> archived : staff archive, CI fails if still referenced
  archived --> [*]
  created --> archived : abandoned
  note right of created
    kill_switch flags stay in created
    with their safe state documented
  end note
```

---

## 13. Runbooks

Runbooks live in `docs/runbooks/RB-NN-<slug>.md` (created when the repository is scaffolded); every alert in §9.3 links to one. Each runbook has: trigger, impact and commitments at risk, first five minutes, diagnosis, fix, verification, communication (S-12, 22 templates, L-20), and the post-incident record. The essentials:

| ID | Runbook | Trigger | Essential steps |
|---|---|---|---|
| RB-01 | **Manual pay run** (C5) | AL-01, AL-18, or a run not `sent` by mid-morning of pay day | (1) Open A-16: run status and blocking exceptions (`17` §3.5). (2) Blocked by an exception (funding shortfall, Work log mismatch): resolve it through 17's commands with the two required people. (3) Workflow failed or jobs Worker down: from the founder's machine run `pnpm ops:job pay.send_pay_run --run run_… --env production`; the tool mints a 5-minute job token from Doppler `prd` (founder access with hardware-key 2FA) and calls `/api/jobs/…` directly, so the same commands, idempotency keys and records apply. (4) Web Worker broken: `wrangler rollback`, then step 3. (5) Database down past the end of the pay day: the run becomes `late`, late-pay compensation applies automatically when it completes (C5, D-28), S-12 incident "pay run late"; paying from provider dashboards is not a supported path: there are no out-of-band payouts at MVP (§17 Q-1, `35` R-118). The promise, worded the same everywhere: "If the pay run fails, the founder runs it by hand the same day (RB-01) whenever the database is available; if it is not, the run is late and late-pay compensation applies automatically (C5, D-28)." (6) Verify H2, close the incident, review |
| RB-02 | Jobs down or a critical job late | AL-02, AL-03, AL-12, AL-20 | Check `pantheons-jobs` in Cloudflare (deploy, errors, CPU); A-29 `job_runs` for the late job; `wrangler rollback` of the jobs Worker if a release broke it; `pnpm ops:job <job> --slot <instant>` to run a missed slot (the slot key prevents doubles, PLT-6); clocks: run `platform.sweep_clocks` by hand so at-risk and breach events are not later than necessary |
| RB-03 | Dead letters and relay lag | AL-06, AL-07 | Identify consumer and error in A-29 and Sentry (trace by correlation ID); fix forward; `RequestEventReplay` by consumer and time range (`26` §4.1 step 9); confirm receipts `processed`; for rights notices check 22's delivery state and notice clocks |
| RB-04 | App outage, error spike, bad release | AL-04, AL-05, AL-19 | Is it us or a provider (Cloudflare, Supabase status pages)? If a recent release: kill switch or `wrangler rollback` (§11.4); S-12 incident with components and "what it means for you"; if workspace was affected, mark the incident `work_log_credit` (D-35) |
| RB-05 | DR chain verification mismatch | AL-08 | P1. Never "repair" a DR (`18` §10.1). Compare the day with the latest backups' manifest root hashes and the external anchors; record a finding; if a row was changed, treat as a security incident (`30`); publish the finding in the Ledger audit trail per `18` |
| RB-06 | Restore from backup | Data loss or corruption | §10.4 procedure and reconciliation rules; deletion replay as `app_retention` before anything reopens (ADR-0028, `35` R-130); embeds `34` §5.2 by reference |
| RB-07 | Retention or file deletion lagging | AL-16 | Check legal holds and executor errors; never delete by hand outside `app_retention`; every manual action gets a receipt (`26` §4.7) |
| RB-08 | Provider outage | Provider status page or adapter errors | Degradation matrix: Supabase down → S-07/S-08, pay runs wait (RB-01 step 5); Resend down → 22 queues and retries, in-app notices still issued; Stripe/Wise down → payouts stay `submitting`/`unknown` and `pay.resolve_unknown_payouts` resolves them later; Didit down → E-06 shows the honest state, no auto-rejection (C8); Better Stack down → Sentry cron and uptime monitors, R2 static status page (`26` §4.12 item 7) |
| RB-09 | Secret leak or rotation | AL-17, gitleaks on `main`, vendor notice | Revoke at the provider first; rotate in Doppler; `deploy-production.yml` with the current SHA pushes the new Worker secrets (§4.3); rotate `JOB_TOKEN_SECRET` and `CI_JOB_TOKEN_SECRET` by deploying a dual-accept window; purge the secret from Git history only after rotation; `30` incident assessment |
| RB-10 | Email budget or rights-message delay | AL-10, AL-14 | 22's budget view; defer non-rights mail (`comms.non_rights_email_enabled`); upgrade Resend at the `02` row 9 trigger; confirm in-app notices exist and notice clocks started at issuance (`22` §10.2) |
| RB-11 | Enforcement control failing in production | AL-11 | Claimability already auto-revoked and copy gates fell back (25, 23); find the failing control's test in CI and the probe result; fix; the next passing CI and probe results let the owner re-sign in A-27 |
| RB-12 | Pay integrity alarm | AL-09; suspected duplicate payout | Stop further sends (`pay.payouts_enabled` to safe state); `pay.reconcile_ledger_integrity` and statement re-derivation reports; never edit a statement, issue corrections (`17` §10.2); duplicate payout: request provider reversal and post the return per `17` |
| RB-13 | Break-glass database access | A fix impossible through commands (for example a failed migration) | Follow `30` §4.9: open an incident, record intent in `platform.incidents`, run only a reviewed script from the SQL editor, never touch a ledger (disabling a trigger is a SEV-1 event), record the DR `ACCESS/db_break_glass` within 24 h; then add a regression test or migration so the path is never needed again |
| RB-14 | Signing-key rotation or compromise (`ArtifactSigner`, ADR-0018, `35` R-079) | Scheduled yearly per purpose, or on suspicion | One registry `platform.signing_keys` with purposes `record` and `artifact` (one `active` key per purpose). **Rotate:** add the private key to Doppler as `RECORD_SIGNING_KEY_<key_ref>` or `ARTIFACT_SIGNING_KEY_<key_ref>`, deploy, run `platform.RotateSigningKey(purpose)` (probe sign and verify before activation; emits `platform.signing_key.rotated`); the old key becomes `retired` and stays published for verification. **Compromise:** `platform.MarkSigningKeyCompromised(key_ref)` (two-person: `security_admin` + `legal_approver`, DR; emits `platform.signing_key.compromised`); 19 runs `record.resign_codes` for `purpose = record` and 21 re-signs current manifests (both on the event); for `purpose = artifact` start 20's job `ledger.resign_artifacts` from A-29 (`ledger.ResignArtifacts(key_ref)`, a command call: 20 never subscribes, `35` R-033; integration round 2) and wait for its completion count; open a `30` incident (tenants' security contacts are told through `platform.tenant_incident_notice`). **Publication:** `/.well-known/pantheons-signing-keys.json` lists every key with its `purpose` and status; `/r/keys.json` is the permanent filtered alias (`purpose = record`) printed on PDFs. Verify both endpoints after every change |
| RB-15 | Wise funding blocked by strong customer authentication | `17` §4.5 Wise fallback | Fund the batch in the Wise UI; transfers stay keyed by `customerTransactionId`; record funding in 17 (`17` §8) |
| RB-16 | Staging or pre-launch production project paused (Supabase Free) | Health check failing, dashboard shows paused | Restore from the Supabase dashboard; no keep-alive automation (ADR-0002) |
| RB-17 | Deploy without GitHub Actions | Actions minutes exhausted or GitHub down while a fix must ship (`30` §3.4 "emergency manual deploy runbook") | From the founder's machine: `pnpm ops:deploy --sha <sha> --env production` runs the same gate script as §5.4 (approver is the local Doppler identity), the same backup script, `supabase db push` as `migrator`, `wrangler versions upload/deploy` of a local build of the tagged SHA, and the release sync; the run is recorded as a GitHub release afterwards |

---

## 14. Definition of Done for every pull request

`.github/pull_request_template.md` is this checklist. A box that does not apply is ticked with "n/a, reason". CI enforces what it can (marked **CI**); the rest is the author's and the reviewer's job.

**Scope and traceability**
- [ ] One concern; title in Conventional Commit form with the module scope (`feat(pay): …`).
- [ ] Links: blueprint page IDs, module document section, decision IDs (D-xx) and commitments (C-xx) the change touches.
- [ ] If behaviour differs from the module document, the document is updated in this PR or an open question is added to its §11.

**Code and boundaries**
- [ ] Lint, typecheck (strict), architecture rules, copy lint and test-ID check pass. **CI**
- [ ] Other modules are reached only through `@pantheons/contracts`; no new cross-module dependency. **CI**
- [ ] Domain code is pure (injected clock and randomness). **CI**
- [ ] Every N value is a parameter read with `getParameter(key, at)`; no literal thresholds (`00` §12.3).
- [ ] New provider calls go through a port; none inside a database transaction (`00` §10).

**Data**
- [ ] Migrations follow §6.2: header and class, one schema, RLS enabled and forced, named policies, PII comments, append-only trigger where the table is a ledger, no mutation of ledgers. **CI** (`db:lint`)
- [ ] pgTAP: a per-table file for each new table, with cross-tenant denial for tenant tables and `assert_append_only` for ledgers. **CI** (coverage rules)
- [ ] Generated types updated. **CI**
- [ ] The change is expand-only, or it is a contract migration whose `contract-after` release has been live long enough. **CI** (production gate)

**Behaviour and tests**
- [ ] Tests at the right layer (§7.1) for every new rule; every invariant or commitment control this PR implements carries the exact test ID from the module document. **CI** (`test:ids`)
- [ ] Every consequential command declares `consequential: true` and a reason-code family, and writes its DR (`00` §12.1). **CI** (generic integration test)
- [ ] Every new event has a zod schema, a version, a JSON Schema snapshot, at least one consumer or `auditOnly`, and `pii` of `none` or `pseudonymous`; consumers are idempotent. **CI**
- [ ] Error paths return `AppError` codes listed in the module document; `precondition` errors name what is missing (`00` §11).
- [ ] New pages export `pageId`, render facts with JavaScript off, pass axe, and keep lab views pseudonymous (canary scan). **CI** where e2e ran

**Copy and privacy**
- [ ] UI strings are in the catalogues; lexicon terms used; no banned words; commitment statements behind a copy gate; no hand-typed figures (`00` §13, CLAUDE.md principle 5). **CI**
- [ ] No personal data in logs, events, analytics properties or Sentry context; new analytics events are registered with a schema and respect C9. **CI** (logger types, analytics registry)
- [ ] No new PII store outside the tables listed in `30`.

**Operations**
- [ ] New jobs are declared in `jobs.ts` with idempotency key, `maxRuntimeSeconds` and `isCommitmentCritical`; critical ones declare their grace for the composite heartbeat (H3) and have a runbook.
- [ ] New alerts are in §9.3 with a runbook; new free-tier usage is metered; a new vendor or paid trigger is recorded in `02` and an ADR.
- [ ] Unfinished user-facing work is behind a `release` flag with `removeBy`; kill switches declare their safe state.
- [ ] Rollback is `wrangler rollback` plus, where needed, a written forward fix in the migration header.

**Security** (the PR template also appends `30` §13's security checklist verbatim; the items below are the ones this document's pipeline enforces)
- [ ] No secrets in code, fixtures or logs (gitleaks). **CI**
- [ ] New environment variables are in `env.ts` and in Doppler `dev`, `ci`, `preview` and `prd`.
- [ ] New runtime dependencies are Workers-compatible, licence-allowed and justified in the PR description. **CI** (denylist and licences)

---

## 15. Free-tier limits and paid-upgrade triggers raised here

Recorded here and copied into `02_stack_and_services.md` §1 and §6.4 (CLAUDE.md requires every trigger there; §17 R-12, resolved by `35` R-150 and R-151). Every line has a 70% alert from `platform.check_quota_usage` where the quota is metered.

| Service | Free limit in play | Our use | Alert | Paid-upgrade trigger and cost |
|---|---|---|---|---|
| GitHub Actions (private repo) | 2,000 Linux minutes/month; 500 MB artefacts; 10 GB cache | ≈ 1,450 min/month after levers (§5.5); ~10 release artefacts | 70% of minutes (1,400) via `platform.check_quota_usage` | > 1,800 minutes in two consecutive months, or any month in which workflows stop → set an Actions spending limit of $10/month (overage $0.006/minute) |
| GitHub plan | Free private repositories lack protected branches, rulesets, environment secrets and environment reviewers **[verify]** | Gates enforced inside workflows (§5.4) | – | Second human with write access, or a lab security review that asks for branch-protection evidence → GitHub Pro or Team (~$4 per user/month **[verify]**). Environment required reviewers would need Enterprise or a public repository; not planned |
| Better Stack | 10 monitors and heartbeats | 7 (§8.7) | 9 used | 11th monitor, or phone paging for a lab SLA (24×7 P1, `24` §4.6) → responder licence ($29/month annual, `02` row 17) |
| Sentry Developer | 5k errors, 5 M spans, 1 cron monitor, 1 uptime monitor | Errors only for `internal`/`dependency`; 10% traces | 3,500 errors; 3.5 M spans | As `02` row 15 (second engineer, or > 4k errors/month for two months → Team $26/month) |
| Workers Logs | 20 M events/month, 7-day retention (Paid) | ~3 lines per request | 70% of events | Searchable retention > 7 days for SOC 2 evidence → Logpush or Axiom (`02` row 18) |
| R2 (backups) | 10 GB-month free | 31 daily + 12 monthly dumps, storage mirror, deletion replay log (R-130) | 7 GB | > 10 GB → $0.015/GB-month (`02` row 8); a second provider for R2-only data when SOC 2 or a lab contract requires it |
| Doppler | 5 config syncs; non-human identities free | 0 syncs; 4 service tokens | – | Unchanged from `02` row 19 (4th human user) |
| Turborepo cache | GitHub Actions cache (10 GB) | `.turbo` per lockfile | Cache hit rate < 50% for a month | Self-hosted remote cache on R2 (free tier), not Vercel |
| Supabase projects | 2 active projects | staging + prod; drills use a local stack in CI (R-130) | – | Unchanged (ADR-0002); PITR only with its own ADR |
| Supabase database | 500 MB (Free) | Job-run no-op rollup into `platform.job_run_daily_counts` keeps run history small (`35` R-139) | 350 MB (`pg_database_size`, daily) | 350 MB is ADR-0002's Pro trigger (`02` row 5) |
| Resend | 100/day and 3,000/month; sign-in emails and inbound support mail count | 22's per-day send budget (per email per UTC day **[verify]**) | 70/day; 2,100/month | Any day > 80 sends, a month > 2,400, or sign-in emails > 50/day for 3 days → Pro (`02` row 9, R-150) |

---

## 16. Cross-module conflicts

Conflicts found between module documents (and between them and `00`/`02`/ADRs) on this document's topics. Each has a proposed resolution; none has been silently applied to the other documents. All sixteen are now resolved by `35_integration_resolutions.md` (cited per row); the original text is kept as history. Sibling documents `30`, `31`, `32` and `34` were read in their in-progress state on 8 Oct 2026; `31` X-13 and X-25 independently reach the same resolution as OBS-C3.

| # | Conflict | Where | Proposed resolution |
|---|---|---|---|
| OBS-C1 | **Test-ID spelling.** 10, 11, 12, 13, 15, 26 and `30` name tests `iam_…`, `prf_…`, `vet_…`, `labs_…`, `wrk_…`, `plt_…`, `sec_…`; 14, 16, 17, 18, 19, 20, 21, 22, 23, 25 and `32` use dotted `<owner>.…`. 25 requires `enforcement_controls.test_name` to be "the same string as the test in the repo" | `10`–`26` §1.3 and §10.1; `25` §2.2.22; `30` §5.3, §9.3; `32` §12.3 | Canonical dotted form `<owner>.<segments>` with owners = 17 schemas + `sec` + `e2e` (§7.2). The registry normalises the seven legacy prefixes and warns; documents rename on their next edit; 25 stores canonical names only. **Resolved by `35` R-146** |
| OBS-C2 | **One control, two tests.** 13 names `labs_c5_pay_has_no_dependency_on_invoice_status` (L19) and 17 names `pay.c5.pay_independent_of_invoice` (PAY-I19) for the same rule | `13` §1.3, §10.1 L19; `17` §10.1 PAY-I19 | One architecture test `pay.c5.pay_independent_of_invoice` (dependency-cruiser rule plus manifest subscription check, §2.5), owned by 17; 13 cites it. **Resolved by `35` R-120** |
| OBS-C3 | **Monitor budget and heartbeats.** 26 allocates all 10 Better Stack slots (six heartbeats + four uptime). 17 says each of its six "critical" jobs sends a Better Stack heartbeat; 24 adds a heartbeat for the helpdesk bridge probe; 25 one for daily control probes. 26 also lists `standing.anchor_dr_chain`, while 18 names `standing.seal_chain_day`, `standing.anchor_chain_day` and `standing.verify_chain` | `26` §4.4 step 5, §8; `17` §7; `24` §7; `25` §7; `18` §7; also raised by `31` X-13, X-25 | §8.7, consistent with `31` X-25: three uptime monitors, four heartbeats (dispatcher, pay day, composite `platform.check_critical_schedules`, backup), three spare. "Critical" keeps its meaning in 26 (two-person disable, catch-up) and is watched through H3, not a slot each. 26 adopts 18's job names. **Resolved by `35` R-138 (ADR-0030)** |
| OBS-C4 | **Who provides feature flags.** `02` row 16 chooses PostHog for "product analytics and feature flags"; 26 defines server-side `platform.feature_flags` with versioning, two-person kill switches and KV propagation | `02` §1 row 16, §10.7; `30` §11.1 (PostHog "analytics and flags"); `26` §2.2, §4.8 | 26's flags only (SSR and JS-off safe, audited, no consent issue, no third-party dependency on kill switches). PostHog is analytics only; experiment exposures are `TrackEvent`s. Amend `02` row 16 and `30` §11.1. **Resolved by `35` R-144 (ADR-0029)** |
| OBS-C5 | **Where and when the nightly backup runs.** ADR-0002 allows the jobs Worker or GitHub Actions; 26 counts "nightly backup" among the dispatcher's heartbeat jobs; `34` §5.1 assigns it to `pantheons-jobs` as job `platform.backup_database` at 01:47 UTC with Actions as fallback; `30` TB8 and §3.4.13 assume a write-only jobs-Worker token and that no plaintext dump leaves the jobs Worker | ADR-0002 decision 4; `26` §4.4 step 5; `34` §5.1; `30` §3.3 TB8, §3.4.13 | GitHub Actions `backup.yml` at 03:17 UTC (§10.2): Workers cannot run `pg_dump`; 03:17 follows retention and chain verification. Not a `platform.schedules` job; heartbeat H4 is sent by the workflow. Plaintext exists only inside the ephemeral runner before `age` encryption; R2 has no write-only tokens, so deletion protection comes from the bucket lock. **Resolved by `35` R-130 (ADR-0028)** |
| OBS-C6 | **Restore-drill target and key.** ADR-0002, `34` §5.2 item 5 and `30` §10.2 A1.3 say monthly restore "into a scratch project"; ADR-0002 and `30` §6 keep the backup `age` identity offline only ("identity never online"). Supabase Free allows two active projects and both are in use, and an offline-only identity prevents an unattended drill | ADR-0002 decision 4; `02` §1 row 5; `30` §6.2, §10.2; `34` §5.2 | Monthly automated drill into a local Supabase stack inside the runner (§10.3) with a second `age` recipient (drill key in Doppler `backup`, whose readers can already read the live database; application-encrypted columns stay ciphertext because KEKs are escrowed to the offline identity only); quarterly founder drill with the offline identity. If the founder declines the drill key, the monthly drill becomes manual (§17 Q-4). **Resolved by `35` R-130 (ADR-0028)** |
| OBS-C7 | **Erasure versus restore.** 26's deletion receipts live in the database a restore replaces, so erasures after the dump time would silently come back. `34` §5.1–5.3 proposes the fix (a deletion replay log in R2, replayed before reopening) but 26 does not implement it yet | `26` §4.7; `34` §5; `00` §8.3–8.4 | Adopt `34`'s deletion replay log in 26 (§17 R-7); every restore and every drill replays it (§10.3, §10.4). **Resolved by `35` R-130 (ADR-0028)** |
| OBS-C8 | **GitHub features assumed on a free private repository.** `02` §4 (GitHub `production` environment with required reviewer), §5 (branch protection requiring every PR check) and §7 step 1 (secret scanning), and `30` §3.4 (secret scanning and push protection), §4.5 (`migrator` secret in the GitHub `production` environment), §10.2 CC8.1 (required checks, environment approval) rely on features GitHub restricts on free private repositories **[verify]** | `02` §4, §5, §7; `30` §3.4, §4.5, §10.2 | Workflows enforce the gates themselves (§5.4); secrets come from Doppler through service tokens (§4.3); gitleaks replaces secret scanning; GitHub Pro is a recorded trigger (§15). SOC 2 evidence for CC8.1 is the workflow gate logs. **Resolved by `35` R-151** |
| OBS-C9 | **Doppler config syncs.** `02` row 19 and §4 sync Doppler configs to Cloudflare Workers and GitHub; the free plan allows five syncs and the topology needs seven or more targets | `02` §1 row 19, §4 | Service tokens per workflow plus `wrangler secret bulk` at deploy (§4.3); zero syncs. **Resolved by `35` R-150, R-151 (ADR-0031)** |
| OBS-C10 | **Module layout and import surface.** `00` §2 says other modules import only `src/modules/<schema>/index.ts`; module documents cite paths under `src/modules/…` and `src/lexicon/banned.ts`; a package-per-module monorepo cannot let modules import each other (cyclic package graph) | `00` §2; `03` §2.6; `22` §2.2; `23` §4.1; `24` §2.2; `25` §4.12 | Modules import `@pantheons/contracts/<schema>` (types, descriptors, pure policies); the module's `index.ts` is for the composition root only; path mapping in §2.3. Changing `00` needs an ADR (§18). **Resolved by `35` R-145 (ADR-0026)** |
| OBS-C11 | **Crons outside production.** `02` §4 disables preview crons and 26 runs `SyncSchedules` in production only, but staging cannot exercise event-driven flows (notifications, projections, clocks) without the relay and dispatcher | `02` §4; `26` §2.2 `schedules.environment_scope`, §4.4 step 2 | Staging jobs Worker runs its one cron; `SyncSchedules` also runs in staging for `environment_scope = 'all'` schedules; money-moving and external-effect jobs stay `production` (§4.1, §17 R-2). **Resolved by `35` R-140** |
| OBS-C12 | **Deploy-time syncs.** 15, 20, 22, 24 and 26 say an invalid catalogue "fails the deploy"; 23 syncs after deploy and "blocks the next deploy"; none says how a post-traffic failure is undone | `15` §7, `20` §7, `22` §7, `23` §4.1, `24` §7, `26` §7 | Two-phase release sync (§11.3): preflight against production before the traffic switch (can fail the deploy cleanly), apply after it (rollback for all but content, which keeps 23's rule). **Resolved by `35` R-143 (ADR-0032)** |
| OBS-C13 | **"The manual runbook still pays the same day."** `02` §3.2, ADR-0003 and 26 promise it; 17 has no command to record a payout made outside the system, so the runbook can only drive 17's own commands, which need the database | `02` §3.2; ADR-0003 decision 7; `26` §4.4 step 5; `17` §4.5 | RB-01 pays the same day whenever the database is available; if it is not, the run is late and compensation applies (C5, D-28). Reword the promise in `02`, ADR-0003 and 26, or add an out-of-band payout command to 17 (§17 Q-1). **Resolved by `35` R-118** |
| OBS-C14 | **Where adapters live.** ADR-0003 says adapters "live in one infrastructure package"; 17 places payout-rail adapters in `pay/infra/rails/` | ADR-0003 decision 8; `17` §8 | Shared runtime adapters (Cloudflare bindings, Sentry, PostHog, Better Stack, R2, transports) in `@pantheons/adapters`; single-consumer provider adapters in the owning module's `infra/` (§2.3). **Resolved by `35` R-145 (ADR-0026)** |
| OBS-C15 | **PR pipeline cost.** `02` §5 builds, uploads a preview and runs Playwright on every PR; with the minute budget that does not fit beside nightly backups and `main` runs | `02` §5 | Preview and e2e on demand for PRs; full e2e smoke on every `main` build before staging (§5.2, §5.5). **Resolved by `35` R-150** |
| OBS-C16 | **Who owns backups and the restore runbook.** `31` ("What it does not own") puts runbooks, alert routing and backups in `33`; `34` says it owns "backup, restore and residency rules" and includes a restore runbook (§5.2) | `31` header; `34` header, §5 | `34` owns what is backed up, ages, erasure semantics, disclosure and the data steps of a restore; `33` owns runner, schedule, credentials, encryption mechanics, verification, drills, alerting and the operational runbook RB-06, which embeds `34` §5.2 by reference (§10.1, §10.4). **Resolved by `35` R-130 (ADR-0028)** |

---

## 17. Requests to other documents and open questions

### 17.1 Requests

All twenty requests are decided in `35`; each row cites the resolution. The owning documents carry out the edits (`35` §11).

| # | To | Request |
|---|---|---|
| R-1 | 26 | Add `platform.deploy_guard` (query plus CI-callable job endpoint returning blocking windows, §11.2), `platform.release_preflight`, `platform.release_sync` and `platform.sync_flags` (§11.3, §12.2); make the dispatcher skip schedules whose job is not registered in the running release (`not_in_release`). **Resolved by `35` R-143** |
| R-2 | 26, `02` | Run `SyncSchedules` in staging for `environment_scope = 'all'` schedules; keep the staging jobs Worker's cron on (OBS-C11). **Resolved by `35` R-140** |
| R-3 | 26, 30 | A separate `CI_JOB_TOKEN_SECRET`, accepted only for: `content.preflight`, `ops.list_enforcement_tests`, `ops.record_enforcement_tests`, `platform.release_preflight`, `platform.release_sync`, `platform.deploy_guard`, `platform.record_restore_drill` (§4.3). **Resolved by `35` R-090.** Integration round 2 adds `platform.issue_backup_urls`, accepted only with `BACKUP_JOB_TOKEN_SECRET` (Doppler `backup`), never with the CI token (§10.2) |
| R-4 | 26, 17, 24, 25, 18 | Composite heartbeat job `platform.check_critical_schedules` (as `31` X-25) and a `graceSeconds` per critical schedule (replacing `heartbeatRef` for all but the dispatcher and pay day); update 26 §8 to §8.7's allocation; 17's, 24's and 25's "sends a Better Stack heartbeat" becomes "covered by H3"; 26 uses 18's job names (OBS-C3). **Resolved by `35` R-138** |
| R-5 | 26 | `platform.evaluate_slos` (hourly) writing an append-only `platform.slo_measurements` (slo_id, window_start, sli_value, target, met), and `GetOpsHealth` for A-01/A-29 and `/api/health/deep` (§8.5, §9.1). **Resolved by `35` R-147** |
| R-6 | 26, 23 | Include the release SBOM in the L-20 security pack (`01` §3.1). **Resolved by `35` R-147** |
| R-7 | 26 | Implement `34` §5.1's deletion replay log (one JSON line per deletion receipt, pseudonymous IDs only, R2 `pantheons-backups/deletion-replay/`, 13 months) and a replay command that restores and drills call before reopening (OBS-C7). **Resolved by `35` R-130 (replay log kept 400 days, category `deletion_replay`, written by `platform.mirror_deletion_receipt`)** |
| R-8 | 26 | `platform.record_restore_drill` (CI token) storing a `job_runs` row for `platform.restore_drill`; H3 breaks when no successful drill in 35 days. **Resolved by `35` R-130** |
| R-9 | 26 | Confirm `DeliverEvent` treats an unknown event ID as a no-op with a log line (needed after a restore, §10.4 item 5). **Resolved by `35` R-130** |
| R-10 | 17 | Honour kill switch `pay.payouts_enabled` in `SendPayRun` and `ExecutePayoutAttempt` (`PAY.PAYOUTS_PAUSED`); give `pay.prepare_deadline_check` the daily pay-day heartbeat semantics of H2 (§8.7). **Resolved by `35` R-119** |
| R-11 | 10, 11, 12, 13, 15, 26, 30 | Rename legacy test IDs to the canonical form (OBS-C1); 13 cites 17's test for L19 (OBS-C2). **Resolved by `35` R-146** |
| R-12 | `02` | Amend row 16 (flags, OBS-C4), row 19 and §4 (Doppler service tokens, OBS-C9), row 20 and §§4, 5, 7 (GitHub Free features and triggers, OBS-C8; pipeline per §5 here, OBS-C15), §4 (CI environment, staging hosts `staging-*.`, staging crons), and add §15's triggers. **Resolved by `35` R-144, R-150, R-151 (applied to `02`)** |
| R-13 | ADR-0002, `30`, `34` | Amend ADR-0002, `30` TB8/§3.4.13/§10.2 and `34` §5.1–5.2: backups run in GitHub Actions at 03:17 UTC, two-recipient encryption with a drill key, drills in a CI-local stack (OBS-C5, C6). **Resolved by `35` R-130** |
| R-14 | `00` §2 | Amend the module layout and import rule to the contracts package (OBS-C10), by ADR. **Resolved by `35` R-145** |
| R-15 | 25 | Provide `ops.list_enforcement_tests` (read-only, CI token); store canonical test IDs; treat a registered test missing from a CI run as `error` (§7.2). **Resolved by `35` R-146** |
| R-16 | 32 | `32` §12.3's suites are adopted as `e2e.j1_…`–`e2e.j7_…` (§7.9) and Q-32-1's hand-off tests as `e2e.handoff_<nn>` (§7.5); each journey should name its seeded starting state so the suites run deterministically. **Resolved by `35` R-146** |
| R-17 | 30 | The incident and breach runbook referenced by RB-05, RB-09, RB-13 and AL-17; confirm that §6.5's cross-tenant tests satisfy the tenant isolation policy. **Resolved by `35` R-147** |
| R-18 | 23, 22 | Export the content and template lint rules as library functions so `pnpm copy:lint` runs them in CI without a database (23 preflight stays for consent, gate and metric keys). **Resolved by `35` R-147** |
| R-19 | 30 | Add to §4.5 the login role `backup_reader` (`BYPASSRLS`, select-only, Doppler `backup` only) and to §4.6 how `backup.yml` reads Storage (integration round 2: no Storage key in CI; signed URLs from `platform.issue_backup_urls`, §10.2); record that `migrator`'s password lives in Doppler `preview`/`prd`, not a GitHub environment (OBS-C8). **Resolved by `35` R-073, R-151** |
| R-20 | 34 | Replace job `platform.backup_database` in §5.1 with `backup.yml` (OBS-C5); keep the inventory, ages and replay rules, which §10 implements as written. **Resolved by `35` R-130** |

### 17.2 Open questions

| # | Question | Refs | Proposed answer | Blocks MVP? |
|---|---|---|---|---|
| Q-1 | Should 17 support an out-of-band payout (sent from a provider dashboard while our database is down) recorded afterwards, to honour "pays the same day" literally? | C5, D-28, OBS-C13 | No at MVP: integrity and duplicate risk outweigh it; the run is late and compensated automatically. Reword the promise. **Resolved by `35` R-118 (no out-of-band payouts at MVP; wording adopted, RB-01)** | No (wording change needed before launch copy) |
| Q-2 | Backups keep erased personal data until they age out (`34` §5.3: up to 13 months, disclosed on E-49, S-14 and L-20 from `platform.backup_monthly_copies`). Does Legal accept that period? | D-08, C15, `34` §5.3, ADR-0002 | Yes, with replay-on-restore (R-7); Legal may shorten the monthly copies, which is a parameter change, not a design change. **Resolved by `35` R-130 (default adopted; Legal confirms the period under D-08)** | Yes (privacy notice text, owned by `34`/23) |
| Q-3 | L-25 offers lab P1 "24×7" with a 1-hour response (`24` §4.6) but MVP alerting is email, Slack and push to one founder | `24` §4.6, L-25, K1 | L-25 shows the out-of-hours P1 target as a parameter set to what can be met (for example "next 8 hours, best effort") until the responder licence trigger fires. **Resolved by `35` R-163 (parameter `support.lab_p1_out_of_hours_target`)** | Yes for lab-facing copy |
| Q-4 | Does the founder accept a drill key (second `age` recipient in Doppler `backup`) so monthly drills run unattended? | ADR-0002, OBS-C6 | Yes; the readers of that config can already read the live database. **Resolved by `35` R-130 (drill key adopted)** | No |
| Q-5 | GitHub Pro now, or rely on workflow-enforced gates until a second human has write access? | OBS-C8 | Workflow gates now; Pro at the §15 trigger. **Resolved by `35` R-151 (workflow gates now; Pro at the trigger)** | No |
| Q-6 | Items to verify in the ADR-0001 week-1 spike: Sentry SDK choice on OpenNext; Workers preview aliases; creating a `BYPASSRLS` role on Supabase; R2 bucket locks; Supabase CLI transaction handling for concurrent indexes; Better Stack heartbeat periods and mobile push on the free plan; GitHub Free private-repo feature list; `*.localhost` cookies per host | ADR-0001, §§3, 4, 8, 10 | Run them in the spike; record outcomes in ADR-0001 and here. **Resolved by `35` R-157 (one week-1 spike checklist in ADR-0001)** | Some (Sentry, backups) |

---

## 18. Proposed ADRs

Numbers were provisional (ADR-0006 to ADR-0015 are reserved by `02` §11). The integrator fixed them in `35` §10 (R-156): the seven are written as ADR-0026 to ADR-0032 in `docs/decisions/`.

| ADR | Decision | Amends |
|---|---|---|
| ADR-0026 Monorepo and module packages | pnpm workspaces + Turborepo; one package per bounded context; `@pantheons/contracts` as the only cross-module import; six-layer boundary enforcement (§2) | `00` §2 |
| ADR-0027 Test IDs as evidence | Canonical test-ID form, registry check, CI evidence posted to A-27, missing test = `error` (§7.2) | `25` §4.10 conventions |
| ADR-0028 Backups, restore drills and deletion replay | Nightly logical dumps and storage-object copies from GitHub Actions to R2, two-recipient `age`, bucket lock, monthly drill in an ephemeral local stack, deletion replay log (§10) | ADR-0002 decision 4 (superseded) |
| ADR-0029 Flags in Platform only | `platform.feature_flags` for all flags; PostHog for analytics only (§12) | `02` row 16 |
| ADR-0030 Monitoring allocation | Three uptime monitors, four heartbeats including the composite critical-schedules heartbeat, Sentry as second channel (§8.7) | `26` §8 |
| ADR-0031 Secrets delivery | Doppler service tokens per workflow and `wrangler secret bulk` at deploy; no config syncs (§4.3) | ADR-0010 |
| ADR-0032 Release process | Build once and promote; founder-dispatched production deploys with workflow-enforced gates; deploy guard around pay runs and Ledger freezes; two-phase release sync (§§5, 11) | `02` §5 |

---

## 19. Scaffold order

The order in which to create the repository from this document. Each step ends green in CI before the next starts.

| Step | Create | Done when |
|---|---|---|
| 1 | Root: `package.json` (`packageManager`), `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `.node-version`, `.npmrc`, ESLint and Prettier configs, `lefthook.yml` (gitleaks pre-commit), `.gitleaks.toml`, PR template (§14) | `pnpm install && pnpm check` passes on an empty workspace |
| 2 | `packages/kernel`, `packages/contracts`, `packages/db`, `packages/observability`, `packages/testing`, `packages/lexicon`, `packages/tooling/*` with unit tests for typed IDs, money and time (§7.4 properties included) | Property tests for money and typed IDs pass |
| 3 | `tooling/arch` (dependency-cruiser config, manifest checks, test-ID registry), and a generator `pnpm gen:module <schema>` that creates `modules/<schema>` with `manifest.ts`, empty folders and a contracts namespace; generate all 17 | `arch:deps`, `arch:graph`, `test:ids` pass; a deliberate cross-module import fails |
| 4 | `supabase/` init: `config.toml`; first migrations (`app.uuid_v7`, RLS helpers, `platform.forbid_mutation`, roles `writer_<schema>`, `app_system`, `app_retention`, `backup_reader`); `tests/database/000_setup.sql` and the catalogue tests (§6.4); `db:lint` | `pnpm test:db` passes and fails on a table without RLS |
| 5 | `apps/web` (OpenNext, middleware host routing and `/__surface` chooser, `env.ts`, public-config script, health endpoints, Sentry init, error pages S-06/S-07) and `apps/jobs` (one cron calling relay and dispatcher stubs, queue consumer stubs, `/health`); `wrangler.jsonc` for production and preview | `pnpm preview:worker` serves `/api/health`; `wrangler deploy --dry-run` size check passes |
| 6 | `.github/workflows`: `ci.yml`, `main.yml`, `deploy-production.yml`, `backup.yml`, `restore-drill.yml`, `weekly.yml`, `staging-reset.yml`; `dependabot.yml` | A PR runs `verify`; `main` deploys to staging |
| 7 | Accounts and wiring per `02` §7 Phase 0; Doppler configs `dev`, `ci`, `preview`, `prd`, `backup` and service tokens; Better Stack monitors U1–U3 and H1–H4; Sentry projects and the cron and uptime monitors; Cloudflare Access on staging and previews | Heartbeats and monitors show green; a test alert reaches the founder |
| 8 | `tooling/seed` (profiles `minimal`, `preview`, `e2e`, canaries) and `apps/e2e` (projects `smoke`, `js-off`, `a11y`, `privacy`) against the skeleton pages | e2e smoke passes on `main` |
| 9 | First production backup and first drill, before the first real user's data exists | `restore-drill.yml` passes; H4 green |
| 10 | Week-1 spike verifications: the single checklist in ADR-0001 (`35` R-157: Hyperdrive to Supabase over IPv6, `realtime.send()`, per-purpose Supabase secret keys, `BYPASSRLS` role creation, R2 bucket lock, `pgaudit` availability, Zoho Free forwarding, Resend daily-cap semantics, Browser Rendering quota, Sentry SDK on OpenNext, Workers preview aliases, GitHub Free private-repo features, Better Stack heartbeat periods, plus §17 Q-6's Supabase CLI concurrent-index handling and `*.localhost` cookies), recorded in ADR-0001 and written back here | Each `[verify]` in this document resolved or carried as an open question |

---

## Change log

| Date | Change |
|---|---|
| 8 Oct 2026 | Integration round 1 (`35`): R-031 (event-registry CI checks, §7.5), R-073 (login roles, §10.2), R-079 (RB-14 signing-key registry), R-118 (RB-01 pay-day wording), R-130 (backups, replay log 400 days, not-backed-up list, restore order, disclosure, §10), R-138 (§8.7 per ADR-0030), R-143 (§11.3 per ADR-0032), R-150 (§15 budgets), R-151 (GitHub Free gates, Doppler), R-156 (§18 numbers ADR-0026–0032), R-157 (spike checklist); §16 and §17 items marked resolved |
| 8 Oct 2026 | First draft: repository and boundaries, local development, environments, CI/CD within free minutes, migrations and RLS tests, test strategy, observability, SLOs and alerts, backups and drills, releases, flags, runbooks, Definition of Done; 16 cross-module conflicts recorded; aligned with sibling drafts `30`, `31`, `32`, `34` |
