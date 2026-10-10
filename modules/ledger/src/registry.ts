/**
 * 20's registrations without the `server-only` guard, so tests can load them. Production imports `@pantheons/ledger`
 * (index.ts), which re-exports this file behind the guard.
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import { ComputeMetrics, RunDataQualityChecks } from './commands/compute';
import { ExportProjectLedger, ResignArtifacts, SyncMetricConsumers } from './commands/export';
import { ApproveShortfallNote, CompleteFreezeComputation, EditShortfallNote, FreezeQuarter, OpenQuarter, RecomputeFreeze, SignOffFreeze, StartFreezeComputation, WriteShortfallNote } from './commands/freeze';
import { PublishMethodVersion, SubmitMethodVersion } from './commands/method';
import { MarkPublicationReady, MarkRestatementPublished, ProposeRestatement, PublishDuePublications, PublishQuarter, RejectRestatement, Restate, SchedulePublication, UnschedulePublication } from './commands/publish';
import { ActivateDefinitionVersion, ApproveDefinitionVersion, DefineMetric, PublishMetric, RetireMetric, ReturnDefinitionVersion, ReviseMetricDefinition, SubmitDefinitionVersion } from './commands/registry';
import { getCommitmentHealthTiles, getLedgerFigure, getLedgerFigures } from './queries/figures';
import { getFreezePanel, getMetricDetail, getMetricsConsole, getProjectLedger, getPublicLedger, getPublicationArtifact, listPublicationsQuery } from './queries/surfaces';

export const commands: readonly AnyCommandDefinition[] = [
  ComputeMetrics,
  RunDataQualityChecks,
  ExportProjectLedger,
  SyncMetricConsumers,
  ResignArtifacts,
  OpenQuarter,
  StartFreezeComputation,
  CompleteFreezeComputation,
  RecomputeFreeze,
  WriteShortfallNote,
  EditShortfallNote,
  ApproveShortfallNote,
  SignOffFreeze,
  FreezeQuarter,
  SubmitMethodVersion,
  PublishMethodVersion,
  MarkPublicationReady,
  SchedulePublication,
  UnschedulePublication,
  PublishQuarter,
  ProposeRestatement,
  Restate,
  RejectRestatement,
  MarkRestatementPublished,
  PublishDuePublications,
  DefineMetric,
  ReviseMetricDefinition,
  SubmitDefinitionVersion,
  ReturnDefinitionVersion,
  ApproveDefinitionVersion,
  ActivateDefinitionVersion,
  PublishMetric,
  RetireMetric,
] as unknown as readonly AnyCommandDefinition[];

export const queries: readonly QueryDefinition[] = [
  getLedgerFigure,
  getLedgerFigures,
  getCommitmentHealthTiles,
  getPublicLedger,
  getMetricDetail,
  getProjectLedger,
  getMetricsConsole,
  getFreezePanel,
  listPublicationsQuery,
  getPublicationArtifact,
] as unknown as readonly QueryDefinition[];

export { subscribers } from './subscribers';
export { jobs, type JobDeclaration } from './jobs';
export {
  ActivateDefinitionVersion,
  ApproveDefinitionVersion,
  ApproveShortfallNote,
  CompleteFreezeComputation,
  ComputeMetrics,
  DefineMetric,
  EditShortfallNote,
  ExportProjectLedger,
  FreezeQuarter,
  MarkPublicationReady,
  MarkRestatementPublished,
  OpenQuarter,
  ProposeRestatement,
  PublishDuePublications,
  PublishMethodVersion,
  PublishMetric,
  PublishQuarter,
  RecomputeFreeze,
  RejectRestatement,
  ResignArtifacts,
  Restate,
  RetireMetric,
  ReturnDefinitionVersion,
  ReviseMetricDefinition,
  RunDataQualityChecks,
  SchedulePublication,
  SignOffFreeze,
  StartFreezeComputation,
  SubmitDefinitionVersion,
  SubmitMethodVersion,
  SyncMetricConsumers,
  UnschedulePublication,
  WriteShortfallNote,
};
