/**
 * @pantheons/support: module 24. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/support, never this package.
 */
import 'server-only';

export { manifest } from './manifest';
export * from './registry';
export {
  ExportPractitionerData,
  GetAdvocate,
  GetContactOptions,
  GetHelpArticleView,
  GetHelpForPage,
  GetHelpHome,
  GetLabSupport,
  GetPrivacyRequest,
  GetSupportHealth,
  GetSupportQueue,
  GetTicket,
  GetTicketNotificationFacts,
  ListPrivacyRequests,
  ListTickets,
  ListTicketsLinkedTo,
  PreviewTicketContext,
} from '@pantheons/contracts/support';

export { draftAiAnswer, type DraftOutcome, type DraftRequest } from './flows/draft-ai-answer';
export { configureSupport, unavailableBotCheck, unavailableEmailHasher, type SupportPorts } from './flows/configure';
export type { SupportRuntime } from './flows/runtime';
export { WorkersAiAnswerModel, FakeAnswerModel, WORKERS_AI_SUPPORT_MODEL } from './infra/workers-ai-answer-model';
export { unavailableAnswerModel, type BotCheckPort, type EmailHasher, type SupportAnswerModel } from './domain/ports';
export { SUPPORT_ERRORS } from './domain/errors';
export { CONTACT_ROUTES, routeByKey as routeFromCatalogue, type ContactRoute } from './domain/routes';
export { scrubPii, SCRUB_RULE_VERSION } from './domain/scrub';
export { ERASER_CONSUMER } from './commands/erase-account';
