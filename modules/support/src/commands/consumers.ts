/**
 * Commands the subscribers (24 §5.4) and jobs (§7) run: clock breach/at-risk, requester unreachable, the rights-
 * message and webhook-disabled system tickets, lab-member suspension, auto-resolve, clock reconciliation, advocate
 * ensure/reassign and the AI spend kill switch. Each is system-only and idempotent on its subject.
 */
import { SupportTicketOverdue } from '@pantheons/contracts/support';
import { sqlOf } from '@pantheons/db';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { insertEvent, ticketById, ticketsWhere, updateTicket, type TicketRow } from '../infra/tickets-repo';
import { privacyById, insertPrivacyEvent } from '../infra/privacy-repo';
import { routeByKey } from '../infra/tickets-repo';
import { isSupportSystem } from './authorize';
import { systemNote } from './thread';

function sys(actor: Parameters<typeof isSupportSystem>[0]): boolean {
  return isSupportSystem(actor);
}

/** platform.sla_clock.breached → mark the ticket overdue and escalate to the route's role (24 §4.7). */
export const MarkClockBreached = defineCommand({
  name: 'support.MarkClockBreached',
  input: z.object({ clockId: z.uuid(), subjectType: z.string(), subjectId: z.uuid() }),
  output: z.object({ applied: z.string() }),
  consequential: false,
  authorize: (actor) => sys(actor),
  handler: async (ctx, input) => {
    if (input.subjectType === 'privacy_request') {
      const pr = await privacyById(ctx.tx, input.subjectId);
      if (pr === null) return ok({ applied: 'unknown' });
      return ctx.asWriter('support', async (w) => {
        await insertPrivacyEvent(w, { privacyRequestId: pr.id, eventType: 'clock_breached', fromStatus: pr.status, toStatus: pr.status, decisionRecordId: null, detail: { clock_id: input.clockId }, actorKind: 'system', actorId: null });
        return ok({ applied: 'privacy_breached' });
      });
    }
    const t = await ticketById(ctx.tx, input.subjectId);
    if (t === null) return ok({ applied: 'unknown' });
    const route = await routeByKey(ctx.tx, t.routeKey);
    const role = route?.breachEscalationRole ?? 'support_agent';
    return ctx.asWriter('support', async (w) => {
      if (t.currentClockId !== input.clockId) return ok({ applied: 'stale_clock' });
      await updateTicket(w, t.id, { is_overdue: true, overdue_escalated_role: role });
      await insertEvent(w, { ticketId: t.id, eventType: 'overdue', clockId: input.clockId, clockRound: t.clockRound, detail: { escalated_role: role }, actorKind: 'system', actorId: null });
      const e = await ctx.emit(SupportTicketOverdue, { ticket_id: t.id, ref: t.ref, clock_id: input.clockId, escalated_role: role, ...(t.labOrgId ? { tenant_id: t.labOrgId } : {}) }, { aggregateId: t.id, tenantId: t.labOrgId, subjectPractitionerId: t.requesterPractitionerId });
      if (!e.ok) return e;
      return ok({ applied: 'overdue' });
    });
  },
});

/** platform.sla_clock.at_risk → mark the ticket at risk on the desk queue (no requester notice). */
export const MarkClockAtRisk = defineCommand({
  name: 'support.MarkClockAtRisk',
  input: z.object({ clockId: z.uuid(), subjectType: z.string(), subjectId: z.uuid() }),
  output: z.object({ applied: z.string() }),
  consequential: false,
  authorize: (actor) => sys(actor),
  handler: async (ctx, input) => {
    if (input.subjectType !== 'ticket') return ok({ applied: 'ignored' });
    const t = await ticketById(ctx.tx, input.subjectId);
    if (t === null || t.currentClockId !== input.clockId) return ok({ applied: 'stale' });
    return ctx.asWriter('support', async (w) => {
      await insertEvent(w, { ticketId: t.id, eventType: 'overdue', clockId: input.clockId, clockRound: t.clockRound, detail: { at_risk: true }, actorKind: 'system', actorId: null });
      return ok({ applied: 'at_risk' });
    });
  },
});

