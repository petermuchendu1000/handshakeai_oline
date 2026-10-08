# ADR-0026: Monorepo and module packages

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off. Amends `00` §2.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `00_conventions.md` §2; `03_domain_model.md` §2.6; `33_observability_testing_devops.md` §2, OBS-C10, OBS-C14; `35_integration_resolutions.md` R-145; ADR-0003/ADR-0020 (adapter placement)

## Context

`00` §2 says modules import each other's `src/modules/<schema>/index.ts`. With one package per bounded context, that creates a cyclic package graph. ADR-0003 put all adapters in one package while 17 kept its payout-rail adapters in its own `infra/`.

## Decision

1. **pnpm workspaces + Turborepo**, one package per bounded context (17 module packages), the Next.js app, the jobs Worker, `@pantheons/contracts`, `@pantheons/adapters` and shared tooling.
2. **Only cross-module import:** `@pantheons/contracts/<schema>` (types, zod schemas, command and query descriptors, pure policies). A module's `index.ts` is consumed only by the composition root, which wires the query registry so modules call each other's queries without importing them.
3. **Adapters.** Shared runtime adapters (Cloudflare bindings, Sentry, PostHog, Better Stack, R2, transports) live in `@pantheons/adapters`; single-consumer provider adapters live in the owning module's `infra/` (for example 17's payout rails).
4. **Enforcement** in CI: package graph acyclicity, dependency-cruiser rules, the module-boundary lint, the kernel-command allowlist (ADR-0024).
5. Module documents' `src/modules/…` paths are read as package paths per `33` §2.3.

## Consequences

**Positive**
- Boundaries are enforced by the package manager, not only by lint; modules can be extracted later.

**Negative**
- More package plumbing for a solo developer; mitigated by scaffolding scripts.

## Alternatives considered

- **Single package with path-based lint.** Rejected: boundaries erode silently under time pressure.
