/**
 * 22's registrations without the `server-only` guard, so tests can load them. Production code imports
 * `@pantheons/comms` (index.ts), which re-exports this file behind the guard.
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import { ApplyProviderStatus } from './commands/apply-provider-status';
import { DisableWebhookEndpoint, EnableWebhookEndpoint, RevokeWebhookEndpoint } from './commands/change-webhook-endpoint';
import { DeliverMessage } from './commands/deliver-message';
import { DeliverWebhook } from './commands/deliver-webhook';
import { EraseAccountData } from './commands/erase-account';
import { FanOutWebhooks } from './commands/fan-out-webhooks';
import { CheckLintDrift, ExpireReplyRoutes, SweepDeferred, SyncCatalogue, WatchRightsDelivery } from './commands/jobs-maintenance';
import { LiftSuppression } from './commands/lift-suppression';
import { MarkAllNotificationsRead } from './commands/mark-all-notifications-read';
import { MarkNotificationRead } from './commands/mark-notification-read';
import { MonitorSendBudget } from './commands/monitor-send-budget';
import { Notify } from './commands/notify';
import { PeekDeliveryQueue } from './commands/peek-delivery-queue';
import { PublishTemplateVersion } from './commands/publish-template-version';
import { ReceiveInboundEmail } from './commands/receive-inbound-email';
import { ReceiveProviderWebhook } from './commands/receive-provider-webhook';
import { ReconcileProviderStatus } from './commands/reconcile-provider-status';
import { RecordAuthEmailDelivery } from './commands/record-auth-email-delivery';
import { RecordMessageClick } from './commands/record-message-click';
import { RecordSendResults } from './commands/record-send-results';
import { RecordWebhookAttempts } from './commands/record-webhook-attempts';
import { RegisterWebhookEndpoint } from './commands/register-webhook-endpoint';
import { ReplayWebhookDelivery } from './commands/replay-webhook-delivery';
import { RequestTemplateChanges } from './commands/request-template-changes';
import { ResolveActionNotification } from './commands/resolve-action-notification';
import { RetireTemplate } from './commands/retire-template';
import { RotateWebhookSecret } from './commands/rotate-webhook-secret';
import { RunScheduledNotifications } from './commands/run-scheduled-notifications';
import { SaveTemplateDraft } from './commands/save-template-draft';
import { CancelScheduledNotifications, ScheduleNotification } from './commands/schedule-notification';
import { SendDigest } from './commands/send-digest';
import { SendTestMessage } from './commands/send-test-message';
import { SetNotificationPreferences } from './commands/set-notification-preferences';
import { SetQuietHours } from './commands/set-quiet-hours';
import { SubmitTemplateVersion } from './commands/submit-template-version';
import { Unsubscribe } from './commands/unsubscribe';
import { VerifyWebhookEndpoint } from './commands/verify-webhook-endpoint';
import { GetWebhookSigningMaterial } from './commands/webhook-signing-material';
import { WithdrawNotifications } from './commands/withdraw-notifications';
import { exportPractitionerDataQuery, getInboundMessageQuery, getMessageSnapshotQuery, getSendCapacityQuery, listMessagesForSubjectQuery } from './queries/messages';
import { getDeliverabilityStatusQuery, getNotificationPreferencesQuery, listNotificationsQuery } from './queries/notifications';
import { listTemplatesQuery, previewTemplateQuery, renderAuthEmailQuery, renderPractitionerNoticeQuery } from './queries/templates';
import { getWebhookCatalogueQuery, listWebhookDeliveriesQuery, listWebhookEndpointsQuery } from './queries/webhooks';
import { runDeliverMessages } from './flows/deliver-messages';
import { runReconcileProviderStatus } from './flows/maintenance';
import { runDeliverWebhooks } from './flows/webhooks';

export const commands: readonly AnyCommandDefinition[] = [
  ApplyProviderStatus,
  DisableWebhookEndpoint,
  EnableWebhookEndpoint,
  RevokeWebhookEndpoint,
  DeliverMessage,
  DeliverWebhook,
  EraseAccountData,
  FanOutWebhooks,
  SweepDeferred,
  ExpireReplyRoutes,
  WatchRightsDelivery,
  CheckLintDrift,
  SyncCatalogue,
  LiftSuppression,
  MarkAllNotificationsRead,
  MarkNotificationRead,
  MonitorSendBudget,
  Notify,
  PeekDeliveryQueue,
  PublishTemplateVersion,
  ReceiveInboundEmail,
  ReceiveProviderWebhook,
  ReconcileProviderStatus,
  RecordAuthEmailDelivery,
  RecordMessageClick,
  RecordSendResults,
  RecordWebhookAttempts,
  RegisterWebhookEndpoint,
  ReplayWebhookDelivery,
  RequestTemplateChanges,
  ResolveActionNotification,
  RetireTemplate,
  RotateWebhookSecret,
  RunScheduledNotifications,
  SaveTemplateDraft,
  ScheduleNotification,
  CancelScheduledNotifications,
  SendDigest,
  SendTestMessage,
  SetNotificationPreferences,
  SetQuietHours,
  SubmitTemplateVersion,
  Unsubscribe,
  VerifyWebhookEndpoint,
  GetWebhookSigningMaterial,
  WithdrawNotifications,
] as unknown as readonly AnyCommandDefinition[];

export const queries: readonly QueryDefinition[] = [
  getMessageSnapshotQuery,
  listMessagesForSubjectQuery,
  getSendCapacityQuery,
  getInboundMessageQuery,
  exportPractitionerDataQuery,
  listNotificationsQuery,
  getNotificationPreferencesQuery,
  getDeliverabilityStatusQuery,
  listTemplatesQuery,
  previewTemplateQuery,
  renderPractitionerNoticeQuery,
  renderAuthEmailQuery,
  listWebhookEndpointsQuery,
  listWebhookDeliveriesQuery,
  getWebhookCatalogueQuery,
] as unknown as readonly QueryDefinition[];

/** Provider-calling workflows by job name (jobs.ts `kind: 'workflow'`). */
export const workflows = {
  'comms.deliver_messages': runDeliverMessages,
  'comms.deliver_webhooks': runDeliverWebhooks,
  'comms.reconcile_provider_status': runReconcileProviderStatus,
} as const;

