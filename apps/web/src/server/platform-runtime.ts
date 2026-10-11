/**
 * Module 26's runtime (26 §4.6, §4.7, §5.1; ADR-0032): the retention sweep and the two-phase release.
 *
 * Both are flows rather than commands for the same reason, and that reason is why this file exists in the
 * composition root instead of in module 26: **a command may not import another module's command** (00 §4). The
 * release sync's steps are other modules' sync commands, so only the root that holds the registry can bind them.
 * `modules/platform/src/flows/release.ts` owns the ORDER, the stop-on-failure rule and the report; this file owns
 * WHICH catalogues this release carries.
 *
 * The defect this closes: `ReleaseSync` existed and ran, but nothing bound its steps, so a release installed
 * nothing. On a fresh production database that means `comms.templates` is empty — every one of the 172
 * notification types has a catalogue row and no words to render, so **not one email of any kind can be sent** —
 * and `support.contact_routes` is empty, which is why E-53's topic picker and the A-31 desk rendered
 * `topic.<routeKey>` label keys naming no catalogue entry. Both commands existed and worked; nobody called them.
 *
 * Two properties of `flows/release.ts` must not be undone by what is bound here:
 *   1. a failing step STOPS the sync and the rest report `skipped`, never silently passed over; and
 *   2. a release that binds NO catalogues is a failure, not a pass — the same false-green as
 *      `check_critical_schedules` answering `allPass: true` over an empty table.
 * So a catalogue is never bound to a step that cannot really apply it. A step that would report `applied` over an
 * empty input is worse than an unbound one: `unboundCatalogues()` names what this release does not install and
 * why, and the flows map puts that list in the job run's output summary.
 *
 * Each step commits on its own (one `runCommand` = one transaction): a catalogue that installed stays installed
 * when a later one fails, which is what makes the rollback land in a state a deploy has actually produced.
 */
import 'server-only';
import { sqlOf, withActor } from '@pantheons/db';
import * as comms from '@pantheons/comms';
import * as pay from '@pantheons/pay';
import * as support from '@pantheons/support';
import * as work from '@pantheons/work';
import { fail, ok, systemActor, type ActorContext, type Result, type SchemaName } from '@pantheons/kernel';
import {
  ExecuteRetention,
  PLATFORM_ERRORS,
  SyncSchedules,
  executeRetentionFlow,
  type PlatformRuntime,
  type ReleaseRuntime,
  type ReleaseStep,
} from '@pantheons/platform';
import type { z } from 'zod';
import { runCommand } from './composition';
import { getDb } from './db';
import { getServerEnv } from './env';

/** Exactly what `platform.SyncSchedules` accepts, so this file cannot drift from the command's own schema. */
type ScheduleDeclarations = z.input<typeof SyncSchedules.input>['declarations'];

/** `preflight` validates before the traffic switch and writes nothing; `sync` applies after it (ADR-0032). */
export type ReleasePhase = 'preflight' | 'sync';

export interface PlatformRuntimeInput {
  readonly correlationId: string;
  readonly phase: ReleasePhase;
  /** This release's schedule set, from both declaration sites (`jobDeclarations()` in job-dispatch.ts). */
  readonly declarations: ScheduleDeclarations;
}

/** A catalogue this release cannot install, and the reason, so no operator reads silence as success. */
export interface UnboundCatalogue {
  readonly catalogue: string;
  readonly command: string;
  readonly reason: string;
}

const actorFor = (job: string, correlationId: string): ActorContext => systemActor(job as `${SchemaName}.${string}`, correlationId);

/** The declared flag keys of every module that declares flags (the set `composition.ts` builds its defaults from). */
const declaredFlagKeys = (): readonly string[] => [...Object.keys(work.flags), ...Object.keys(pay.flags)].sort();

/**
 * The flags catalogue. 26 §4.4 step 2 has the release apply "schedules, flags and module catalogues in order",
 * but module 26 exposes no flag-catalogue command: `platform.SetFeatureFlag` appends a version to a flag that
 * already exists and answers `PLATFORM.NOT_FOUND` for one that does not, so nothing in the system can create the
 * row a module's `flags.ts` declares. The rows come from a reference migration instead
 * (`20261009000200_platform_seed_module_feature_flags.sql`), which makes the release's job a CHECK: every flag the
 * code declares must have a row.
 *
 * It fails closed and it matters that it does. A declared flag with no row evaluates to its declared default
 * (ADR-0029, `PgFlagsClient`), so `pay.payouts_enabled` would read `false` — correct — but **nobody could ever
 * turn it on**, because `SetFeatureFlag` cannot find it. A release that ships a kill switch no one can reach is
 * not a release that passed. [reported to 26: a `SyncFeatureFlags` command would make this an apply step]
 */
function flagsStep(correlationId: string, phase: ReleasePhase): ReleaseStep {
  return {
    name: 'platform.feature_flags',
    run: async (): Promise<Result<unknown>> => {
      const keys = declaredFlagKeys();
      const actor = actorFor(phase === 'preflight' ? 'platform.release_preflight' : 'platform.release_sync', correlationId);
      const rows = await withActor(getDb(), actor, (tx) =>
        sqlOf(tx)<{ key: string }[]>`select key from platform.get_flag_rules(${[...keys]}::text[])`,
      );
      const present = new Set(rows.map((r) => r.key));
      const missing = keys.filter((k) => !present.has(k));
      if (missing.length > 0) {
        const error = phase === 'preflight' ? PLATFORM_ERRORS.releasePreflightFailed : PLATFORM_ERRORS.releaseSyncFailed;
        return fail({ ...error, details: { catalogue: 'feature_flags', missing } });
      }
      return ok({ declared: keys.length, present: present.size });
    },
  };
}

