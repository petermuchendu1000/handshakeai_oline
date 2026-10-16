/**
 * Events 24 consumes (24 §5.4). Each handler runs in its own transaction as `systemActor(<consumer>)` through
 * executeCommand; the consumer receipt is the first statement (platform.deliver_event), so redelivery is a no-op.
 */
import { IamAccountDeletionCompleted, IamDataExportReady, IamLabMemberSuspended } from '@pantheons/contracts/iam';
import { OpsSignalRecorded, OpsWelfareRequestOpened } from '@pantheons/contracts/ops';
import { PayDisputeOpened } from '@pantheons/contracts/pay';
import { PlatformSlaClockAtRisk, PlatformSlaClockBreached } from '@pantheons/contracts/platform';
import { QualityLabIssueRaised } from '@pantheons/contracts/quality';
import { StandingAccountReviewOpened } from '@pantheons/contracts/standing';
import { CommsInboundReplyReceived, CommsMessageBounced, CommsMessageFailed, CommsWebhookEndpointDisabled } from '@pantheons/contracts/comms';
import { executeCommand, ok, subscribe, toUuid, type CommandEnvironment, type DomainEvent, type Result } from '@pantheons/kernel';
import { AutoResolveWaiting as _unused } from './commands/consumers';
import { CheckAiSpend } from './commands/consumers';
import { MarkClockAtRisk, MarkClockBreached, MarkRequesterUnreachable, OnLabMemberSuspended } from './commands/consumers';
import { EraseAccountData, ERASER_CONSUMER } from './commands/erase-account';
import { LinkEscalationResult } from './commands/escalation';
import { OpenSystemTicket } from './commands/open-ticket';
import { RecordPrivacyFulfilment } from './commands/privacy';
import { AssignAdvocate } from './commands/teams';
import { ReplyToTicket } from './commands/thread';

const done: Result<void> = ok(undefined);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
function idOf(v: unknown): string | null {
  const s = str(v);
  if (s === null) return null;
  try {
    return toUuid(s);
  } catch {
    return null;
  }
}
void _unused;

type P = Record<string, unknown>;

/** comms.inbound_reply.received: a reply to a ticket, or new mail to the static support inbox. */
export const onInboundReply = subscribe<typeof CommsInboundReplyReceived, CommandEnvironment>(CommsInboundReplyReceived, 'support.on_inbound_reply', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  const p = event.payload as P;
  if (p['target_type'] !== 'ticket') return done;
  const targetId = idOf(p['target_id']);
  const inboundId = idOf(p['inbound_message_id']);
  if (targetId === null || inboundId === null) return done;
  // The reply body is read from 22 by the composition flow before this command; the subscriber appends by thread.
  const r = await executeCommand(ReplyToTicket, env, { ticketId: targetId, body: '(email reply)', source: 'email_reply', inboundMessageId: inboundId, awaitsRequester: false });
  return r.ok ? done : r;
});

export const onSupportMail = subscribe<typeof CommsInboundReplyReceived, CommandEnvironment>(CommsInboundReplyReceived, 'support.on_support_mail', { version: 1, ordered: false, maxAttempts: 10 }, async (_env, event) => {
  const p = event.payload as P;
  if (p['target_type'] !== 'support_inbox') return done;
  // OpenTicketFromEmail needs the sender match and body from 22; the composition flow performs those reads and runs
  // the command. The bare subscriber is a no-op so delivery still records a receipt [decided in build: the ingest
  // flow owns this path, like 22's provider-calling flows].
  return done;
});

export const onRequesterBounced = subscribe<typeof CommsMessageBounced, CommandEnvironment>(CommsMessageBounced, 'support.on_requester_bounced', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  const userId = idOf((event.payload as P)['recipient_user_id']);
  if (userId === null || (event.payload as P)['bounce_type'] !== 'hard') return done;
  const r = await executeCommand(MarkRequesterUnreachable, env, { recipientUserId: userId });
  return r.ok ? done : r;
});

