/**
 * Standing's registrations without the `server-only` guard, so tests can load them. Production code imports
 * `@pantheons/standing` (index.ts), which re-exports this file behind the guard.
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';

export const commands: readonly AnyCommandDefinition[] = [] as unknown as readonly AnyCommandDefinition[];
export const queries: readonly QueryDefinition[] = [] as unknown as readonly QueryDefinition[];
export const subscribers = [] as const;
export { jobs, type JobDeclaration } from './jobs';

export { createDecisionRecorder, unwiredDecisionRecorder, type DecisionRecorderDeps, type StandingDecisionRecorder } from './infra/decision-recorder';
export { createEvidenceAttacher, type EvidenceAttacher } from './infra/evidence-attacher';
export { attachEvidenceInputSchema, type AttachEvidenceInput, type AttachedEvidence } from './domain/attach-evidence';
export type { RecordingCommand } from './domain/record-decision';
export { STANDING_ERRORS } from './domain/errors';
