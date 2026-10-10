/**
 * 23's registrations without the `server-only` guard, so tests can load them. Production imports
 * `@pantheons/content` (index.ts), which re-exports this file behind the guard.
 *
 * `content.PostToFloor` (Open Floor, M-17) is v2 and is not built: its tables exist (23 §2.2 "v2 tables") but the
 * page and the moderation path belong to 25 v2.
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import {
  DefineBenchmark, DraftBenchmarkVersion, PublishBenchmark, RecordBenchmarkResults, RetireBenchmark,
  RetractBenchmarkVersion,
} from './commands/benchmarks';
import { ExpireConsents, RecordConsent, RevokeConsent } from './commands/consents';
import {
  AssignDocumentRequest, DeclineDocumentRequest, FulfilDocumentRequest, RecordNdaSigned, RequestDocument,
  UploadDiligenceDocument, WatchDocumentRequestSla, WithdrawDiligenceDocument,
} from './commands/diligence';
import {
  CreateRedirect, DraftDocument, PublishDocument, PublishScheduledDocuments, RetireDocument, SyncContentRelease,
} from './commands/documents';
import {
  AcceptContribution, CacheCommitmentClaimability, ConfirmSubscription, RaiseReviewDueTasks, ReconcileGates,
  RecordArticleFeedback, Subscribe, Unsubscribe, WatchConsentWithdrawals,
} from './commands/engagement';
import {
  ApplyEffectiveLegalVersions, AttachLegalRenderings, PublishLegalDocumentVersion, RecordLegalAcceptance,
  WithdrawLegalDocumentVersion,
} from './commands/legal';
import {
  AcknowledgePressRequest, ClosePressRequest, DeclinePressRequest, ForwardOpenDoorRequest, SubmitPressRequest,
  WatchPressAcknowledgements,
} from './commands/press';
import { getLeaderboard, listBenchmarks } from './queries/benchmarks';
import { exportPractitionerData, getConsents, getContentHealth, listTopicSubscribersQuery } from './queries/consents';
import { listDiligenceDocuments, listDocumentRequests, listPressRequests } from './queries/diligence';
import { getPageByRoute, getPublishedEntry, getSitemap, listDocuments } from './queries/documents';
import { getCopyGate, getCopyGates } from './queries/gates';
import { getHelpArticle, searchHelpArticles } from './queries/help';
import { getSubscriptionContact } from './queries/subscriptions';
import { getLegalAcceptanceStatus, getLegalDocument, getLegalDocumentDiff, getLegalDocumentText } from './queries/legal';

export const commands: readonly AnyCommandDefinition[] = [
  // MDX pipeline (§3.1, §3.2, §4.1)
  SyncContentRelease,
  DraftDocument,
  PublishDocument,
  RetireDocument,
  CreateRedirect,
  PublishScheduledDocuments,
  // Legal hub (§3.3, §4.4)
  PublishLegalDocumentVersion,
  WithdrawLegalDocumentVersion,
  RecordLegalAcceptance,
  ApplyEffectiveLegalVersions,
  AttachLegalRenderings,
  // Consents and media (§3.4, §4.6)
  RecordConsent,
  RevokeConsent,
  ExpireConsents,
  WatchConsentWithdrawals,
  // Readers (§3.8)
  RecordArticleFeedback,
  Subscribe,
  ConfirmSubscription,
  Unsubscribe,
  AcceptContribution,
  // Copy gates (§4.2)
  CacheCommitmentClaimability,
  ReconcileGates,
  RaiseReviewDueTasks,
  // Benchmarks (§3.5, §3.6, §4.7)
  DefineBenchmark,
  DraftBenchmarkVersion,
  RecordBenchmarkResults,
  PublishBenchmark,
  RetractBenchmarkVersion,
  RetireBenchmark,
  // Diligence and requests (§3.7, §3.9, §4.8)
  UploadDiligenceDocument,
  WithdrawDiligenceDocument,
  RequestDocument,
  AssignDocumentRequest,
  RecordNdaSigned,
  FulfilDocumentRequest,
  DeclineDocumentRequest,
  WatchDocumentRequestSla,
  // Press and Open Door (§3.10)
  SubmitPressRequest,
  AcknowledgePressRequest,
  ForwardOpenDoorRequest,
  ClosePressRequest,
  DeclinePressRequest,
  WatchPressAcknowledgements,
] as unknown as readonly AnyCommandDefinition[];

export const queries: readonly QueryDefinition[] = [
  getPageByRoute,
  listDocuments,
  getSitemap,
  getPublishedEntry,
  getLegalDocument,
  getLegalDocumentDiff,
  getLegalDocumentText,
  getLegalAcceptanceStatus,
  getCopyGate,
  getCopyGates,
  searchHelpArticles,
  getHelpArticle,
  listBenchmarks,
  getLeaderboard,
  listDiligenceDocuments,
  listDocumentRequests,
  listPressRequests,
  getConsents,
  listTopicSubscribersQuery,
  getContentHealth,
  exportPractitionerData,
  getSubscriptionContact,
] as unknown as readonly QueryDefinition[];

export { subscribers } from './subscribers';
export { jobs, CONTENT_JOBS, type JobDeclaration } from './jobs';
export {
  AcceptContribution,
  AcknowledgePressRequest,
  ApplyEffectiveLegalVersions,
  AssignDocumentRequest,
  AttachLegalRenderings,
  CacheCommitmentClaimability,
  ClosePressRequest,
  ConfirmSubscription,
  CreateRedirect,
  DeclineDocumentRequest,
  DeclinePressRequest,
  DefineBenchmark,
  DraftBenchmarkVersion,
  DraftDocument,
  ExpireConsents,
  ForwardOpenDoorRequest,
  FulfilDocumentRequest,
  PublishBenchmark,
  PublishDocument,
  PublishLegalDocumentVersion,
  PublishScheduledDocuments,
  RaiseReviewDueTasks,
  ReconcileGates,
  RecordArticleFeedback,
  RecordBenchmarkResults,
  RecordConsent,
  RecordLegalAcceptance,
  RecordNdaSigned,
  RequestDocument,
  RetireBenchmark,
  RetireDocument,
  RetractBenchmarkVersion,
  RevokeConsent,
  Subscribe,
  SubmitPressRequest,
  SyncContentRelease,
  Unsubscribe,
  UploadDiligenceDocument,
  WatchConsentWithdrawals,
  WatchDocumentRequestSla,
  WatchPressAcknowledgements,
  WithdrawDiligenceDocument,
  WithdrawLegalDocumentVersion,
};
export { manifestEntrySchema, type ManifestEntry } from './commands/documents';
export { subscriptionToken } from './commands/engagement';