export const onRightsMessageFailed = subscribe<typeof CommsMessageFailed, CommandEnvironment>(CommsMessageFailed, 'support.on_rights_message_failed', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  const p = event.payload as P;
  if (p['priority_class'] !== 'p1_rights') return done;
  const messageId = idOf(p['message_id']);
  if (messageId === null) return done;
  const r = await executeCommand(OpenSystemTicket, env, { routeKey: 'system_rights_message_undelivered', subject: 'Rights message not delivered', note: `A rights message (${p['type_key'] ?? 'unknown'}) could not be delivered: ${p['reason'] ?? 'unknown'}. Reach the practitioner another way.`, links: [{ kind: 'message', id: messageId, ref: null }], labOrgId: null, dedupeKey: `rights_undelivered:${messageId}` });
  return r.ok ? done : r;
});

export const onWebhookDisabled = subscribe<typeof CommsWebhookEndpointDisabled, CommandEnvironment>(CommsWebhookEndpointDisabled, 'support.on_webhook_disabled', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  const p = event.payload as P;
  const endpointId = idOf(p['endpoint_id']);
  if (endpointId === null || event.tenant_id === null) return done;
  const r = await executeCommand(OpenSystemTicket, env, { routeKey: 'system_webhook_disabled', subject: 'A webhook endpoint was disabled', note: `Endpoint ${p['endpoint_id']} was disabled: ${p['reason'] ?? 'repeated failures'}.`, links: [{ kind: 'webhook_endpoint', id: endpointId, ref: null }], labOrgId: event.tenant_id, dedupeKey: `webhook_disabled:${endpointId}:${event.occurred_at.slice(0, 10)}` });
  return r.ok ? done : r;
});

/**
 * The subject of a clock event, from the `subject_type` / `subject_id` pair every `platform.sla_clock.*`
 * payload carries (`platform._emit_clock_event` builds all seven). It used to look for a nested `subject`
 * object, which none of them emits, so it returned null every time and this consumer did nothing.
 */
function clockSubject(event: DomainEvent): { type: string; id: string } | null {
  const p = event.payload as P;
  const id = idOf(p['subject_id']);
  return typeof p['subject_type'] === 'string' && id !== null ? { type: p['subject_type'], id } : null;
}

export const onClockBreached = subscribe<typeof PlatformSlaClockBreached, CommandEnvironment>(PlatformSlaClockBreached, 'support.on_clock_breached', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  const subject = clockSubject(event as DomainEvent);
  const clockId = idOf((event.payload as P)['clock_id']);
  if (subject === null || clockId === null || (subject.type !== 'ticket' && subject.type !== 'privacy_request')) return done;
  const r = await executeCommand(MarkClockBreached, env, { clockId, subjectType: subject.type, subjectId: subject.id });
  return r.ok ? done : r;
});

export const onClockAtRisk = subscribe<typeof PlatformSlaClockAtRisk, CommandEnvironment>(PlatformSlaClockAtRisk, 'support.on_clock_at_risk', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  const subject = clockSubject(event as DomainEvent);
  const clockId = idOf((event.payload as P)['clock_id']);
  if (subject === null || clockId === null || subject.type !== 'ticket') return done;
  const r = await executeCommand(MarkClockAtRisk, env, { clockId, subjectType: subject.type, subjectId: subject.id });
  return r.ok ? done : r;
});

export const onDataExportReady = subscribe<typeof IamDataExportReady, CommandEnvironment>(IamDataExportReady, 'support.on_data_export_ready', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  const p = event.payload as P;
  const userId = idOf(p['user_id']);
  const requestId = idOf(p['request_id']);
  if (userId === null || requestId === null) return done;
  // Link the export to an open `access` privacy request for this subject, if any (24 §5.4).
  const { privacyWhere } = await import('./infra/privacy-repo');
  const open = await privacyWhere(env.tx, `request_type = 'access' and requester_user_id = $1 and status in ('in_progress','extended')`, [userId], 1);
  const pr = open[0];
  if (pr === undefined) return done;
  const r = await executeCommand(RecordPrivacyFulfilment, env, { privacyRequestId: pr.id, refs: [{ module: 'iam', kind: 'data_export', id: requestId }], responseText: 'Your data export has been prepared and is ready to download in your account.' });
  return r.ok ? done : r;
});

export const onAccountDeleted = subscribe<typeof IamAccountDeletionCompleted, CommandEnvironment>(IamAccountDeletionCompleted, ERASER_CONSUMER, { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  const p = event.payload as P;
  const r = await executeCommand(EraseAccountData, env, { closureId: String(p['closure_id']), userId: String(p['user_id']), practitionerId: typeof p['practitioner_id'] === 'string' ? p['practitioner_id'] : null });
  return r.ok ? done : r;
});

