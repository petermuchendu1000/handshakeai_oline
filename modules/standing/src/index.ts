/**
 * @pantheons/standing: module 18. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/standing, never this package.
 *
 * What the composition root wires:
 *   createDecisionRecorder   the kernel command RecordDecision as the CommandEnvironment `decisions` port
 *   createEvidenceAttacher   the kernel command AttachEvidence for flows and route handlers
 *   commands, queries, subscribers, jobs
 */
import 'server-only';

export { manifest } from './manifest';
export * from './registry';
export { configureStanding, unavailableAnchor, unconfiguredAnchors, type StandingPorts, type StandingRuntime } from './flows/runtime';
export { runFlowJob, flowJobNames } from './flows/jobs';
