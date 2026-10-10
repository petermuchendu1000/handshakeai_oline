/**
 * @pantheons/comms: module 22. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/comms, never this package.
 *
 * What the composition root wires:
 *   commands, queries   registered in the kernel registries (queries include comms.RenderAuthEmail for 10's hook)
 *   subscribers         comms.notify_from_catalogue (one per catalogue event type), auth-email record, eraser, webhook fan-out
 *   jobs, workflows     schedules; provider-calling jobs are workflows run outside transactions
 *   flows               the application services pages, route handlers and workflows call
 *   adapters            Resend REST (receiving, retrieve), outbound webhook sender
 */
import 'server-only';

export { manifest } from './manifest';
export * from './registry';
export {
  ExportPractitionerData,
  GetDeliverabilityStatus,
  GetInboundMessage,
  GetMessageSnapshot,
  GetNotificationPreferences,
  GetSendCapacity,
  GetWebhookCatalogue,
  ListMessagesForSubject,
  ListNotifications,
  ListTemplates,
  ListWebhookDeliveries,
  ListWebhookEndpoints,
  PreviewTemplate,
  RenderAuthEmail,
  RenderPractitionerNotice,
} from '@pantheons/contracts/comms';

export { commsSystem, type CommsOrigins, type CommsRuntime } from './flows/runtime';
export { composeEmail, publicOrigin, runDeliverMessages } from './flows/deliver-messages';
export { normaliseAddress, signVisitorUnsubscribeToken, verifyVisitorUnsubscribeToken, type VisitorUnsubscribeClaim } from './domain/visitor-unsubscribe';
export { pingEndpoint, registerWebhookEndpoint, rotateWebhookSecret, runDeliverWebhooks } from './flows/webhooks';
export { ingestResendWebhook, rootMessageId, type IngestOutcome } from './flows/resend-webhooks';
export { runReconcileProviderStatus, sendTestMessage, unsubscribeWithToken } from './flows/maintenance';

export { FetchWebhookSender, ResendRestApi } from './infra/resend-api';
export type { AddressHasher, NotificationSignal, ResendApi, WebhookSender } from './domain/ports';

export { COMMS_ERRORS } from './domain/errors';
export { CATEGORIES, PRACTITIONER_CATEGORIES, LAB_CATEGORIES, CATALOGUE_ROWS, type Category, type Channel } from './domain/catalogue';
export { CATEGORY_LABELS } from './domain/render';
export { WEBHOOK_CATALOGUE, WEBHOOK_EVENT_TYPES, type WebhookEventType } from './domain/webhooks';
export { lintTemplate, LINT_RULE_VERSION } from './domain/lint';
