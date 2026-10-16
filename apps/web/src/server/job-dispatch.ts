/**
 * One answer to "how does this job run", for both doors into module job code: `POST /api/jobs/<job>` (a single job
 * by name) and `POST /api/dispatch` (the minute tick claiming due slots). Having each door decide for itself is
 * what let `comms.deliver_messages` be dispatchable as a plain command — it would have reported `succeeded` while
 * sending no mail at all, because its provider flow was never called (26 §4.4, ADR-0020).
 *
 * Resolution order, and why it is this order:
 *   1. a registered module flow wins. `profile.reconcile_identity_sessions` is declared `kind: 'short'` yet has a
 *      flow, and 11's own header says the route "needs to call the flow"; honouring `kind` there would run the
 *      DB-only command and silently skip the provider reconciliation. The flow is the truth until the kernel
 *      `JobDeclaration` gains a flow slot (reported by 11 and 13).
 *   2. no declaration and no flow → `not_declared`: a schedule row for a job this release does not carry.
 *   3. declared `kind: 'workflow'` with no flow registered → `workflow_flow_missing`, refused rather than run.
 *      No job is in that state any more. `platform.execute_retention` left it when 26's `workflows` were bound
 *      below (retention deletes across every module's tables, so it may never hold one transaction), and
 *      `staffing.issue_ending_notices` and `standing.anchor_chain_day` left it when 14's and 18's flows were bound
 *      — both commitment-critical, and both dead while refused: no ending notice was delivered (C2's notice
 *      period, `docs/runbooks/RB-FT3-ending-notice.md`) and no Decision Record chain day was anchored (C6, C21).
 *      The clause stays because the next `kind: 'workflow'` declaration without a flow must still be refused
 *      rather than run as one long transaction.
 *   4. otherwise the declared command, inside one transaction.
 *
 * `jobDeclarations()` is the release's schedule set, and it unions BOTH declaration sites: `jobs.ts` and the
 * `providerJobs` / `workflows` maps, whose entries carry their own cron and so are schedule declarations in their
 * own right. Reading only the first site leaves seven provider jobs with no schedule row and therefore invisible.
 */
import 'server-only';
import type { Result } from '@pantheons/kernel';
import * as comms from '@pantheons/comms';
import * as iam from '@pantheons/iam';
import * as labs from '@pantheons/labs';
import * as pay from '@pantheons/pay';
import * as platform from '@pantheons/platform';
import * as profile from '@pantheons/profile';
import * as staffing from '@pantheons/staffing';
import * as standing from '@pantheons/standing';
import { jobs } from './composition';
import { commsRuntime } from './comms-runtime';
import { getServerEnv } from './env';
import { dataExportRuntime, iamRuntime } from './iam-runtime';
import { labsRuntime } from './labs-runtime';
import { payRuntime } from './pay-runtime';
import { platformRuntime, unboundCatalogues, type ReleasePhase } from './platform-runtime';
import { profileRuntime } from './profile-runtime';
import { staffingRuntime } from './staffing-runtime';
import { standingRuntime } from './standing-runtime';

/** A module flow that runs OUTSIDE any transaction and opens its own short ones per command (00 §10, 26 §4.6). */
export type JobFlow = (correlationId: string) => Promise<unknown>;

/** The declaration shape the composition root's registry actually holds (the kernel's, via each module's re-export). */
export type RegisteredJob = NonNullable<ReturnType<typeof jobs.get>>;

export type ResolvedJob =
  | { readonly path: 'workflow'; readonly run: JobFlow; readonly declaration: RegisteredJob | null }
  | { readonly path: 'command'; readonly declaration: RegisteredJob }
  | { readonly path: 'refuse'; readonly reason: 'not_declared' | 'workflow_flow_missing' };

/**
 * 26's own registered flows (`platform.workflows`), bound to one `PlatformRuntime`: the retention sweep and both
 * phases of the two-phase release (ADR-0032). They belong in this map like every other module's, and until they
 * were here `platform.execute_retention` was refused as `workflow_flow_missing` at `POST /api/jobs/<job>` and the
 * dispatch route carried a private overlay of its own — an overlay that duplicates the real map is the next thing
 * to drift, so it is gone.
 *
 * The release outcome is returned with `unboundCatalogues` appended: the flow reports the steps it ran, and this
 * says which catalogues this release does not carry at all, so a short step list can never read as a complete one.
 */
function platformFlow(name: string, fn: (rt: platform.PlatformRuntime) => Promise<unknown>): JobFlow {
  return async (correlationId: string): Promise<unknown> => {
    // `platform.release_preflight` is the read-only phase; every other flow of 26 applies.
    const phase: ReleasePhase = name === 'platform.release_preflight' ? 'preflight' : 'sync';
    const input = { correlationId, phase, declarations: jobDeclarations() };
    const outcome = await fn(platformRuntime(input));
    if (name === 'platform.execute_retention') return outcome;
    return { ...(outcome as Record<string, unknown>), unboundCatalogues: unboundCatalogues(input) };
  };
}

