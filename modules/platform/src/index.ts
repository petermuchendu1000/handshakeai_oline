/**
 * @pantheons/platform: module 26. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/platform, never this package.
 *
 * Platform is the shared kernel: besides its own commands it exports the adapters every CommandEnvironment is
 * built from (outbox emit, parameter reader, flags client) and the request-pipeline and job primitives the
 * composition root wires (26 §4.1, §4.4, §4.8, §4.9).
 */
import 'server-only';

export { commands, jobs, manifest, queries, subscribers } from './registry';

export { FinishJobRun } from './commands/finish-job-run';
export { RecordConsumerFailure } from './commands/record-consumer-failure';
export { ActivateSlaDefinition, CheckCalendarCoverage, ExplainBreach, SweepClocks, UpsertCalendarHolidays } from './commands/clocks';
export { ApproveChange, ArchiveFeatureFlag, ExpireChangeProposals, ProposeChange, RejectChange, SetConfigParameter, SetFeatureFlag, SetScheduleEnabled, WithdrawChange } from './commands/config';
export { CheckLegalHold, DraftRetentionPolicy, ExecuteRetention, PlaceLegalHold, PublishRetentionPolicy, ReleaseLegalHold } from './commands/retention';
export { BumpConfigStamp, EraseAnalyticsSubject, ForwardAnalytics, IndexDocument, RecordAnalyticsConsent, RemoveDocument, TrackEvent } from './commands/search-analytics';
export { CheckCriticalSchedules, EvaluateSlos, MarkConsumerDead, RequestEventReplay, RollupAuditDaily, RollupNoopJobRuns, SweepStuckJobRuns, TriggerJobManually } from './commands/ops-tooling';
export { DispatchDueJobs, RelayOutbox, SyncSchedules } from './commands/dispatch';
export { ExpireAbandonedUploads, QuarantineFile, ResolveQuarantine } from './commands/files';
export { criticalJobNames, runDispatchTick, type DispatchClaim, type DispatchRuntime, type TickOutcome } from './flows/dispatch';
export { runReleasePreflight, runReleaseSync, type ReleaseOutcome, type ReleaseRuntime, type ReleaseStep, type ReleaseStepResult } from './flows/release';
export { BATCHES_PER_PASS, executeRetentionFlow, MAX_PASSES, type RetentionFlowOutcome, type RetentionFlowRuntime } from './flows/retention';
export { workflows, type PlatformRuntime } from './workflows';
export { CronInvalidError, firesAt, nextFireAfter, parseCron, slotKey } from './domain/cron';
export {
  AcceptSecurityRisk,
  CancelMaintenanceWindow,
  CompleteMaintenanceWindow,
  DeclareIncident,
  ExtendMaintenanceWindow,
  OpenIntegrityIncident,
  OpenPayRunIncident,
  PostIncidentUpdate,
  RecordBreachAssessment,
  RecordSecurityAssessment,
  RecordSecurityFinding,
  RefreshTenantSecurityProfile,
  ResolveIncident,
  ResolvePayRunIncident,
  ScheduleMaintenanceWindow,
  SetTenantSecurityProfile,
  StartMaintenanceWindow,
  SweepMaintenance,
  UpdateSecurityFinding,
} from './commands/status';

export { businessDaysBetween, computeDueAt, getCalendar, listCalendars, listHolidays, CONTRACTING_ENTITY_CALENDAR_CODE } from './infra/calendars';
export { decideTrack, findEventSpec, ANALYTICS_EVENTS, propertyNameIsForbidden } from './domain/analytics';
export { lintPublicNote, pathTokens, NOTE_MAX_CHARS } from './domain/text-lint';
export { PLATFORM_ERRORS, platformErrorFromDatabase } from './domain/errors';

export { createEmit, PgOutboxWriter, type EmitOptions } from './infra/outbox';
export { numberParameter, PgParameterReader } from './infra/parameters';
export { PgFlagsClient } from './infra/flags';
export {
  checkRateLimit,
  claimIdempotencyKey,
  completeIdempotencyKey,
  pgIdempotencyStore,
  recordErrorReference,
  type IdempotencyClaim,
  type RateLimitDecision,
} from './infra/request-pipeline';
export { claimCallerJobRun, loadJobRun, startJobRun, type JobRun } from './infra/job-runs';
export { deliverEvent, loadOutboxEvent, type ConsumerOutcome, type DeliveryPorts, type SubscriberRegistration } from './infra/delivery';
export { evaluateFlagRules, flagRulesV1Schema, type FlagRulesV1, type FlagSubject } from './domain/flags';
export {
  BACKUP_ALLOWED_JOBS,
  CI_ALLOWED_JOBS,
  issuerMayCall,
  mintJobToken,
  peekIssuer,
  verifyJobToken,
  type JobTokenFailure,
  type JobTokenIssuer,
  type JobTokenPayload,
} from './domain/job-token';