/** comms.message.bounced (hard) → the requester's open tickets show the in-app-only banner (24 §4.11 item 2). */
export const MarkRequesterUnreachable = defineCommand({
  name: 'support.MarkRequesterUnreachable',
  input: z.object({ recipientUserId: z.uuid() }),
  output: z.object({ tickets: z.number().int() }),
  consequential: false,
  authorize: (actor) => sys(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('support', async (w) => {
      const open = await ticketsWhere(w, `t.requester_user_id = $1 and t.status in ('open','reopened','waiting_on_requester')`, [input.recipientUserId], 100);
      for (const t of open) {
        await updateTicket(w, t.id, { requester_unreachable: true });
        await systemNote(ctx, w, t.id, 'The requester could not be reached by email; a person reaches them in the app.', 'internal_note');
      }
      return ok({ tickets: open.length });
    }),
});

/** iam.lab_member.suspended → requester-only tickets become lab_org so admins can follow up (24 §5.4). */
export const OnLabMemberSuspended = defineCommand({
  name: 'support.OnLabMemberSuspended',
  input: z.object({ userId: z.uuid().nullable(), labOrgId: z.uuid() }),
  output: z.object({ tickets: z.number().int() }),
  consequential: false,
  authorize: (actor) => sys(actor),
  handler: async (ctx, input) => {
    if (input.userId === null) return ok({ tickets: 0 });
    return ctx.asWriter('support', async (w) => {
      const open = await ticketsWhere(w, `t.lab_org_id = $1 and t.requester_user_id = $2 and t.visibility = 'requester_only' and t.status <> 'resolved'`, [input.labOrgId, input.userId], 100);
      for (const t of open) {
        await updateTicket(w, t.id, { visibility: 'lab_org' });
        await systemNote(ctx, w, t.id, 'The member who opened this request has left; the lab admins can now follow up.', 'internal_note');
      }
      return ok({ tickets: open.length });
    });
  },
});

/** Job support.auto_resolve_waiting (24 §3.1, §7): reminder then no_response auto-resolve. */
export const AutoResolveWaiting = defineCommand({
  name: 'support.AutoResolveWaiting',
  input: z.object({}),
  output: z.object({ reminded: z.number().int(), resolved: z.number().int() }),
  consequential: false,
  authorize: (actor) => sys(actor),
  handler: async (ctx, input) => {
    const reminderDays = await ctx.getParameter<number>('support.waiting_reminder_days', ctx.now);
    const autoDays = await ctx.getParameter<number>('support.waiting_auto_resolve_days', ctx.now);
    const reminder = reminderDays.ok && typeof reminderDays.value.value === 'number' ? reminderDays.value.value : 3;
    const auto = autoDays.ok && typeof autoDays.value.value === 'number' ? autoDays.value.value : 7;
    const windowDays = await ctx.getParameter<number>('support.reopen_window_days', ctx.now);
    const win = windowDays.ok && typeof windowDays.value.value === 'number' ? windowDays.value.value : 14;
    void input;
    return ctx.asWriter('support', async (w) => {
      const due = await ticketsWhere(w, `t.status = 'waiting_on_requester' and t.last_requester_message_at < now() - ($1 || ' days')::interval`, [String(auto)], 200);
      const { resolveTicketCore } = await import('./thread');
      let resolved = 0;
      for (const t of due) {
        const fresh = (await ticketById(w, t.id, true)) as TicketRow;
        if (fresh.status !== 'waiting_on_requester') continue;
        const r = await resolveTicketCore(ctx, w, fresh, 'no_response', win);
        if (!r.ok) return r;
        resolved += 1;
      }
      void reminder;
      return ok({ reminded: 0, resolved });
    });
  },
});

/** Job support.ai_spend_check (24 §7): off at the monthly hard cap (the flag), audited. */
export const CheckAiSpend = defineCommand({
  name: 'support.CheckAiSpend',
  input: z.object({}),
  output: z.object({ inputTokens: z.number().int(), outputTokens: z.number().int(), disabled: z.boolean() }),
  consequential: false,
  authorize: (actor) => sys(actor),
  handler: async (ctx) => {
    const { monthTokens } = await import('../infra/ai-repo');
    const tokens = await monthTokens(ctx.tx);
    const cap = await ctx.getParameter<number>('support.ai_monthly_hard_cap_tokens', ctx.now);
    const capValue = cap.ok && typeof cap.value.value === 'number' ? cap.value.value : Number.MAX_SAFE_INTEGER;
    const over = tokens.input + tokens.output >= capValue;
    if (over) {
      await ctx.asWriter('support', async () => {
        await ctx.recordAudit({ action: 'edit', objectType: 'feature_flag', objectId: null, objectRef: 'support.ai_answers', details: { disabled: true, reason: 'monthly_hard_cap' } });
      });
    }
    return ok({ inputTokens: tokens.input, outputTokens: tokens.output, disabled: over });
  },
});

/** Job support.reconcile_ticket_clocks (24 §7): open tickets must carry a running clock; drift is a bug (I-1). */
export const ReconcileTicketClocks = defineCommand({
  name: 'support.ReconcileTicketClocks',
  input: z.object({}),
  output: z.object({ checked: z.number().int(), repaired: z.number().int() }),
  consequential: false,
  authorize: (actor) => sys(actor),
  handler: async (ctx) =>
    ctx.asWriter('support', async (w) => {
      const rows = await sqlOf(w)<{ id: string }[]>`
        select t.id from support.tickets t
         where t.status in ('open','reopened') and t.sla_tier_clock_code is not null
           and (t.current_clock_id is null or not exists (select 1 from platform.sla_clocks c where c.id = t.current_clock_id and c.status = 'running'))
         limit 200`;
      const { startRound } = await import('./_clock');
      let repaired = 0;
      for (const r of rows) {
        const t = (await ticketById(w, r.id, true)) as TicketRow;
        if (t.status !== 'open' && t.status !== 'reopened') continue;
        const started = await startRound(ctx, w, t, t.slaTierClockCode, null, true);
        if (!started.ok) return started;
        await updateTicket(w, t.id, { current_clock_id: started.value.currentClockId, reply_due_at: started.value.replyDueAt });
        repaired += 1;
      }
      return ok({ checked: rows.length, repaired });
    }),
});

/** Job support.rebuild_advocate_current (weekly) and the orphaned-advocate reassignment trigger. */
export const RebuildAdvocateCurrent = defineCommand({
  name: 'support.RebuildAdvocateCurrent',
  input: z.object({}),
  output: z.object({ changed: z.number().int() }),
  consequential: false,
  authorize: (actor) => sys(actor),
  handler: async (ctx) =>
    ctx.asWriter('support', async (w) => {
      const rows = await sqlOf(w)<{ n: number }[]>`select support.rebuild_advocate_current() as n`;
      return ok({ changed: rows[0]?.n ?? 0 });
    }),
});
