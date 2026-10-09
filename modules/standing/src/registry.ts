/**
 * Standing's registrations without the `server-only` guard, so tests can load them. Production code imports
 * `@pantheons/standing` (index.ts), which re-exports this file behind the guard.
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import { RecordChainAnchorResults } from './commands/record-chain-anchor-results';
import { RecordOtsUpgrade } from './commands/record-ots-upgrade';
import { RequestChainAnchors } from './commands/request-chain-anchors';
import { SealChainDay } from './commands/seal-chain-day';
import { VerifyChain } from './commands/verify-chain';
import { runChainAnchoring } from './flows/chain-anchoring';
import { getConflictRules } from './queries/get-conflict-rules';
import { getDecisionRecord } from './queries/get-decision-record';
import { getDecisionTrail } from './queries/get-decision-trail';
import { listPendingOtsUpgrades } from './queries/list-pending-ots-upgrades';
import { listReasonCodes } from './queries/list-reason-codes';
import { listRecentDecisions } from './queries/list-recent-decisions';
import { verifyChainDay } from './queries/verify-chain-day';

export const commands: readonly AnyCommandDefinition[] = [
  SealChainDay,
  RequestChainAnchors,
  RecordChainAnchorResults,
  RecordOtsUpgrade,
  VerifyChain,
] as unknown as readonly AnyCommandDefinition[];

export const queries: readonly QueryDefinition[] = [
  listReasonCodes,
  getDecisionRecord,
  getDecisionTrail,
  listRecentDecisions,
  verifyChainDay,
  getConflictRules,
  listPendingOtsUpgrades,
] as unknown as readonly QueryDefinition[];

export const subscribers = [] as const;
export { jobs, type JobDeclaration } from './jobs';

/** Jobs of kind `workflow`: the flow the jobs Worker runs (each step its own transaction). */
export const workflows = { 'standing.anchor_chain_day': runChainAnchoring } as const;

export { RecordChainAnchorResults, RecordOtsUpgrade, RequestChainAnchors, SealChainDay, VerifyChain, runChainAnchoring };
export type { StandingRuntime } from './flows/runtime';
export type { AnchorOutcome, TimestampAnchorPort } from './domain/ports';
export { FreeTsaAnchor, OpenTimestampsAnchor, webSha256 } from './infra/anchor-providers';
export { ListPendingOtsUpgrades } from './queries/descriptors';

export { createDecisionRecorder, unwiredDecisionRecorder, type DecisionRecorderDeps, type StandingDecisionRecorder } from './infra/decision-recorder';
export { createEvidenceAttacher, type EvidenceAttacher } from './infra/evidence-attacher';
export { attachEvidenceInputSchema, type AttachEvidenceInput, type AttachedEvidence } from './domain/attach-evidence';
export type { RecordingCommand } from './domain/record-decision';
export { STANDING_ERRORS } from './domain/errors';
