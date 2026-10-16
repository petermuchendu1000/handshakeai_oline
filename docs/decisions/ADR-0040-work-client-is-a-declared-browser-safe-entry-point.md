# ADR-0040: `@pantheons/work/client` is a declared browser-safe entry point

- **Status:** Accepted (16 Oct 2026). Implemented as the third name in `no-deep-module-import`'s
  `pathNot` in `tooling/arch/dependency-cruiser.cjs`, with `33` §2.5 B2 amended to match.
- **Deciders:** Claude (PR #1 `verify` failure triage), recorded because the export existed with no
  warrant and the rule and the exports map contradicted each other.
- **Related:** `modules/work/package.json`, `modules/work/src/client.ts`, `15` §2.3.2 and §4.6,
  `33` §2.2, §2.3, §2.5, ADR-0020 (the parallel case, `platform`'s `./worker`).

## Context

`modules/work/package.json` publishes two entry points:

```json
"exports": { ".": "./src/index.ts", "./client": "./src/client.ts" }
```

Seven files in `apps/web` import the second one. `no-deep-module-import` permitted only `src/index.ts`
and `platform/src/worker.ts`, so all seven were errors and `verify` could not pass.

Three facts settle it, and they were measured rather than argued:

1. **`index.ts` is the one file the browser must never reach.** Line 13 is `import 'server-only';`, and
   `33` §2.3 says that is the point — "so a client component that reaches it fails the build". Its
   transitive closure is 46 files including nine `src/infra/` and `@pantheons/db` → `postgres`.
   `client.ts`'s closure is 12 files, all under `src/domain/`, whose only externals are `zod` and
   `@pantheons/kernel`. Routing the workspace's imports through `index.ts` means importing the tripwire.
2. **The architecture requires this code in the browser.** `15` §2.3.2: `validateSubmission` is "deterministic
   and pure; the same function runs in the browser (pre-submit checklist, W §0.9) and on the server". §4.6
   step 1 has the client compute `answers_sha256` so that "what the practitioner saw is exactly what is
   submitted". Neither is built yet, and both need value imports a `server-only` graph would refuse.
3. **`index.ts` does not export the symbols anyway** — only `manifest`, `* from './registry'` and
   `WORK_ERRORS`. `answersSha256`, `baseConfigSchema`, `contentManifestSchema`, `seededOrder`, `Question`
   and `Artefact` are unreachable from it, and `@pantheons/contracts/work` has none of them either.

The rule also catches nothing it was written to catch: pnpm's strict layout plus `exportsFields: ['exports']`
already make `@pantheons/pay/src/domain/x` unresolvable, so the rule can only ever fire on a *declared*
entry point. `33` §2.5's B2 row described the exports map as "only `.`" and its parenthetical example was
transcribed into the rule as an exhaustive allowlist.

## Decision

A module may declare one extra entry point beyond `"."` where its own module document requires code to run
in the browser, and that entry point must be pure: no `server-only`, no `@pantheons/db`, no node built-in.
`work`'s `./client` is such an entry point and is named explicitly in the rule, exactly as
`platform/src/worker.ts` is. A glob such as `client\.ts$` was rejected: a new entry point should cost an
ADR, not a filename.

## Consequences

- The seven imports are legal and `pnpm arch:deps` reports no violations.
- `33` §2.2, §2.5 B2 and the §2.5 rule table now describe what the code does; the rule row was missing
  from that table entirely, which is how the drift survived.
- The duplication this averts is already a recorded cost: `apps/web/.../work-api.ts` hand-copies six route
  schemas and says a shared client-safe schema "would be better than a careful copy", tagged `[reported]`,
  after a copy once left the Work-log meter "at zero and never moving — on the surface that decides what
  someone is paid for". A third canonicalisation of RFC 8785 would risk the same against
  `WORK.STALE_DRAFT_HASH`, which fails a submission on one byte of disagreement.
- The purity of `client.ts` is not self-enforcing. It holds today because the closure is `zod` and
  `@pantheons/kernel`, and `domain-is-pure` plus `domain-no-node-builtins` already police those 12 files.
  A future import of `server-only` or `@pantheons/db` into that closure would be caught by those rules,
  not by this one.
