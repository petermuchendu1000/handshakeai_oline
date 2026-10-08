/**
 * @pantheons/platform: module 26. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/platform, never this package.
 *
 * Platform is the shared kernel: besides its own commands it exports the adapters every CommandEnvironment is
 * built from (outbox emit, parameter reader, flags client) and the request-pipeline and job primitives the
 * composition root wires (26 §4.1, §4.4, §4.8, §4.9).
 */
import 'server-only';

export { manifest } from './manifest';

export { FinishJobRun } from './commands/finish-job-run';
export { RecordConsumerFailure } from './commands/record-consumer-failure';

export { createEmit, PgOutboxWriter, type EmitOptions } from './infra/outbox';
export { numberParameter, PgParameterReader } from './infra/parameters';
export { PgFlagsClient } from './infra/flags';
export {
  checkRateLimit,
  claimIdempotencyKey,
  completeIdempotencyKey,
  recordErrorReference,
  type IdempotencyClaim,
  type RateLimitDecision,
} from './infra/request-pipeline';
export { loadJobRun, startJobRun, type JobRun } from './infra/job-runs';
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
