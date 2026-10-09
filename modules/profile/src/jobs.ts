/**
 * Module 11's scheduled jobs (11 §7; ADR-0020; R-141 jittered minutes for daily jobs). Each runs its command as
 * `systemActor(jobName)` through `POST /api/jobs/<job>`. Jobs whose work calls a provider (parse, registry lookup,
 * registry health, identity reconciliation, vendor deletion) also declare the flow in `providerJobs`: the jobs route
 * runs the DB-only command today and needs to call the flow (reported: the kernel `JobDeclaration` has no flow slot).
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import { CleanupSupersededCvs, CLEANUP_CV_JOB, TimeOutCvParses } from './commands/cv';
import { EXPIRE_BGC_JOB, ExpireBackgroundChecks } from './commands/background-checks';
import { AbandonStaleIdentitySessions } from './commands/identity';
import { RebuildPoolIndex, REFRESH_POOL_JOB } from './commands/pii-and-pool';
import { CHECK_REGISTRY_HEALTH_JOB } from './commands/taxonomy';
import { ExpireCredential, EXPIRE_CREDENTIALS_JOB, RecheckCredentials, RECHECK_CREDENTIALS_JOB } from './commands/verification-desk';
import { ResumeExpiredPauses, RESUME_LOOKING_JOB } from './commands/work-and-availability';
import { checkRegistryHealth, purgeVendorData, reconcileIdentity, runCvParses, runRegistryLookups } from './flows/profile-flows';
import type { ProfileRuntime } from './flows/runtime';

const daily = { kind: 'short' as const, maxRuntimeSeconds: 120, isCommitmentCritical: false, environmentScope: 'all' as const };

export const jobs: readonly JobDeclaration[] = [
  defineJob({ jobName: 'profile.parse_cv', cron: '* * * * *', kind: 'workflow', maxRuntimeSeconds: 300, isCommitmentCritical: false, environmentScope: 'all', command: TimeOutCvParses, input: () => ({ batchSize: 100 }) }),
  defineJob({ jobName: EXPIRE_CREDENTIALS_JOB, cron: '15 2 * * *', ...daily, isCommitmentCritical: true, command: ExpireCredential, input: () => ({ batchSize: 200 }) }),
  defineJob({ jobName: RECHECK_CREDENTIALS_JOB, cron: '45 2 * * *', ...daily, command: RecheckCredentials, input: () => ({}) }),
  defineJob({ jobName: 'profile.reconcile_identity_sessions', cron: '*/10 * * * *', kind: 'short', maxRuntimeSeconds: 120, isCommitmentCritical: false, environmentScope: 'all', command: AbandonStaleIdentitySessions, input: () => ({ batchSize: 100 }) }),
  defineJob({ jobName: RESUME_LOOKING_JOB, cron: '5 * * * *', kind: 'short', maxRuntimeSeconds: 60, isCommitmentCritical: false, environmentScope: 'all', command: ResumeExpiredPauses, input: () => ({ batchSize: 200 }) }),
  defineJob({ jobName: REFRESH_POOL_JOB, cron: '0 4 * * *', ...daily, maxRuntimeSeconds: 300, command: RebuildPoolIndex, input: (run) => ({ afterId: typeof run.payload['after_id'] === 'string' ? run.payload['after_id'] : null, batchSize: 500 }) }),
  defineJob({ jobName: CLEANUP_CV_JOB, cron: '0 5 * * 0', ...daily, command: CleanupSupersededCvs, input: () => ({ batchSize: 200 }) }),
  defineJob({ jobName: EXPIRE_BGC_JOB, cron: '20 2 * * *', ...daily, command: ExpireBackgroundChecks, input: () => ({ batchSize: 200 }) }),
];

/** Provider-calling job bodies (flows), keyed by job name; each returns its run summary. */
export const providerJobs: Readonly<Record<string, { cron: string; run: (rt: ProfileRuntime, correlationId: string) => Promise<unknown> }>> = {
  'profile.parse_cv': { cron: '* * * * *', run: (rt, c) => runCvParses(rt, c) },
  'profile.run_registry_lookup': { cron: '*/5 * * * *', run: (rt, c) => runRegistryLookups(rt, c) },
  [CHECK_REGISTRY_HEALTH_JOB]: { cron: '*/15 * * * *', run: (rt, c) => checkRegistryHealth(rt, c, 5000) },
  'profile.reconcile_identity_sessions': { cron: '*/10 * * * *', run: (rt, c) => reconcileIdentity(rt, c) },
  'profile.purge_vendor_identity_data': { cron: '30 3 * * *', run: (rt, c) => purgeVendorData(rt, c) },
};
