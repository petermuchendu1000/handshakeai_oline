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
 *      `staffing.issue_ending_notices` and `standing.anchor_chain_day` are in this state, both
 *      commitment-critical; running them as single commands puts a long cross-module operation inside ONE
 *      transaction. Reported to 14 and 18. `platform.execute_retention` was the third until 26's `workflows` were
 *      bound below — retention deletes across every module's tables, so it may never hold one transaction.
 *   4. otherwise the declared command, inside one transaction.
 *
 * `jobDeclarations()` is the release's schedule set, and it unions BOTH declaration sites: `jobs.ts` and the
 * `providerJobs` / `workflows` maps, whose entries carry their own cron and so are schedule declarations in their
 * own right. Reading only the first site leaves seven provider jobs with no schedule row and therefore invisible.
 */
import 'server-only';
import * as comms from '@pantheons/comms';
import * as iam from '@pantheons/iam';
import * as labs from '@pantheons/labs';
import * as pay from '@pantheons/pay';
import * as platform from '@pantheons/platform';
import * as profile from '@pantheons/profile';
import { jobs } from './composition';
import { commsRuntime } from './comms-runtime';
import { getServerEnv } from './env';
import { dataExportRuntime, iamRuntime } from './iam-runtime';
import { labsRuntime } from './labs-runtime';
import { payRuntime } from './pay-runtime';
import { platformRuntime, unboundCatalogues, type ReleasePhase } from './platform-runtime';
import { profileRuntime } from './profile-runtime';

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

/** Provider flows, keyed by job name. Standing's and vetting's are not here: their runtimes are still pending. */
const flows: Readonly<Record<string, JobFlow>> = {
  ...Object.fromEntries(Object.entries(comms.workflows).map(([name, fn]) => [name, (c: string) => (fn as (rt: ReturnType<typeof commsRuntime>, c: string) => Promise<unknown>)(commsRuntime(), c)])),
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