/**
 * A flow that answers with a kernel `Result`, flattened to the plain `{ …summary, errorCode }` shape.
 *
 * Why here, and why it is not cosmetic: only ONE of the two doors unwraps a Result. `POST /api/jobs/<job>` does
 * (`isResultLike`), and `POST /api/dispatch` — the minute tick that actually holds every cron, including
 * `standing.anchor_chain_day`'s — does not: it reads `errorCode` off the returned object. So a failed anchoring
 * run would have been stored as `{ ok: false, error: … }` with status `succeeded`, which is the same false green
 * `comms.deliver_messages` taught this file about. Flattening in the one place that answers "how does this job
 * run" for both doors makes them agree without giving 18 a second return shape, and keeps the summary: the error's
 * `details` carry what the pass DID manage before the step that refused (`runChainAnchoring`'s `AnchoringSummary`).
 *
 * The same flattening is owed to the Result-returning flows of comms, pay, profile, labs and iam, which have the
 * same false green on the dispatch door. They are left alone here and reported: each needs its own module's
 * summary keys read first, and `errorCode` must not collide with a key one of them already uses.
 */
/** A flow that returns a kernel `Result` (comms' workflows and most provider jobs) vs one returning a summary. */
function isResultLike(v: unknown): v is { ok: boolean; value?: unknown; error?: { code?: string } } {
  return typeof v === 'object' && v !== null && 'ok' in v && typeof (v as { ok: unknown }).ok === 'boolean';
}

/**
 * What a flow's return value means for the job run: the summary to store, and the error code that makes the run
 * `failed`. Both doors call this, and that is the point.
 *
 * The two doors used to decide it separately. `POST /api/jobs/<job>` unwrapped a kernel `Result`;
 * `POST /api/dispatch` — the minute tick that holds EVERY cron — did not. It spread the returned object and read
 * `errorCode` off it, and a `Result` failure is `{ ok: false, error: … }` with no `errorCode`, so `failure` stayed
 * null and `FinishJobRun` recorded **`succeeded`**. Every Result-returning flow was therefore reported as a
 * success on the only door that actually runs it on a schedule: comms' (including `comms.deliver_messages`,
 * commitment-critical), pay's, profile's, labs' and iam's. A-29 and the H3 heartbeat would have shown a healthy
 * dispatcher while no mail was sent.
 *
 * Fixing the door rather than each module is deliberate: flattening thirty flows one at a time needs every
 * module's summary keys checked for an `errorCode` collision, and leaves the asymmetry that caused this in place.
 * One helper, both doors, no module changed.
 */
export function jobFlowOutcome(result: unknown, unavailableCode: string): { output: Record<string, unknown>; failure: string | null } {
  if (isResultLike(result)) {
    return result.ok
      ? { output: (result.value ?? {}) as Record<string, unknown>, failure: null }
      : { output: {}, failure: result.error?.code ?? unavailableCode };
  }
  const output = (result ?? {}) as Record<string, unknown>;
  /*
   * A flow that reports its own failure inside its summary (the release phases: `allPassed: false` with an
   * `errorCode`) must fail the RUN, not just say so in the body — CI decides on the HTTP status and
   * `deploy-production.yml` rolls back only when the sync step fails.
   */
  const errorCode = (output as { errorCode?: unknown }).errorCode;
  return { output, failure: typeof errorCode === 'string' ? errorCode : null };
}

export function flattenResult<T>(run: (correlationId: string) => Promise<Result<T>>): JobFlow {
  return async (correlationId: string): Promise<unknown> => {
    const outcome = await run(correlationId);
    if (outcome.ok) return { ...(outcome.value as object), errorCode: null };
    // `errorCode` and `refCode` last: a `details` key may not overwrite the cause or the reference.
    return { ...(outcome.error.details ?? {}), refCode: outcome.error.refCode, errorCode: outcome.error.code };
  };
}

