/**
 * Module 26's registration surface (37 §1): commands, queries, subscribers and jobs. No `server-only`, so tests
 * can load it. The composition root imports `src/index.ts`, which re-exports this.
 */
import type { CommandDefinition, JobDeclaration, QueryDefinition } from '@pantheons/kernel';

import { DispatchDueJobs, RelayOutbox, SyncSchedules } from './commands/dispatch';
import { ExpireAbandonedUploads, QuarantineFile, ResolveQuarantine } from './commands/files';
import { FinishJobRun } from './commands/finish-job-run';
import { RecordConsumerFailure } from './commands/record-consumer-failure';
import { ActivateSlaDefinition, CheckCalendarCoverage, ExplainBreach, SweepClocks, UpsertCalendarHolidays } from './commands/clocks';
import {
  ApproveChange,
  ArchiveFeatureFlag,
  ExpireChangeProposals,
  ProposeChange,
  RejectChange,
  SetConfigParameter,
  SetFeatureFlag,
  SetScheduleEnabled,
  WithdrawChange,
} from './commands/config';
import {
  CheckLegalHold,
  DraftRetentionPolicy,
  ExecuteRetention,
  PlaceLegalHold,
  PublishRetentionPolicy,
  ReleaseLegalHold,
} from './commands/retention';
import {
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
import {
  BumpConfigStamp,
  EraseAnalyticsSubject,
  ForwardAnalytics,
  IndexDocument,
  RecordAnalyticsConsent,
  RemoveDocument,
  TrackEvent,
} from './commands/search-analytics';
import {
  CheckCriticalSchedules,
  EvaluateSlos,
  MarkConsumerDead,
  RequestEventReplay,
  RollupAuditDaily,
  RollupNoopJobRuns,
  SweepStuckJobRuns,
  TriggerJobManually,
} from './commands/ops-tooling';

import {
  businessDaysBetweenQuery,
  computeDueAtQuery,
  getClock,
  getReferenceData,
  getSlaDefinition,
  isUnderLegalHoldQuery,
  listAtRiskClocks,
  listClocksForSubject,
  listSlaDefinitions,
  previewDueAtQuery,
} from './queries/reference';
import {
  getAnalyticsConsent,
  getAuditLog,
  getAuditSummary,
  getAuditTrail,
  getConfigParameter,
  getDeletionReceipt,
  getOpsHealth,
  getServiceStatus,
  getTenantSecurity,
  listChangeProposals,
  listConfigParameters,
  listDeadLetters,
  listDeletionReceipts,
  listIncidents,
  listJobRuns,
  listRetentionPolicies,
  listSchedules,
  listSigningKeys,
  lookupErrorReference,
  search,
  suggestForMissingRoute,
} from './queries/surfaces';
import { deployGuard } from './queries/deploy-guard';

export { manifest } from './manifest';

export const commands = [
  // Events, jobs and the edge
  DispatchDueJobs,
  RelayOutbox,
  SyncSchedules,
  FinishJobRun,
  RecordConsumerFailure,
  MarkConsumerDead,
  RequestEventReplay,
  TriggerJobManually,
  SweepStuckJobRuns,
  CheckCriticalSchedules,
  RollupNoopJobRuns,
  EvaluateSlos,
  // Audit
  RollupAuditDaily,
  // Clocks and calendars
  ActivateSlaDefinition,
  UpsertCalendarHolidays,
  ExplainBreach,
  SweepClocks,
  CheckCalendarCoverage,
  // Flags, configuration and change proposals
  SetConfigParameter,
  SetFeatureFlag,
  ArchiveFeatureFlag,
  SetScheduleEnabled,
  ProposeChange,
  ApproveChange,
  RejectChange,
  WithdrawChange,
  ExpireChangeProposals,
  // Files
  ExpireAbandonedUploads,
  QuarantineFile,
  ResolveQuarantine,
  // Retention
  DraftRetentionPolicy,
  PublishRetentionPolicy,
  PlaceLegalHold,
  ReleaseLegalHold,
  ExecuteRetention,
  CheckLegalHold,
  // Search and analytics
  IndexDocument,
  RemoveDocument,
  RecordAnalyticsConsent,
  TrackEvent,
  ForwardAnalytics,
  EraseAnalyticsSubject,
  BumpConfigStamp,
  // Incidents, maintenance and security
  DeclareIncident,
  PostIncidentUpdate,
  ResolveIncident,
  OpenPayRunIncident,
  ResolvePayRunIncident,
  OpenIntegrityIncident,
  ScheduleMaintenanceWindow,
  ExtendMaintenanceWindow,
  CancelMaintenanceWindow,
  StartMaintenanceWindow,
  CompleteMaintenanceWindow,
  SweepMaintenance,
  SetTenantSecurityProfile,
  RefreshTenantSecurityProfile,
  RecordSecurityAssessment,
  RecordSecurityFinding,
  UpdateSecurityFinding,
  AcceptSecurityRisk,
  RecordBreachAssessment,
] as const satisfies readonly CommandDefinition[];

export const queries = [
  getReferenceData,
  computeDueAtQuery,
  businessDaysBetweenQuery,
  previewDueAtQuery,
  getSlaDefinition,
  listSlaDefinitions,
  getClock,
  listClocksForSubject,
  listAtRiskClocks,
  isUnderLegalHoldQuery,
  getAuditLog,
  getAuditSummary,
  getAuditTrail,
  lookupErrorReference,
  listRetentionPolicies,
  listDeletionReceipts,
  getDeletionReceipt,
  getServiceStatus,
  listIncidents,
  getTenantSecurity,
  listSigningKeys,
  listSchedules,
  listJobRuns,
  listDeadLetters,
  getOpsHealth,
  search,
  suggestForMissingRoute,
  getAnalyticsConsent,
  getConfigParameter,
  listConfigParameters,
  listChangeProposals,
  // The CI-token query endpoint `platform.deploy_guard` (26 §7, ADR-0032 item 3). It is in this registry, not in
  // `jobs.ts`, because it is not a schedule: nothing dispatches it, `deploy-production.yml` reads it.
  deployGuard,
] as const satisfies readonly QueryDefinition[];

export { subscribers } from './subscribers';
export { jobs } from './jobs';
export type { CommandDefinition, JobDeclaration, QueryDefinition };
