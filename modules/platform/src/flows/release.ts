/**
 * `platform.release_preflight` and `platform.release_sync` (26 §4.4 step 2, §5.1, ADR-0032, 35 R-143).
 *
 * The two-phase release: preflight validates every catalogue against production BEFORE the traffic switch and
 * can fail the deploy cleanly; sync applies them in order AFTER it, and a failure rolls the Worker back.
 *
 * Why this was the defect that meant a fresh production deploy could send no email at all: the catalogues are
 * authored in code and installed by their owning module's sync command — `comms.SyncCatalogue` builds version 1
 * of all 172 notification types' templates, `support.SyncContactRoutes` installs the 23 contact routes that
 * E-53's topic picker and the A-31 desk read, and so on. Every one of those commands existed and worked.
 * Nothing ever called them, because `ReleaseSync` was a name in 26's manifest with no implementation. The
 * symptoms were reported separately by three modules — no email body for any notification type, a topic picker
 * rendering `topic.<routeKey>` label keys naming no catalogue entry, no schedules at all — and they are one bug.
 *
 * IT IS A FLOW, NOT A COMMAND, for two reasons:
 *
 *  1. Every step belongs to a different module, and a command may not import another module's command (00 §4).
 *     The composition root holds the registry, so it supplies the steps; this file owns the ORDER, the
 *     idempotency, the stop-on-failure rule and what gets reported.
 *
 *  2. Each step must commit on its own. A catalogue install that succeeded must stay installed even if a later
 *     one fails, or a half-applied release would be undone by the rollback into a state no deploy has ever
 *     produced — and the operator could not tell which half.
 *
 * ORDER MATTERS and is fixed here. Schedules and flags first, because they are 26's own and everything else
 * runs under them; then the module catalogues, each of which only adds rows of its own. A step that fails stops
 * the sync: the remaining steps are reported `skipped`, never silently passed over.
 */
import type { Result } from '@pantheons/kernel';

/** One catalogue's sync, as the composition root binds it. The name is what the operator sees in the report. */
export interface ReleaseStep {
  /** `comms.SyncCatalogue`, `support.SyncContactRoutes`, … — the command this step runs. */
  readonly name: string;
  /** Read-only validation for preflight; the apply for sync. Runs in its own transaction. */
  readonly run: () => Promise<Result<unknown>>;
}

export interface ReleaseRuntime {
  /** The release this is for. Each step is idempotent by it (ADR-0032), so a re-run changes nothing. */
  readonly release: string;
  readonly environment: 'staging' | 'production';
  /**
   * In order. 26 §5.1 names the catalogues: schedules, flags, brief types (15), metric consumers (20),
   * notification types (22), contact routes (24), content (23). The composition root binds whichever of those
   * modules are registered in this release — a module that is not registered contributes no step, which is
   * correct and is reported, rather than being an error.
   */
  readonly steps: readonly ReleaseStep[];
}

export type StepOutcome = 'applied' | 'failed' | 'skipped';

export interface ReleaseStepResult {
  readonly name: string;
  readonly outcome: StepOutcome;
  readonly errorCode: string | null;
  readonly detail: unknown;
}

export interface ReleaseOutcome {
  readonly release: string;
  readonly environment: 'staging' | 'production';
  readonly phase: 'preflight' | 'sync';
  readonly allPassed: boolean;
  readonly appliedCount: number;
  readonly failedStep: string | null;
  /** The code a failed step returned, so the deploy log names a cause rather than "release sync failed". */
  readonly errorCode: string | null;
  readonly steps: readonly ReleaseStepResult[];
}

const codeOf = (result: Result<unknown>): string =>
  !result.ok && typeof (result.error as { code?: unknown }).code === 'string'
    ? ((result.error as { code: string }).code)
    : 'PLATFORM.INTERNAL';

async function runPhase(rt: ReleaseRuntime, phase: 'preflight' | 'sync'): Promise<ReleaseOutcome> {
  const steps: ReleaseStepResult[] = [];
  let failedStep: string | null = null;
  let errorCode: string | null = null;

  for (const step of rt.steps) {
    if (failedStep !== null) {
      // Everything after a failure is reported `skipped`, not passed over: a release log that lists only what
      // was tried is the difference between "this catalogue is current" and "nobody looked at this catalogue".
      steps.push({ name: step.name, outcome: 'skipped', errorCode: null, detail: null });
      continue;
    }
    let result: Result<unknown>;
    try {
      result = await step.run();
    } catch (error) {
      failedStep = step.name;
      errorCode = 'PLATFORM.DEPENDENCY_UNAVAILABLE';
      steps.push({
        name: step.name,
        outcome: 'failed',
        errorCode,
        detail: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    if (result.ok) {
      steps.push({ name: step.name, outcome: 'applied', errorCode: null, detail: result.value });
      continue;
    }
    failedStep = step.name;
    errorCode = codeOf(result);
    steps.push({ name: step.name, outcome: 'failed', errorCode, detail: result.error });
  }

  return {
    release: rt.release,
    environment: rt.environment,
    phase,
    allPassed: failedStep === null,
    appliedCount: steps.filter((s) => s.outcome === 'applied').length,
    failedStep,
    errorCode,
    steps,
  };
}

/**
 * Before the traffic switch, read-only. A failure here fails the deploy cleanly, with nothing applied and
 * nothing to roll back — which is the whole point of having two phases.
 *
 * A release with NO steps bound is itself a failure, not a pass. That distinction is the one the composite
 * heartbeat got wrong earlier in this build (`check_critical_schedules` answering `allPass: true` over an empty
 * table), and it is worth more here than anywhere: a preflight that validates nothing and reports success is
 * how a release with no catalogues at all reached production in the first place.
 */
export async function runReleasePreflight(rt: ReleaseRuntime): Promise<ReleaseOutcome> {
  if (rt.steps.length === 0) {
    return {
      release: rt.release,
      environment: rt.environment,
      phase: 'preflight',
      allPassed: false,
      appliedCount: 0,
      failedStep: 'catalogues:none_bound',
      errorCode: 'PLATFORM.RELEASE_PREFLIGHT_FAILED',
      steps: [],
    };
  }
  return runPhase(rt, 'preflight');
}

/** After the traffic switch. A failure here is what triggers `wrangler rollback` (ADR-0032). */
export async function runReleaseSync(rt: ReleaseRuntime): Promise<ReleaseOutcome> {
  if (rt.steps.length === 0) {
    return {
      release: rt.release,
      environment: rt.environment,
      phase: 'sync',
      allPassed: false,
      appliedCount: 0,
      failedStep: 'catalogues:none_bound',
      errorCode: 'PLATFORM.RELEASE_SYNC_FAILED',
      steps: [],
    };
  }
  return runPhase(rt, 'sync');
}
