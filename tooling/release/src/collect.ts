/**
 * Reads this release's catalogues out of its own code, so the manifest describes the artefact being built rather
 * than a document (33 §11.3: "schedules (`jobs.ts`), flags (`flags.ts`) …").
 *
 * It imports the module packages the way `tooling/seed` does (a tooling package may; see 33 §2.3 and
 * `tooling/seed/package.json`), under `--conditions=react-server` because every module index is `server-only`.
 *
 * TWO MIRRORS, named here because a mirror is the thing that drifts:
 *   1. `collectSchedules()` unions the SAME two declaration sites as `jobDeclarations()` in
 *      `apps/web/src/server/job-dispatch.ts` — the 17 modules' `jobs.ts` (the composition root's registry,
 *      `composition.ts`: `[...iam.jobs, ...profile.jobs, …, ...platformJobs]`) and the provider-only maps that
 *      carry their own cron. Reading only the first site leaves seven provider jobs with no schedule row, which
 *      is the defect that file's header describes. The stand-ins for a provider-only entry
 *      (`kind: 'workflow'`, 300 s, not commitment-critical) are that file's, copied, not chosen here.
 *   2. `unboundCatalogues()` repeats the two entries of `apps/web/src/server/platform-runtime.ts`, so the manifest
 *      and the release outcome give the operator the same two reasons.
 */
import * as comms from '@pantheons/comms';
import * as content from '@pantheons/content';
import * as delivery from '@pantheons/delivery';
import * as iam from '@pantheons/iam';
import * as labs from '@pantheons/labs';
import * as ledger from '@pantheons/ledger';
import * as ops from '@pantheons/ops';
import * as pay from '@pantheons/pay';
import * as platform from '@pantheons/platform';
import * as profile from '@pantheons/profile';
import * as quality from '@pantheons/quality';
import * as record from '@pantheons/record';
import * as staffing from '@pantheons/staffing';
import * as standing from '@pantheons/standing';
import * as support from '@pantheons/support';
import * as vetting from '@pantheons/vetting';
import * as work from '@pantheons/work';
import { PLUGINS } from '@pantheons/work/client';
import type { FlagDeclaration } from '@pantheons/kernel';
import type {
  ManifestBriefType,
  ManifestContactRoute,
  ManifestFlag,
  ManifestNotificationType,
  ManifestSchedule,
  UnboundCatalogue,
} from './manifest.ts';

/** `job-dispatch.ts` `PROVIDER_ONLY_MAX_RUNTIME_SECONDS`, copied with its reason. */
const PROVIDER_ONLY_MAX_RUNTIME_SECONDS = 300;

export function collectSchedules(): ManifestSchedule[] {
  const out = new Map<string, ManifestSchedule>();
  // `composition.ts` line "export const jobs = new Map([...iam.jobs, …])", in its order.
  const declared = [
    ...iam.jobs, ...profile.jobs, ...work.jobs, ...standing.jobs, ...vetting.jobs, ...ops.jobs, ...labs.jobs,
    ...comms.jobs, ...staffing.jobs, ...support.jobs, ...record.jobs, ...ledger.jobs, ...quality.jobs,
    ...delivery.jobs, ...pay.jobs, ...content.jobs, ...platform.jobs,
  ];
  for (const j of declared) {
    out.set(j.jobName, {
      jobName: j.jobName,
      cron: j.cron,
      kind: j.kind,
      maxRuntimeSeconds: j.maxRuntimeSeconds,
      isCommitmentCritical: j.isCommitmentCritical,
      environmentScope: j.environmentScope,
      ownerModule: j.jobName.split('.')[0] ?? '',
    });
  }
  // `job-dispatch.ts` `providerOnly`: 17's six provider jobs are in `jobs.ts` as well, so they are not repeated.
  const providerOnly: readonly {
    readonly name: string;
    readonly cron: string;
    readonly scope?: 'production' | 'all';
    readonly critical?: boolean;
  }[] = [
    ...Object.entries(profile.providerJobs).map(([name, j]) => ({ name, cron: j.cron })),
    ...Object.entries(labs.providerJobs).map(([name, j]) => ({ name, cron: j.cron, scope: j.environmentScope })),
    ...Object.entries(iam.providerJobs).map(([name, j]) => ({ name, cron: j.cron, scope: j.environmentScope })),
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
      ownerModule: entry.name.split('.')[0] ?? '',
    });
  }
  return [...out.values()];
}