export { subscribers } from './subscribers';
export { jobs, type JobDeclaration } from './jobs';
export {
  ApplyProviderStatus,
  CancelScheduledNotifications,
  CheckLintDrift,
  DeliverMessage,
  DeliverWebhook,
  DisableWebhookEndpoint,
  EnableWebhookEndpoint,
  EraseAccountData,
  ExpireReplyRoutes,
  FanOutWebhooks,
  GetWebhookSigningMaterial,
  LiftSuppression,
  MarkAllNotificationsRead,
  MarkNotificationRead,
  MonitorSendBudget,
  Notify,
  PeekDeliveryQueue,
  PublishTemplateVersion,
  ReceiveInboundEmail,
  ReceiveProviderWebhook,
  ReconcileProviderStatus,
  RecordAuthEmailDelivery,
  RecordMessageClick,
  RecordSendResults,
  RecordWebhookAttempts,
  RegisterWebhookEndpoint,
  ReplayWebhookDelivery,
  RequestTemplateChanges,
  ResolveActionNotification,
  RetireTemplate,
  RevokeWebhookEndpoint,
  RotateWebhookSecret,
  RunScheduledNotifications,
  SaveTemplateDraft,
  ScheduleNotification,
  SendDigest,
  SendTestMessage,
  SetNotificationPreferences,
  SetQuietHours,
  SubmitTemplateVersion,
  SweepDeferred,
  SyncCatalogue,
  Unsubscribe,
  VerifyWebhookEndpoint,
  WatchRightsDelivery,
  WithdrawNotifications,
};
