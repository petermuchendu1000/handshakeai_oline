/**
 * The thread (24 §3.1, §4.4, §5.1): ReplyToTicket, AddInternalNote, ResolveTicket, ReopenTicket, RateTicket.
 * Only a public human staff reply stops a clock (I-2); a requester reply after the reopen window opens a follow-up
 * ticket that points back.
 */
import { SupportTicketRated, SupportTicketReopened, SupportTicketReplied, SupportTicketResolved } from '@pantheons/contracts/support';
import { defineCommand, fail, ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { SUPPORT_ERRORS } from '../domain/errors';
import { sha256Hex } from '../domain/hash';
import { canStaffResolve, planReply, reopenUntil, type ResolutionCode } from '../domain/ticket';
import { aiAnswerById, setAiFeedback } from '../infra/ai-repo';
import { canReadTicket, labCan, staffMayWrite } from '../infra/authz';
import { newUuid } from '../infra/db';
import { readNumber } from '../infra/parameters';
import { currentEscalations, insertEvent, insertMessage, insertRating, lastPublicAuthor, linksOf, routeById, ticketById, updateTicket, type TicketRow } from '../infra/tickets-repo';
import { openTicketCore } from './_open';
import { startRound, stopRound } from './_clock';
import { staffAuthor } from './_staff';
import { isLabMember, isSignedIn, isStaff, isSupportSystem } from './authorize';

type Role = 'requester' | 'staff';

async function roleOn(ctx: CommandContext, t: TicketRow): Promise<Role | null> {
  if (isSupportSystem(ctx.actor)) return 'requester';
  if (t.requesterUserId !== null && ctx.actor.userId === t.requesterUserId) return 'requester';
  if (isLabMember(ctx.actor) && t.labOrgId !== null && t.labOrgId === ctx.actor.labOrgId && (await canReadTicket(ctx.tx, t.id)) && (await labCan(ctx.tx, t.labOrgId, 'support_tickets:write', t.projectId))) return 'requester';
  if (isStaff(ctx.actor) && (await staffMayWrite(ctx.tx, t)) !== null) return 'staff';
  return null;
}

function actorKind(ctx: CommandContext): string {
  return ctx.actor.kind === 'api_key' ? 'system' : ctx.actor.kind;
}

export const ReplyToTicket = defineCommand({
  name: 'support.ReplyToTicket',
  input: z.object({
    ticketId: z.uuid(),
    body: z.string().trim().min(1).max(10_000),
    fileIds: z.array(z.uuid()).max(5).default([]),
    awaitsRequester: z.boolean().default(true),
    aiAnswerId: z.uuid().optional(),
    source: z.enum(['app', 'email_reply', 'support_email']).default('app'),
    inboundMessageId: z.uuid().optional(),
    emailMessageKeySha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    lockVersion: z.number().int().optional(),
  }),
  output: z.object({ messageId: z.uuid().nullable(), statusAfter: z.string(), followUpTicketId: z.uuid().nullable(), followUpRef: z.string().nullable() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.invalidState.code, SUPPORT_ERRORS.selfHandling.code, SUPPORT_ERRORS.stale.code],
  authorize: (actor) => isSignedIn(actor) || isSupportSystem(actor),
  handler: async (ctx, input) => {
    const visible = isSupportSystem(ctx.actor) ? await ticketById(ctx.tx, input.ticketId) : (await canReadTicket(ctx.tx, input.ticketId)) ? await ticketById(ctx.tx, input.ticketId) : null;
    if (visible === null) return fail(SUPPORT_ERRORS.notFound);
    const role = await roleOn(ctx, visible);
    if (role === null) return fail(SUPPORT_ERRORS.notFound);
    if (role === 'staff' && visible.requesterUserId !== null && visible.requesterUserId === ctx.actor.userId) return fail(SUPPORT_ERRORS.selfHandling);
    if (isSupportSystem(ctx.actor) && input.inboundMessageId === undefined) return fail(SUPPORT_ERRORS.invalidState);
    let aiAssisted = false;
    if (input.aiAnswerId !== undefined) {
      const a = await aiAnswerById(ctx.tx, input.aiAnswerId);
      if (role !== 'staff' || a === null || a.purpose !== 'staff_draft' || a.ticketId !== visible.id) return fail({ ...SUPPORT_ERRORS.invalidState, details: { aiAnswerId: 'not_a_draft_of_this_ticket' } });
      aiAssisted = true;
    }
    const author = role === 'staff' ? await staffAuthor(ctx) : null;
    const windowDays = await readNumber(ctx, 'support.reopen_window_days');
    if (!windowDays.ok) return windowDays;
    return ctx.asWriter('support', async (w): Promise<Result<{ messageId: string | null; statusAfter: string; followUpTicketId: string | null; followUpRef: string | null }>> => {
      const t = (await ticketById(w, input.ticketId, true)) as TicketRow;
      if (role === 'staff' && input.lockVersion !== undefined && input.lockVersion !== t.lockVersion) return fail(SUPPORT_ERRORS.stale);
      const plan = planReply({ status: t.status, author: role, awaitsRequester: input.awaitsRequester, now: ctx.now, reopenUntil: t.reopenUntil });
      if (plan === 'invalid') return fail(SUPPORT_ERRORS.invalidState);
      if (plan.followUp) {
        const route = await routeById(w, t.contactRouteId);
        if (route === null) return fail(SUPPORT_ERRORS.routeRetired);
        const links = (await linksOf(w, t.id, true)).map((l) => ({ kind: l.linkKind, id: l.targetId, ref: l.targetRef, visible: l.isRequesterVisible }));
        const opened = await openTicketCore(ctx, w, {
          route, audience: t.audience, originChannel: input.source === 'app' ? (t.originChannel === 'public_form' ? 'public_form' : 'in_app') : 'support_email', originPageId: null,
          requesterUserId: t.requesterUserId, requesterPractitionerId: t.requesterPractitionerId, requesterEmail: t.requesterEmail, requesterEmailSha256: t.requesterEmailSha256,
          labOrgId: t.labOrgId, projectId: t.projectId, subject: `Follow-up to ${t.ref}`, body: input.body, priority: t.priority, links, fileIds: input.fileIds, errorRefCode: null,
          aiAnswerId: null, includeAiAnswer: false, aiAnswerText: null,
          firstMessage: { authorKind: 'requester', visibility: 'public', source: input.source === 'email_reply' ? 'support_email' : input.source === 'app' ? 'app' : 'support_email', inboundMessageId: input.inboundMessageId ?? null, emailMessageKeySha256: input.emailMessageKeySha256 ?? null },
          startedAt: null, followUpOfTicketId: t.id, openedDetail: { follow_up_of: t.id },
        });
        if (!opened.ok) return opened;
        return ok({ messageId: null, statusAfter: 'resolved', followUpTicketId: opened.value.ticketId, followUpRef: opened.value.ref });
      }
      const stopsClock = role === 'staff' && plan.stopClock;
      const messageId = newUuid(ctx.now);
      await insertMessage(w, {
        id: messageId, ticketId: t.id, authorKind: role, authorUserId: isSupportSystem(ctx.actor) ? t.requesterUserId : ctx.actor.userId, authorStaffId: author?.staffMemberId ?? null,
        authorPublicLabel: author?.label ?? null, visibility: 'public', body: input.body, bodySha256: await sha256Hex(input.body), aiAssisted, aiAnswerId: input.aiAnswerId ?? null,
        stopsClock, attachmentFileIds: input.fileIds, source: input.source, inboundMessageId: input.inboundMessageId ?? null, emailMessageKeySha256: input.emailMessageKeySha256 ?? null, recordedBy: ctx.actor.userId,
      });
      if (input.aiAnswerId !== undefined) await setAiFeedback(w, input.aiAnswerId, { usedInMessageId: messageId });
      const patch: Record<string, unknown> = {};
      let current = { currentClockId: t.currentClockId, replyDueAt: t.replyDueAt, clockRound: t.clockRound };
      if (plan.stopClock) {
        const s = await stopRound(ctx, w, t, 'staff_replied');
        if (!s.ok) return s;
        current = { ...current, currentClockId: null, replyDueAt: null };
      }
      if (plan.startClock) {
        const started = await startRound(ctx, w, { ...t, clockRound: current.clockRound }, t.slaTierClockCode);
        if (!started.ok) return started;
        current = started.value;
      }
      patch['current_clock_id'] = current.currentClockId;
      patch['reply_due_at'] = current.replyDueAt;
      patch['clock_round'] = current.clockRound;
      if (role === 'staff') {
        patch['last_staff_message_at'] = ctx.now;
        if (t.firstHumanReplyAt === null) patch['first_human_reply_at'] = ctx.now;
        patch['is_overdue'] = false;
        patch['overdue_escalated_role'] = null;
      } else {
        patch['last_requester_message_at'] = ctx.now;
      }
      if (plan.statusAfter !== t.status) {
        patch['status'] = plan.statusAfter;
        if (plan.reopens) patch['reopened_count'] = t.reopenedCount + 1;
      }
      await updateTicket(w, t.id, patch);
      if (plan.statusAfter !== t.status) await insertEvent(w, { ticketId: t.id, eventType: 'status_changed', fromStatus: t.status, toStatus: plan.statusAfter, clockId: current.currentClockId, clockRound: current.clockRound, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      const e = await ctx.emit(SupportTicketReplied, { ticket_id: t.id, ref: t.ref, message_id: messageId, author_kind: role, is_first_human_reply: role === 'staff' && t.firstHumanReplyAt === null, status_after: plan.statusAfter }, { aggregateId: t.id, tenantId: t.labOrgId, subjectPractitionerId: t.requesterPractitionerId });
      if (!e.ok) return e;
      if (plan.reopens && current.currentClockId) {
        const r = await ctx.emit(SupportTicketReopened, { ticket_id: t.id, ref: t.ref, clock_id: current.currentClockId }, { aggregateId: t.id, tenantId: t.labOrgId, subjectPractitionerId: t.requesterPractitionerId });
        if (!r.ok) return r;
      }
      void windowDays;
      return ok({ messageId, statusAfter: plan.statusAfter, followUpTicketId: null, followUpRef: null });
    });
  },
});

export const AddInternalNote = defineCommand({
  name: 'support.AddInternalNote',
  input: z.object({ ticketId: z.uuid(), body: z.string().trim().min(1).max(10_000), fileIds: z.array(z.uuid()).max(5).default([]) }),
  output: z.object({ messageId: z.uuid() }),
  consequential: false,
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    const t = (await canReadTicket(ctx.tx, input.ticketId)) ? await ticketById(ctx.tx, input.ticketId) : null;
    if (t === null || (await staffMayWrite(ctx.tx, t)) === null) return fail(SUPPORT_ERRORS.notFound);
    const author = await staffAuthor(ctx);
    return ctx.asWriter('support', async (w) => {
      const id = newUuid(ctx.now);
      await insertMessage(w, { id, ticketId: t.id, authorKind: 'staff', authorUserId: ctx.actor.userId, authorStaffId: author.staffMemberId, authorPublicLabel: author.label, visibility: 'internal_note', body: input.body, bodySha256: await sha256Hex(input.body), aiAssisted: false, aiAnswerId: null, stopsClock: false, attachmentFileIds: input.fileIds, source: 'app', inboundMessageId: null, emailMessageKeySha256: null, recordedBy: ctx.actor.userId });
      return ok({ messageId: id });
    });
  },
});

/** A system note on the thread (bounces, routing lines); never stops a clock. */
export async function systemNote(ctx: CommandContext, w: DbTransaction, ticketId: string, body: string, visibility: 'public' | 'internal_note'): Promise<void> {
  await insertMessage(w, { id: newUuid(ctx.now), ticketId, authorKind: 'system', authorUserId: null, authorStaffId: null, authorPublicLabel: null, visibility, body, bodySha256: await sha256Hex(body), aiAssisted: false, aiAnswerId: null, stopsClock: false, attachmentFileIds: [], source: 'system', inboundMessageId: null, emailMessageKeySha256: null, recordedBy: ctx.actor.userId });
}

export async function resolveTicketCore(ctx: CommandContext, w: DbTransaction, t: TicketRow, code: ResolutionCode, windowDays: number): Promise<Result<{ reopenUntil: string }>> {
  if (t.status === 'resolved') return fail(SUPPORT_ERRORS.invalidState);
  const s = await stopRound(ctx, w, t, 'resolved');
  if (!s.ok) return s;
  const until = reopenUntil(ctx.now, windowDays);
  const resolutionNo = t.resolutionNo + 1;
  await updateTicket(w, t.id, { status: 'resolved', resolution_code: code, resolved_at: ctx.now, reopen_until: until, resolution_no: resolutionNo, current_clock_id: null, reply_due_at: null, is_overdue: false, overdue_escalated_role: null });
  await insertEvent(w, { ticketId: t.id, eventType: 'status_changed', fromStatus: t.status, toStatus: 'resolved', detail: { resolution_code: code }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
  const e = await ctx.emit(SupportTicketResolved, { ticket_id: t.id, ref: t.ref, resolution_code: code, resolution_no: resolutionNo, reopen_until: until }, { aggregateId: t.id, tenantId: t.labOrgId, subjectPractitionerId: t.requesterPractitionerId });
  if (!e.ok) return e;
  return ok({ reopenUntil: until });
}

export const ResolveTicket = defineCommand({
  name: 'support.ResolveTicket',
  input: z.object({ ticketId: z.uuid(), resolutionCode: z.enum(['answered', 'routed', 'duplicate', 'withdrawn', 'spam', 'requester_resolved']).optional() }),
  output: z.object({ reopenUntil: z.string() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.invalidState.code, SUPPORT_ERRORS.resolutionNeedsReply.code],
  authorize: (actor) => isSignedIn(actor),
  handler: async (ctx, input) => {
    const t = (await canReadTicket(ctx.tx, input.ticketId)) ? await ticketById(ctx.tx, input.ticketId) : null;
    if (t === null) return fail(SUPPORT_ERRORS.notFound);
    const role = await roleOn(ctx, t);
    if (role === null) return fail(SUPPORT_ERRORS.notFound);
    let code: ResolutionCode;
    if (role === 'requester') code = 'requester_resolved';
    else {
      if (input.resolutionCode === undefined || input.resolutionCode === 'requester_resolved') return fail({ ...SUPPORT_ERRORS.invalidState, details: { resolutionCode: 'required' } });
      code = input.resolutionCode;
      const guard = canStaffResolve(code, await lastPublicAuthor(ctx.tx, t.id), (await currentEscalations(ctx.tx, t.id)).some((e) => e.handoffState === 'linked'));
      if (guard !== 'ok') return fail({ ...SUPPORT_ERRORS.resolutionNeedsReply, details: { reason: guard } });
    }
    const days = await readNumber(ctx, 'support.reopen_window_days');
    if (!days.ok) return days;
    return ctx.asWriter('support', async (w) => resolveTicketCore(ctx, w, (await ticketById(w, t.id, true)) as TicketRow, code, days.value));
  },
});

export const ReopenTicket = defineCommand({
  name: 'support.ReopenTicket',
  input: z.object({ ticketId: z.uuid() }),
  output: z.object({ clockId: z.uuid().nullable(), replyDueAt: z.string().nullable() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.reopenWindowClosed.code],
  authorize: (actor) => isSignedIn(actor),
  handler: async (ctx, input) => {
    const t = (await canReadTicket(ctx.tx, input.ticketId)) ? await ticketById(ctx.tx, input.ticketId) : null;
    if (t === null || (await roleOn(ctx, t)) !== 'requester') return fail(SUPPORT_ERRORS.notFound);
    if (t.status !== 'resolved') return fail(SUPPORT_ERRORS.invalidState);
    if (t.reopenUntil === null || Date.parse(ctx.now) >= Date.parse(t.reopenUntil)) return fail(SUPPORT_ERRORS.reopenWindowClosed);
    return ctx.asWriter('support', async (w) => {
      const started = await startRound(ctx, w, t, t.slaTierClockCode);
      if (!started.ok) return started;
      await updateTicket(w, t.id, { status: 'reopened', reopened_count: t.reopenedCount + 1, current_clock_id: started.value.currentClockId, reply_due_at: started.value.replyDueAt, clock_round: started.value.clockRound });
      await insertEvent(w, { ticketId: t.id, eventType: 'status_changed', fromStatus: 'resolved', toStatus: 'reopened', clockId: started.value.currentClockId, clockRound: started.value.clockRound, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      if (started.value.currentClockId) {
        const e = await ctx.emit(SupportTicketReopened, { ticket_id: t.id, ref: t.ref, clock_id: started.value.currentClockId }, { aggregateId: t.id, tenantId: t.labOrgId, subjectPractitionerId: t.requesterPractitionerId });
        if (!e.ok) return e;
      }
      return ok({ clockId: started.value.currentClockId, replyDueAt: started.value.replyDueAt });
    });
  },
});

export const RateTicket = defineCommand({
  name: 'support.RateTicket',
  input: z.object({ ticketId: z.uuid(), score: z.number().int().min(1).max(5), comment: z.string().trim().max(1000).optional() }),
  output: z.object({ rated: z.literal(true) }),
  consequential: false,
  errors: [SUPPORT_ERRORS.alreadyRated.code],
  authorize: (actor) => isSignedIn(actor),
  handler: async (ctx, input) => {
    const t = (await canReadTicket(ctx.tx, input.ticketId)) ? await ticketById(ctx.tx, input.ticketId) : null;
    if (t === null || t.requesterUserId !== ctx.actor.userId) return fail(SUPPORT_ERRORS.notFound);
    if (t.status !== 'resolved') return fail(SUPPORT_ERRORS.invalidState);
    const route = await routeById(ctx.tx, t.contactRouteId);
    return ctx.asWriter('support', async (w) => {
      if (!(await insertRating(w, { ticketId: t.id, resolutionNo: t.resolutionNo, score: input.score, comment: input.comment && input.comment.length > 0 ? input.comment : null, ratedBy: ctx.actor.userId as string }))) return fail(SUPPORT_ERRORS.alreadyRated);
      await insertEvent(w, { ticketId: t.id, eventType: 'rated', detail: { score: input.score, resolution_no: t.resolutionNo }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      const e = await ctx.emit(SupportTicketRated, { ticket_id: t.id, score: input.score, resolution_no: t.resolutionNo, route_key: route?.key ?? 'unknown' }, { aggregateId: t.id, tenantId: t.labOrgId, subjectPractitionerId: t.requesterPractitionerId });
      if (!e.ok) return e;
      return ok({ rated: true as const });
    });
  },
});
