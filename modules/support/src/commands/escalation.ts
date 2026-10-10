/**
 * Escalation hand-offs (24 §3.3, §4.5, §5.1): support records that it routed the matter and where; the decision and
 * its clock live in the target module (D-53). 24 never calls another module's command — the Ops console issues that
 * command as its own Server Action — so EscalateTicket only records the hand-off and posts the requester line;
 * LinkEscalationResult attaches the result when the target event echoes the origin ref or staff link it.
 */
import { SupportTicketEscalated } from '@pantheons/contracts/support';
import { defineCommand, fail, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { SUPPORT_ERRORS } from '../domain/errors';
import { allowedEscalationTargets, ESCALATION_MODULE, type EscalationTarget } from '../domain/ticket';
import { canReadTicket, staffMayWrite } from '../infra/authz';
import { currentEscalations, escalationById, insertEscalation, insertEvent, insertLink, ticketById, type TicketRow } from '../infra/tickets-repo';
import { systemNote } from './thread';
import { isSignedIn, isStaff, isSupportSystem } from './authorize';

function actorKind(ctx: CommandContext): string {
  return ctx.actor.kind === 'api_key' ? 'system' : ctx.actor.kind;
}

async function staffTicket(ctx: CommandContext, ticketId: string): Promise<TicketRow | null> {
  if (!(await canReadTicket(ctx.tx, ticketId))) return null;
  const t = await ticketById(ctx.tx, ticketId);
  if (t === null || (await staffMayWrite(ctx.tx, t)) === null) return null;
  return t;
}

export const EscalateTicket = defineCommand({
  name: 'support.EscalateTicket',
  input: z.object({
    ticketId: z.uuid(),
    targetKind: z.enum(['pay_query', 'standing_advocate', 'standing_pages', 'ts_signal', 'welfare_request', 'account_recovery', 'lab_issue', 'security_incident', 'privacy_request', 'content_fix', 'finance_review', 'delivery_lead']),
    note: z.string().trim().max(4000).default(''),
    requesterLabelKey: z.string().min(1).max(120),
  }),
  output: z.object({ escalationId: z.uuid() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.escalationTargetNotAllowed.code],
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    const t = await staffTicket(ctx, input.ticketId);
    if (t === null) return fail(SUPPORT_ERRORS.notFound);
    if (t.status === 'resolved') return fail({ ...SUPPORT_ERRORS.escalationTargetNotAllowed, details: { reason: 'resolved' } });
    const allowed = allowedEscalationTargets(t.routeKey, t.audience);
    if (!allowed.includes(input.targetKind as EscalationTarget)) return fail({ ...SUPPORT_ERRORS.escalationTargetNotAllowed, details: { targetKind: input.targetKind } });
    const visibleTarget = input.targetKind !== 'ts_signal';
    return ctx.asWriter('support', async (w) => {
      const id = await insertEscalation(w, { ticketId: t.id, targetKind: input.targetKind, targetModule: ESCALATION_MODULE[input.targetKind as EscalationTarget], handoffState: 'handed_off', resultRef: null, resultId: null, requesterLabelKey: input.requesterLabelKey, isRequesterVisible: visibleTarget, supersedesId: null, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      await insertEvent(w, { ticketId: t.id, eventType: 'escalated', detail: { target_kind: input.targetKind, target_module: ESCALATION_MODULE[input.targetKind as EscalationTarget] }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      // A requester-visible target gets a public system line; ts_signal gets a staff-only internal note.
      await systemNote(ctx, w, t.id, input.note.length > 0 ? input.note : `Routed to ${input.targetKind.replace(/_/g, ' ')}.`, visibleTarget ? 'public' : 'internal_note');
      const e = await ctx.emit(SupportTicketEscalated, { ticket_id: t.id, ref: t.ref, target_kind: input.targetKind, target_module: ESCALATION_MODULE[input.targetKind as EscalationTarget], ...(t.requesterPractitionerId ? { subject_practitioner_id: t.requesterPractitionerId } : {}), ...(t.labOrgId ? { tenant_id: t.labOrgId } : {}) }, { aggregateId: t.id, tenantId: t.labOrgId, subjectPractitionerId: t.requesterPractitionerId });
      if (!e.ok) return e;
      return ok({ escalationId: id });
    });
  },
});

export const LinkEscalationResult = defineCommand({
  name: 'support.LinkEscalationResult',
  input: z.object({ escalationId: z.uuid().optional(), ticketRef: z.string().optional(), targetKind: z.string().optional(), resultModule: z.string().min(1).max(20), resultId: z.uuid(), resultRef: z.string().max(40) }),
  output: z.object({ escalationId: z.uuid(), linkKind: z.string() }),
  consequential: false,
  authorize: (actor) => isStaff(actor) || isSupportSystem(actor),
  handler: async (ctx, input) => {
    let base = input.escalationId ? await escalationById(ctx.tx, input.escalationId) : null;
    if (base === null && input.ticketRef !== undefined) {
      const { ticketByRef } = await import('../infra/tickets-repo');
      const t = await ticketByRef(ctx.tx, input.ticketRef);
      if (t !== null) base = (await currentEscalations(ctx.tx, t.id)).find((e) => e.handoffState === 'handed_off' && (input.targetKind === undefined || e.targetKind === input.targetKind)) ?? null;
    }
    if (base === null || base.handoffState !== 'handed_off') return fail(SUPPORT_ERRORS.notFound);
    const t = await ticketById(ctx.tx, base.ticketId);
    if (t === null) return fail(SUPPORT_ERRORS.notFound);
    if (!isSupportSystem(ctx.actor) && (await staffMayWrite(ctx.tx, t)) === null) return fail(SUPPORT_ERRORS.notFound);
    const linkKind = base.targetKind === 'pay_query' ? 'pay_dispute' : base.targetKind === 'lab_issue' ? 'lab_issue' : base.targetKind === 'ts_signal' ? 'ts_signal' : base.targetKind === 'welfare_request' ? 'welfare_request' : base.targetKind.includes('standing') ? 'account_review' : 'privacy_request';
    return ctx.asWriter('support', async (w) => {
      const id = await insertEscalation(w, { ticketId: base.ticketId, targetKind: base.targetKind, targetModule: input.resultModule, handoffState: 'linked', resultRef: input.resultRef, resultId: input.resultId, requesterLabelKey: base.requesterLabelKey, isRequesterVisible: base.isRequesterVisible, supersedesId: base.id, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      await insertLink(w, { ticketId: base.ticketId, linkKind, targetId: input.resultId, targetRef: input.resultRef, targetLabOrgId: null, addedByKind: isSupportSystem(ctx.actor) ? 'system' : 'staff', isRequesterVisible: base.isRequesterVisible, createdBy: ctx.actor.userId });
      await insertEvent(w, { ticketId: base.ticketId, eventType: 'linked', detail: { target_kind: base.targetKind, result_ref: input.resultRef }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      return ok({ escalationId: id, linkKind });
    });
  },
});

export const RecordEscalationDeclined = defineCommand({
  name: 'support.RecordEscalationDeclined',
  input: z.object({ escalationId: z.uuid(), reasonCode: z.string().max(60).optional() }),
  output: z.object({ escalationId: z.uuid() }),
  consequential: false,
  authorize: (actor) => isSignedIn(actor),
  handler: async (ctx, input) => chainState(ctx, input.escalationId, 'declined_by_requester', input.reasonCode ?? null, 'requester'),
});

export const WithdrawEscalation = defineCommand({
  name: 'support.WithdrawEscalation',
  input: z.object({ escalationId: z.uuid(), reasonCode: z.string().min(1).max(60) }),
  output: z.object({ escalationId: z.uuid() }),
  consequential: false,
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => chainState(ctx, input.escalationId, 'withdrawn', input.reasonCode, 'staff'),
});

async function chainState(ctx: CommandContext, escalationId: string, state: 'declined_by_requester' | 'withdrawn', reasonCode: string | null, by: 'requester' | 'staff'): Promise<Result<{ escalationId: string }>> {
  const base = await escalationById(ctx.tx, escalationId);
  if (base === null || base.handoffState !== 'handed_off') return fail(SUPPORT_ERRORS.invalidState);
  const t = await ticketById(ctx.tx, base.ticketId);
  if (t === null) return fail(SUPPORT_ERRORS.notFound);
  if (by === 'requester' ? t.requesterUserId !== ctx.actor.userId : (await staffMayWrite(ctx.tx, t)) === null) return fail(SUPPORT_ERRORS.notFound);
  return ctx.asWriter('support', async (w) => {
    const id = await insertEscalation(w, { ticketId: base.ticketId, targetKind: base.targetKind, targetModule: base.targetModule, handoffState: state, resultRef: base.resultRef, resultId: base.resultId, requesterLabelKey: base.requesterLabelKey, isRequesterVisible: base.isRequesterVisible, supersedesId: base.id, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
    void reasonCode;
    return ok({ escalationId: id });
  });
}
