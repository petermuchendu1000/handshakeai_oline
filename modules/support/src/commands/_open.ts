/**
 * The shared body of OpenTicket, OpenPublicTicket, OpenSystemTicket and OpenTicketFromEmail (24 §3.1, the first row of the state table: nothing to open):
 * start the tier clock first (I-1: an open ticket always has its clock; the ticket references it), then insert the
 * ticket, its first message(s), links and the `opened` event, and emit `support.ticket.opened`. One transaction;
 * a missing clock definition or parameter rolls everything back (24 §4.2 item 7).
 */
import { SupportTicketOpened } from '@pantheons/contracts/support';
import { fail, newRefCode, ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { SUPPORT_ERRORS } from '../domain/errors';
import { sha256Hex } from '../domain/hash';
import { CLOCK_TARGET_PARAMETER, labVisibility, tierClockCode, type Audience, type Priority } from '../domain/routes';
import { setAiFeedback } from '../infra/ai-repo';
import { previewDueAt, startClock } from '../infra/clocks';
import { newUuid } from '../infra/db';
import { readNumberWithRef } from '../infra/parameters';
import { insertEvent, insertLink, insertMessage, insertTicket, type RouteRow } from '../infra/tickets-repo';

export interface OpenSpec {
  readonly route: RouteRow;
  readonly audience: Audience;
  readonly originChannel: 'in_app' | 'public_form' | 'support_email' | 'system';
  readonly originPageId: string | null;
  readonly requesterUserId: string | null;
  readonly requesterPractitionerId: string | null;
  readonly requesterEmail: string | null;
  readonly requesterEmailSha256: string | null;
  readonly labOrgId: string | null;
  readonly projectId: string | null;
  readonly subject: string;
  readonly body: string;
  readonly priority: Priority | null;
  readonly links: readonly { kind: string; id: string | null; ref: string | null; visible?: boolean }[];
  readonly fileIds: readonly string[];
  readonly errorRefCode: string | null;
  readonly aiAnswerId: string | null;
  readonly includeAiAnswer: boolean;
  readonly aiAnswerText: string | null;
  /** The first message: the requester's words, or a system internal note with the facts (system tickets). */
  readonly firstMessage: { authorKind: 'requester' | 'system'; visibility: 'public' | 'internal_note'; source: 'app' | 'support_email' | 'system'; inboundMessageId: string | null; emailMessageKeySha256: string | null };
  /** Clock start for mail received earlier (24 §4.9): the due is computed from this instant. */
  readonly startedAt: string | null;
  readonly followUpOfTicketId: string | null;
  readonly openedDetail: Record<string, unknown>;
  /** Privacy companion tickets run no ticket clock: the statutory clock is on the request (24 §2.3). */
  readonly noClock?: boolean;
}

export interface Opened {
  readonly ticketId: string;
  readonly ref: string;
  readonly clockId: string | null;
  readonly replyDueAt: string | null;
}

export async function openTicketCore(ctx: CommandContext, w: DbTransaction, spec: OpenSpec): Promise<Result<Opened>> {
  const ticketId = newUuid(ctx.now);
  const ref = newRefCode('TK');
  const priority = spec.audience === 'lab' ? spec.priority ?? spec.route.defaultPriority ?? 'p3' : spec.priority;
  const code = spec.noClock ? null : tierClockCode(spec.route, priority, spec.audience);
  let clockId: string | null = null;
  let replyDueAt: string | null = null;
  if (code !== null) {
    const paramKey = CLOCK_TARGET_PARAMETER[code];
    if (!paramKey) return fail({ ...SUPPORT_ERRORS.parameterNotSet, details: { clockCode: code } });
    const target = await readNumberWithRef(ctx, paramKey);
    if (!target.ok) return target;
    const dueAt = spec.startedAt ? await previewDueAt(w, code, spec.startedAt, target.value.value) : null;
    const started = await startClock(w, { clockCode: code, subjectType: 'ticket', subjectId: ticketId, targetValue: target.value.value, parameterVersionRef: target.value.versionRef, labOrgId: spec.labOrgId, practitionerId: spec.requesterPractitionerId, dueAt, actor: ctx.actor });
    if (!started.ok) return started;
    clockId = started.value.clockId;
    replyDueAt = started.value.dueAt;
  }
  await insertTicket(w, {
    id: ticketId, ref, audience: spec.audience, contactRouteId: spec.route.id, originChannel: spec.originChannel, originPageId: spec.originPageId,
    requesterUserId: spec.requesterUserId, requesterPractitionerId: spec.requesterPractitionerId, requesterEmail: spec.requesterEmail, requesterEmailSha256: spec.requesterEmailSha256,
    labOrgId: spec.labOrgId, projectId: spec.projectId, visibility: spec.labOrgId !== null ? labVisibility(spec.route.key) : 'requester_only', subject: spec.subject,
    priority, slaTierClockCode: code, assignedTeam: spec.route.defaultTeam, currentClockId: clockId, replyDueAt, clockRound: clockId ? 1 : 0, incidentId: null,
    errorRefCode: spec.errorRefCode, followUpOfTicketId: spec.followUpOfTicketId, aiAnswerViewed: spec.aiAnswerId !== null,
  });
  const actorKind = ctx.actor.kind === 'system' ? 'system' : ctx.actor.kind === 'anonymous' ? 'anonymous' : ctx.actor.kind;
  await insertEvent(w, { ticketId, eventType: 'opened', toStatus: 'open', clockId, clockRound: clockId ? 1 : 0, detail: { route_key: spec.route.key, origin_channel: spec.originChannel, ...spec.openedDetail }, actorKind, actorId: ctx.actor.userId });
  if (clockId) await insertEvent(w, { ticketId, eventType: 'clock_started', clockId, clockRound: 1, detail: { clock_code: code }, actorKind, actorId: ctx.actor.userId });
  await insertMessage(w, {
    id: newUuid(ctx.now), ticketId, authorKind: spec.firstMessage.authorKind, authorUserId: spec.requesterUserId, authorStaffId: null, authorPublicLabel: null,
    visibility: spec.firstMessage.visibility, body: spec.body, bodySha256: await sha256Hex(spec.body), aiAssisted: false, aiAnswerId: null, stopsClock: false,
    attachmentFileIds: spec.fileIds, source: spec.firstMessage.source, inboundMessageId: spec.firstMessage.inboundMessageId,
    emailMessageKeySha256: spec.firstMessage.emailMessageKeySha256, recordedBy: ctx.actor.userId,
  });
  if (spec.aiAnswerId !== null) {
    if (spec.includeAiAnswer && spec.aiAnswerText) {
      await insertMessage(w, {
        id: newUuid(ctx.now), ticketId, authorKind: 'ai', authorUserId: null, authorStaffId: null, authorPublicLabel: 'Answer drafted by AI', visibility: 'public',
        body: spec.aiAnswerText, bodySha256: await sha256Hex(spec.aiAnswerText), aiAssisted: false, aiAnswerId: spec.aiAnswerId, stopsClock: false, attachmentFileIds: [],
        source: 'app', inboundMessageId: null, emailMessageKeySha256: null, recordedBy: ctx.actor.userId,
      });
    }
    await setAiFeedback(w, spec.aiAnswerId, { sentAnyway: true });
  }
  for (const l of spec.links) {
    await insertLink(w, { ticketId, linkKind: l.kind, targetId: l.id, targetRef: l.ref, targetLabOrgId: null, addedByKind: spec.originChannel === 'system' ? 'system' : 'requester', isRequesterVisible: l.visible ?? l.kind !== 'ts_signal', createdBy: ctx.actor.userId });
  }
  if (clockId !== null && replyDueAt !== null) {
    const e = await ctx.emit(
      SupportTicketOpened,
      {
        ticket_id: ticketId, ref, audience: spec.audience, route_key: spec.route.key, ...(priority ? { priority } : {}), ...(spec.labOrgId ? { lab_org_id: spec.labOrgId } : {}),
        ...(spec.requesterUserId ? { requester_user_id: spec.requesterUserId } : {}), links: spec.links.filter((l) => l.id !== null).map((l) => ({ kind: l.kind, id: l.id })),
        clock_id: clockId, reply_due_at: replyDueAt, origin_channel: spec.originChannel,
      },
      { aggregateId: ticketId, tenantId: spec.labOrgId, subjectPractitionerId: spec.requesterPractitionerId },
    );
    if (!e.ok) return e;
  }
  return ok({ ticketId, ref, clockId, replyDueAt });
}