/** Provider flows, keyed by job name. Vetting's is not here: its runtime is still pending. */
const flows: Readonly<Record<string, JobFlow>> = {
  ...Object.fromEntries(Object.entries(comms.workflows).map(([name, fn]) => [name, (c: string) => (fn as (rt: ReturnType<typeof commsRuntime>, c: string) => Promise<unknown>)(commsRuntime(), c)])),
  /*
   * 14's `IssueEndingNoticesWorkflow` (14 §4.10, §7, R-134) and 18's anchoring Workflow (18 §4.7, 31 §6.4). Both
   * are `kind: 'workflow'` declarations that had no flow, so both were refused — which is why no ending notice
   * reached a practitioner and no chain day was anchored. Each takes its module's runtime, exactly as comms' and
   * pay's do: the flow holds the ORDER of the steps and the per-item isolation, the runtime holds the one
   * transaction per step (`runCommand` / `runQuery`) and the provider ports.
   */
  ...Object.fromEntries(Object.entries(staffing.workflows).map(([name, fn]) => [name, (c: string) => fn(staffingRuntime(), c)])),
  ...Object.fromEntries(Object.entries(standing.workflows).map(([name, fn]) => [name, flattenResult((c: string) => fn(standingRuntime(), c))])),
  ...Object.fromEntries(Object.entries(profile.providerJobs).map(([name, j]) => [name, (c: string) => j.run(profileRuntime(), c)])),
  ...Object.fromEntries(Object.entries(labs.providerJobs).map(([name, j]) => [name, (c: string) => j.run(labsRuntime(), c)])),
  ...Object.fromEntries(Object.entries(pay.providerJobs).map(([name, j]) => [name, (c: string) => j.run(payRuntime(), c)])),
  // 10's first-admin sweep needs the app origin, because the accept link has to land on a host an invitee
  // who has never signed in can actually sign in on (10 §4.4 item 1).
  ...Object.fromEntries(
    Object.entries(iam.providerJobs).map(([name, j]) => [
      name,
      (c: string) => j.run(iamRuntime(), c, { acceptUrlBase: getServerEnv().APP_ORIGIN ?? '' }),
    ]),
  ),
  ...Object.fromEntries(
    Object.entries(platform.workflows).map(([name, fn]) => [name, platformFlow(name, fn as (rt: platform.PlatformRuntime) => Promise<unknown>)]),
  ),
  // 10's `DataExportWorkflow` (10 §4.8): a flow, because it calls every module's exporter and then writes an
  // object to a bucket. `dataExportRuntime()` binds the exporter list, which a flow cannot import itself.
  ...Object.fromEntries(Object.entries(iam.workflows).map(([name, w]) => [name, (c: string) => w.run(dataExportRuntime(), c)])),
};

export function resolveJob(jobName: string): ResolvedJob {
  const declaration = jobs.get(jobName) ?? null;
  const run = flows[jobName];
  if (run) return { path: 'workflow', run, declaration };
  if (!declaration) return { path: 'refuse', reason: 'not_declared' };
  if (declaration.kind === 'workflow') return { path: 'refuse', reason: 'workflow_flow_missing' };
  return { path: 'command', declaration };
}

export interface JobScheduleDeclaration {
  readonly jobName: string;
  readonly cron: string;
  readonly kind: 'short' | 'workflow';
  readonly maxRuntimeSeconds: number;
  readonly isCommitmentCritical: boolean;
  readonly environmentScope: 'production' | 'all';
  readonly ownerModule: string;
}

/**
 * The runtime a provider-only entry cannot state, because its map has no slot for it. `isCommitmentCritical` stays
 * false rather than claiming a promise the module never declared, and 300s matches the longest runtime 11 gives its
 * own `kind: 'workflow'` job. Both become the module's to state once the kernel declaration carries a flow.
 */
const PROVIDER_ONLY_MAX_RUNTIME_SECONDS = 300;

/** Every schedule this release declares, from both declaration sites, de-duplicated by job name. */
export function jobDeclarations(): JobScheduleDeclaration[] {
  const out = new Map<string, JobScheduleDeclaration>();
  for (const j of jobs.values()) {
    out.set(j.jobName, {
      jobName: j.jobName,
      cron: j.cron,
      kind: j.kind,
      maxRuntimeSeconds: j.maxRuntimeSeconds,
      isCommitmentCritical: j.isCommitmentCritical,
      environmentScope: j.environmentScope,
      ownerModule: j.jobName.split('.')[0] as string,
    });
  }
  // 17 is absent on purpose: all six of its provider jobs are declared in `jobs.ts` as well, so the loop above
  // already carries them with the module's own runtime and criticality rather than this file's stand-ins.
  const providerOnly: readonly { readonly name: string; readonly cron: string; readonly scope?: 'production' | 'all'; readonly critical?: boolean }[] = [
    ...Object.entries(profile.providerJobs).map(([name, j]) => ({ name, cron: j.cron })),
    ...Object.entries(labs.providerJobs).map(([name, j]) => ({ name, cron: j.cron, scope: j.environmentScope })),
    ...Object.entries(iam.providerJobs).map(([name, j]) => ({ name, cron: j.cron, scope: j.environmentScope })),
    // 10's export workflow states its own criticality: the 48-hour promise is C15's (10 §7).
    ...Object.entries(iam.workflows).map(([name, w]) => ({ name, cron: w.cron, scope: w.environmentScope, critical: w.isCommitmentCritical })),
  ];
  for (const entry of providerOnly) {
    if (out.has(entry.name)) continue;
    out.set(entry.name, {
      jobName: entry.name,
      cron: entry.cron,
      kind: 'workflow',
      maxRuntimeSeconds: PROVIDER_ONLY_MAX_RUNTIME_SECONDS,
      isCommitmentCritical: entry.critical ?? false,
      environmentScope: entry.scope ?? 'all',
      ownerModule: entry.name.split('.')[0] as string,
    });
  }
  return [...out.values()];
}