/**
 * The declared flags of every module that declares any. `work` and `pay` are the only two, which is the same set
 * `declaredFlagKeys()` in `apps/web/src/server/platform-runtime.ts` builds the release's flag check from.
 */
export function collectFlags(): ManifestFlag[] {
  // `defineFlags` is generic over a const object, so each module's export is narrowed to its own literal shape;
  // `FlagDeclaration` is the declared contract and the only thing read here.
  const declarations: Record<string, FlagDeclaration> = { ...work.flags, ...pay.flags };
  return Object.entries(declarations).map(([key, f]) => ({
    key,
    kind: f.kind,
    owner: f.owner,
    default: f.default,
    description: f.description,
    ...(f.removeBy === undefined ? {} : { removeBy: f.removeBy }),
    ...(f.safeState === undefined ? {} : { safeState: f.safeState }),
    ...(f.pages === undefined ? {} : { pages: [...f.pages] }),
  }));
}

export function collectBriefTypes(): ManifestBriefType[] {
  return PLUGINS.map((p) => ({
    code: p.code,
    version: p.version,
    major: p.major,
    rendererKey: p.rendererKey,
    validatorKey: p.validatorKey,
  }));
}

export function collectNotificationTypes(): ManifestNotificationType[] {
  return comms.CATALOGUE_ROWS.map((r) => ({
    key: r.key,
    status: r.status,
    defaultChannels: [...r.defaultChannels],
    allowedChannels: [...r.allowedChannels],
    commitments: [...r.commitments],
  }));
}

export function collectContactRoutes(): ManifestContactRoute[] {
  return support.CONTACT_ROUTES.map((r) => ({
    key: r.key,
    audience: r.audience,
    slaClockCode: r.slaClockCode,
    defaultTeam: r.defaultTeam,
  }));
}

/**
 * The two parts of 33 §11.3's list this release cannot carry, with the reasons `platform-runtime.ts` already
 * gives for not binding their sync steps. They are reported rather than shipped empty, because an empty part
 * would be validated, applied and reported as a success over nothing.
 */
export function unboundCatalogues(): UnboundCatalogue[] {
  return [
    {
      catalogue: "20's metric consumers (33 §11.3 “Ledger metric keys used by pages”)",
      command: 'ledger.SyncMetricConsumers',
      reason:
        'ledger.SyncMetricConsumers takes {metricKey, pageId, component, surface, source} per consumer and refuses an unknown key with LEDGER.UNKNOWN_KEY. Nothing seeds ledger.metric_definitions in any environment and DefineMetric is a staff command, so every key scanned out of the pages would be unknown; pageId and component are not derivable from the page source either. apps/web/src/server/platform-runtime.ts leaves the step unbound for the same reason.',
    },
    {
      catalogue: "23's content manifest (33 §11.3 “content manifest”)",
      command: 'content.SyncContentRelease',
      reason:
        'content.manifestEntrySchema requires per-document facts the repository does not hold: audience, type, reviewByOn and an owner or approver identity (apps/web/content/pages/*.json carry pageId, meta and body only), and the command refuses an empty manifest with CONTENT.MANIFEST_INVALID and a missing approver with CONTENT.APPROVER_UNKNOWN. 23 §7 also wants a content failure to block the NEXT deploy rather than roll this one back, which the release flow cannot express.',
    },
  ];
}