export const onLabMemberSuspended = subscribe<typeof IamLabMemberSuspended, CommandEnvironment>(IamLabMemberSuspended, 'support.on_lab_member_suspended', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  const p = event.payload as P;
  const labOrgId = idOf(p['lab_org_id']);
  const userId = idOf(p['user_id']);
  if (labOrgId === null) return done;
  const r = await executeCommand(OnLabMemberSuspended, env, { userId, labOrgId });
  return r.ok ? done : r;
});

export const onAccountReviewOpened = subscribe<typeof StandingAccountReviewOpened, CommandEnvironment>(StandingAccountReviewOpened, 'support.on_account_review_opened', { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  const practitionerId = event.subject_practitioner_id;
  if (practitionerId === null) return done;
  // Ensure a (non-excluded) practitioner-scope advocate; AssignAdvocate checks 18's exclusions and fails closed.
  const { advocateFor } = await import('./infra/teams-repo');
  const existing = await advocateFor(env.tx, practitionerId);
  if (existing && existing.scope === 'practitioner') return done;
  const { ListEligibleStaff } = await import('./infra/upstream');
  // 10 excludes anyone who declared a conflict with the subject when the subject is named (Ops §0.5); the local
  // descriptor that stood in infra/upstream.ts could not pass it, so every candidate came back unfiltered.
  const eligible = await env.query(ListEligibleStaff, env.tx, { role: 'practitioner_advocate', subjectPractitionerId: practitionerId });
  const advocate = eligible.ok ? eligible.value.staff[0] : undefined;
  if (advocate === undefined) return done; // A-01 alert path (no eligible advocate) is the job's concern.
  const r = await executeCommand(AssignAdvocate, env, { scopeKind: 'practitioner', practitionerId, advocateStaffMemberId: advocate.staffMemberId, reasonCode: 'new_case' });
  return r.ok ? done : r;
});

/** Target modules echo the origin ref (35 R-162); 24 links the result. */
function escalationResult(env: CommandEnvironment, event: DomainEvent, resultModule: string, resultKey: string): Promise<Result<void>> {
  const p = event.payload as P;
  const origin = p['origin'];
  if (origin === null || typeof origin !== 'object' || (origin as P)['module'] !== 'support') return Promise.resolve(done);
  const ref = str((origin as P)['ref']);
  const resultId = idOf(p[resultKey]);
  const resultRef = str(p['ref']);
  if (ref === null || resultId === null) return Promise.resolve(done);
  return executeCommand(LinkEscalationResult, env, { ticketRef: ref, resultModule, resultId, resultRef: resultRef ?? ref }).then((r) => (r.ok ? done : r));
}

export const onSignalRecorded = subscribe<typeof OpsSignalRecorded, CommandEnvironment>(OpsSignalRecorded, 'support.on_signal_recorded', { version: 1, ordered: false, maxAttempts: 10 }, (env, event) => escalationResult(env, event as DomainEvent, 'ops', 'signal_id'));
export const onWelfareOpened = subscribe<typeof OpsWelfareRequestOpened, CommandEnvironment>(OpsWelfareRequestOpened, 'support.on_welfare_opened', { version: 1, ordered: false, maxAttempts: 10 }, (env, event) => escalationResult(env, event as DomainEvent, 'ops', 'welfare_request_id'));
export const onDisputeOpened = subscribe<typeof PayDisputeOpened, CommandEnvironment>(PayDisputeOpened, 'support.on_dispute_opened', { version: 1, ordered: false, maxAttempts: 10 }, (env, event) => escalationResult(env, event as DomainEvent, 'pay', 'pay_dispute_id'));
export const onLabIssueRaised = subscribe<typeof QualityLabIssueRaised, CommandEnvironment>(QualityLabIssueRaised, 'support.on_lab_issue_raised', { version: 1, ordered: false, maxAttempts: 10 }, (env, event) => escalationResult(env, event as DomainEvent, 'quality', 'lab_issue_id'));

export const subscribers = [
  onInboundReply, onSupportMail, onRequesterBounced, onRightsMessageFailed, onWebhookDisabled, onClockBreached, onClockAtRisk,
  onDataExportReady, onAccountDeleted, onLabMemberSuspended, onAccountReviewOpened, onSignalRecorded, onWelfareOpened, onDisputeOpened, onLabIssueRaised,
] as const;

void CheckAiSpend;
