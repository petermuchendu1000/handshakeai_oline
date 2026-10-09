/**
 * 19's scheduled jobs (19 §7, ADR-0020): each becomes a `platform.schedules` row dispatched through
 * `POST /api/jobs/<job>`, which runs the command as `systemActor(<jobName>)`. Cron times are UTC from 19 §7.
 * The event-triggered jobs of §7 (`render_letter_pdf`, `render_record_pdf`, `resign_codes`, `erase_after_deletion`,
 * `promotion_clock_watch`) run from their events in `subscribers.ts` and have no schedule row.
 */
import { defineJob, type JobDeclaration } from '@pantheons/kernel';
import { EvaluateLevelCriteria } from './commands/evaluate-level-criteria';
import { LapseRecordDescriptions } from './commands/lapse-record-descriptions';
import {
  ExpireShareLinks,
  PurgeEphemeralLinks,
  RebuildLevelProjections,
  RemindDescriptionApprovers,
  VerifySignatureSample,
} from './commands/run-record-housekeeping';
import { AssignLetterSignersSweep, FinaliseSweep, LetterSigningWatch, RefreshEntryFactsSweep } from './commands/run-record-sweeps';
import { RECORD_JOBS } from './commands/_jobs';

export type { JobDeclaration };

const daily = { kind: 'short', environmentScope: 'all' } as const;

export const jobs: readonly JobDeclaration[] = [
  defineJob({ ...daily, jobName: RECORD_JOBS.refreshEntryFacts, cron: '0 1 * * *', maxRuntimeSeconds: 300, isCommitmentCritical: false, command: RefreshEntryFactsSweep, input: () => ({}) }),
  defineJob({ ...daily, jobName: RECORD_JOBS.finaliseSweep, cron: '15 1 * * *', maxRuntimeSeconds: 300, isCommitmentCritical: true, command: FinaliseSweep, input: () => ({}) }),
  defineJob({ ...daily, jobName: RECORD_JOBS.evaluateLevelCriteria, cron: '10 5 * * *', maxRuntimeSeconds: 600, isCommitmentCritical: true, command: EvaluateLevelCriteria, input: () => ({}) }),
  defineJob({ ...daily, jobName: RECORD_JOBS.lapseRecordDescriptions, cron: '10 6 * * *', maxRuntimeSeconds: 120, isCommitmentCritical: true, command: LapseRecordDescriptions, input: () => ({}) }),
  defineJob({ ...daily, jobName: RECORD_JOBS.remindDescriptionApprovers, cron: '0 9 * * 1-5', maxRuntimeSeconds: 60, isCommitmentCritical: false, command: RemindDescriptionApprovers, input: () => ({}) }),
  defineJob({ ...daily, jobName: RECORD_JOBS.assignLetterSigners, cron: '*/30 * * * *', maxRuntimeSeconds: 120, isCommitmentCritical: true, command: AssignLetterSignersSweep, input: () => ({}) }),
  defineJob({ ...daily, jobName: RECORD_JOBS.letterSigningWatch, cron: '0 8 * * 1-5', maxRuntimeSeconds: 120, isCommitmentCritical: true, command: LetterSigningWatch, input: () => ({}) }),
  defineJob({ ...daily, jobName: RECORD_JOBS.expireShareLinks, cron: '5 * * * *', maxRuntimeSeconds: 60, isCommitmentCritical: false, command: ExpireShareLinks, input: () => ({}) }),
  defineJob({ ...daily, jobName: RECORD_JOBS.purgeEphemeralLinks, cron: '0 5 * * *', maxRuntimeSeconds: 120, isCommitmentCritical: false, command: PurgeEphemeralLinks, input: () => ({}) }),
  defineJob({ ...daily, jobName: RECORD_JOBS.rebuildLevelProjections, cron: '40 3 * * *', maxRuntimeSeconds: 300, isCommitmentCritical: true, command: RebuildLevelProjections, input: () => ({}) }),
  defineJob({ ...daily, jobName: RECORD_JOBS.verifySignatureSample, cron: '0 4 * * 1', maxRuntimeSeconds: 300, isCommitmentCritical: true, command: VerifySignatureSample, input: () => ({}) }),
];
