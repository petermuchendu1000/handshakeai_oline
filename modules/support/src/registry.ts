/**
 * 24's registrations without the `server-only` guard, so tests can load them. Production imports @pantheons/support.
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import { RecordAiAnswer, RecordAiAnswerFeedback } from './commands/ai-answer';
import { AutoResolveWaiting, CheckAiSpend, MarkClockAtRisk, MarkClockBreached, MarkRequesterUnreachable, OnLabMemberSuspended, RebuildAdvocateCurrent, ReconcileTicketClocks } from './commands/consumers';
import { EraseAccountData } from './commands/erase-account';
import { EscalateTicket, LinkEscalationResult, RecordEscalationDeclined, WithdrawEscalation } from './commands/escalation';
import { OpenPublicTicket, OpenSystemTicket, OpenTicket, OpenTicketFromEmail } from './commands/open-ticket';
import { DecidePrivacyRequest, ExtendPrivacyRequest, OpenPrivacyRequest, RecordPrivacyFulfilment, RequestPrivacyIdentityCheck, StartPrivacyRequest, VerifyPrivacyRequester, WithdrawPrivacyRequest } from './commands/privacy';
import { AssignTicket, BroadcastIncidentUpdate, LinkTicketItem, RerouteTicket, RevealTicketRequester, SetTicketPriority, UnlinkTicketItem } from './commands/routing';
import { SyncContactRoutes } from './commands/sync-routes';
import { ArchiveAccountTeam, AssignAdvocate, EndAccountTeamMember, EndAdvocateAssignment, SetAccountTeam, SetAccountTeamMember, SetAdvocateRule, SetAwayPeriod, SetSharedChannel, UpdateMemberHours } from './commands/teams';
import { AddInternalNote, RateTicket, ReopenTicket, ReplyToTicket, ResolveTicket } from './commands/thread';
import { getTicketNotificationFactsQuery } from './queries/facts';
import { getContactOptionsQuery, getHelpArticleViewQuery, getHelpForPageQuery, getHelpHomeQuery, previewTicketContextQuery } from './queries/help';
import { exportPractitionerDataQuery, getAdvocateQuery, getLabSupportQuery, getPrivacyRequestQuery, getSupportHealthQuery, listPrivacyRequestsQuery } from './queries/privacy';
import { getSupportQueueQuery, getTicketQuery, listTicketsLinkedToQuery, listTicketsQuery } from './queries/tickets';

export const commands: readonly AnyCommandDefinition[] = [
  AddInternalNote,
  ArchiveAccountTeam,
  AssignAdvocate,
  AssignTicket,
  AutoResolveWaiting,
  BroadcastIncidentUpdate,
  CheckAiSpend,
  DecidePrivacyRequest,
  EndAccountTeamMember,
  EndAdvocateAssignment,
  EraseAccountData,
  EscalateTicket,
  ExtendPrivacyRequest,
  LinkEscalationResult,
  LinkTicketItem,
  MarkClockAtRisk,
  MarkClockBreached,
  MarkRequesterUnreachable,
  OnLabMemberSuspended,
  OpenPrivacyRequest,
  OpenPublicTicket,
  OpenSystemTicket,
  OpenTicket,
  OpenTicketFromEmail,
  RateTicket,
  RebuildAdvocateCurrent,
  ReconcileTicketClocks,
  RecordAiAnswer,
  RecordAiAnswerFeedback,
  RecordEscalationDeclined,
  RecordPrivacyFulfilment,
  ReopenTicket,
  ReplyToTicket,
  RequestPrivacyIdentityCheck,
  RerouteTicket,
  ResolveTicket,
  RevealTicketRequester,
  SetAccountTeam,
  SetAccountTeamMember,
  SetAdvocateRule,
  SetAwayPeriod,
  SetSharedChannel,
  SetTicketPriority,
  StartPrivacyRequest,
  SyncContactRoutes,
  UnlinkTicketItem,
  UpdateMemberHours,
  VerifyPrivacyRequester,
  WithdrawEscalation,
  WithdrawPrivacyRequest,
] as unknown as readonly AnyCommandDefinition[];

export const queries: readonly QueryDefinition[] = [
  exportPractitionerDataQuery,
  getAdvocateQuery,
  getContactOptionsQuery,
  getHelpArticleViewQuery,
  getHelpForPageQuery,
  getHelpHomeQuery,
  getLabSupportQuery,
  getPrivacyRequestQuery,
  getSupportHealthQuery,
  getSupportQueueQuery,
  getTicketNotificationFactsQuery,
  getTicketQuery,
  listPrivacyRequestsQuery,
  listTicketsLinkedToQuery,
  listTicketsQuery,
  previewTicketContextQuery,
] as unknown as readonly QueryDefinition[];

export { subscribers } from './subscribers';
export { jobs, type JobDeclaration } from './jobs';
export {
  AddInternalNote,
  ArchiveAccountTeam,
  AssignAdvocate,
  AssignTicket,
  AutoResolveWaiting,
  BroadcastIncidentUpdate,
  CheckAiSpend,
  DecidePrivacyRequest,
  EndAccountTeamMember,
  EndAdvocateAssignment,
  EraseAccountData,
  EscalateTicket,
  ExtendPrivacyRequest,
  LinkEscalationResult,
  LinkTicketItem,
  MarkClockAtRisk,
  MarkClockBreached,
  MarkRequesterUnreachable,
  OnLabMemberSuspended,
  OpenPrivacyRequest,
  OpenPublicTicket,
  OpenSystemTicket,
  OpenTicket,
  OpenTicketFromEmail,
  RateTicket,
  RebuildAdvocateCurrent,
  ReconcileTicketClocks,
  RecordAiAnswer,
  RecordAiAnswerFeedback,
  RecordEscalationDeclined,
  RecordPrivacyFulfilment,
  ReopenTicket,
  ReplyToTicket,
  RequestPrivacyIdentityCheck,
  RerouteTicket,
  ResolveTicket,
  RevealTicketRequester,
  SetAccountTeam,
  SetAccountTeamMember,
  SetAdvocateRule,
  SetAwayPeriod,
  SetSharedChannel,
  SetTicketPriority,
  StartPrivacyRequest,
  SyncContactRoutes,
  UnlinkTicketItem,
  UpdateMemberHours,
  VerifyPrivacyRequester,
  WithdrawEscalation,
  WithdrawPrivacyRequest,
};