/**
 * The ordered catalogue list of 26 §5.1: schedules and flags first, because they are 26's own and everything else
 * runs under them, then each module's own catalogue. A step is bound only when the release really carries the
 * catalogue it would install.
 */
function releaseBindings(input: PlatformRuntimeInput): { steps: ReleaseStep[]; unbound: UnboundCatalogue[] } {
  const { correlationId, phase, declarations } = input;
  const dryRun = phase === 'preflight';
  const env = getServerEnv();
  const schedules: ReleaseStep = {
    // 26's own, first: a schedule row is what makes every other job in the release able to fire at all.
    name: 'platform.SyncSchedules',
    run: () =>
      runCommand(SyncSchedules, actorFor('platform.release_sync', correlationId), {
        release: env.RELEASE_SHA,
        environment: env.ENVIRONMENT,
        declarations,
        dryRun,
      }) as Promise<Result<unknown>>,
  };
  const commsCatalogue: ReleaseStep = {
    // 22: the 172 notification types and their release-authored version 1 templates. `apply: false` is 22's own
    // read-only half (it answers the catalogue gaps and writes nothing), which is exactly a preflight.
    name: 'comms.SyncCatalogue',
    run: () =>
      runCommand(comms.SyncCatalogue, actorFor('comms.sync_catalogue', correlationId), { apply: !dryRun }) as Promise<Result<unknown>>,
  };
  const contactRoutes: ReleaseStep = {
    // 24: the contact routes E-53's topic picker, L-25's categories and the A-31 desk read.
    name: 'support.SyncContactRoutes',
    run: () =>
      runCommand(support.SyncContactRoutes, actorFor('support.sync_contact_routes', correlationId), {}) as Promise<Result<unknown>>,
  };
  const briefTypes: ReleaseStep = {
    // 15: the brief-type plugin versions. A changed hash for a version already registered fails the release,
    // which is the point — a plugin cannot change under a version that work has already run.
    name: 'work.SyncBriefTypeRegistry',
    run: () =>
      runCommand(work.SyncBriefTypeRegistry, actorFor('work.sync_brief_type_registry', correlationId), {
        release: env.RELEASE_SHA,
        dryRun,
      }) as Promise<Result<unknown>>,
  };

  // `support.SyncContactRoutes` takes no dry run and its upsert is a write, so preflight — which must apply
  // nothing before the traffic switch (ADR-0032) — cannot run it. It is listed in the sync phase only, and the
  // report names the steps it ran, so the two phases differ visibly rather than silently.
  const steps: ReleaseStep[] =
    phase === 'preflight'
      ? [schedules, flagsStep(correlationId, phase), commsCatalogue, briefTypes]
      : [schedules, flagsStep(correlationId, phase), commsCatalogue, contactRoutes, briefTypes];

  const unbound: UnboundCatalogue[] = [
    {
      catalogue: "20's metric consumers",
      command: 'ledger.SyncMetricConsumers',
      reason:
        'the release carries no metric-consumer catalogue: 20 has no metric definitions in any environment (nothing seeds `ledger.metric_definitions` and `DefineMetric` is a staff command), so every consumer this release renders would answer LEDGER.UNKNOWN_KEY. Binding it with an empty list would report `applied` over nothing, which is the false green this flow exists to prevent',
    },
    {
      catalogue: "23's content registry",
      command: 'content.SyncContentRelease',
      reason:
        'the release carries no content manifest: 23 §4.1 has CI build it (`release-manifest.json`), nothing in the repository writes that file, and the job door passes no request body to a flow. The command refuses an empty manifest with CONTENT.MANIFEST_INVALID, so there is nothing honest to bind yet. 23 §7 also wants a content failure to block the NEXT deploy rather than roll this one back, which this flow cannot express',
    },
  ];
  return { steps, unbound };
}

/** The catalogues this release does not install, and why. Reported with every release outcome. */
export function unboundCatalogues(input: PlatformRuntimeInput): readonly UnboundCatalogue[] {
  return releaseBindings(input).unbound;
}

export function releaseRuntime(input: PlatformRuntimeInput): ReleaseRuntime {
  const env = getServerEnv();
  return {
    release: env.RELEASE_SHA,
    // `ReleaseRuntime` knows only the two environments a release is synced into; local, ci and preview deploys
    // are treated as staging, and `SyncSchedules` still receives the real environment (a preview syncs nothing,
    // 35 R-140).
    environment: env.ENVIRONMENT === 'production' ? 'production' : 'staging',
    steps: releaseBindings(input).steps,
  };
}

/** The runtime module 26's registered flows (`platform.workflows`) are bound to. */
export function platformRuntime(input: PlatformRuntimeInput): PlatformRuntime {
  return {
    retention: {
      // One bounded group of batches per transaction: 26 §4.7's sweep calls every module's erase function, and
      // one transaction across all of them would let a late failure roll back deletions whose receipts were
      // already written — and a deletion receipt is an append-only fact (CLAUDE.md principle 2).
      executeRetention: (retentionInput) =>
        runCommand(ExecuteRetention, actorFor('platform.execute_retention', input.correlationId), retentionInput) as never,
      now: () => new Date().toISOString(),
    },
    release: releaseRuntime(input),
  };
}

/** `executeRetentionFlow` re-exported for the flows map, so job-dispatch.ts binds one runtime for all of 26. */
export { executeRetentionFlow };
