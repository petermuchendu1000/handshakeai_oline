/**
 * support.GetTicketNotificationFacts (24 §5.2): answers 22's facts/recipients contract for the ticket and
 * privacy-request notification types. Facts never carry PII beyond what the template shows the recipient; staff
 * alert types resolve their recipients here (recipient_query rule) by reading the ticket's team and assignee.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetTicketNotificationFacts } from '@pantheons/contracts/support';
import { excerpt } from '../domain/ticket';
import { clockById } from '../infra/clocks';
import { privacyById } from '../infra/privacy-repo';
import { lastPublicAuthor, messagesOf, ticketById, type TicketRow } from '../infra/tickets-repo';
import { GetDeliveryAddress, ListEligibleStaff } from '../infra/upstream';

const ROLE_LABELS: Readonly<Record<string, string>> = { practitioner_advocate: 'the Practitioner Advocate', finance_approver: 'Finance', delivery_lead: 'the Delivery lead', security_admin: 'Security', support_agent: 'Support', vetting_reviewer: 'the Review team', content_designer: 'Content', welfare_lead: 'the Welfare lead', data_owner: 'Data protection' };
const REQUEST_TYPE_LABELS: Readonly<Record<string, string>> = { access: 'access', correct: 'correction', restrict: 'restriction', object: 'objection', erase: 'erasure' };

export const getTicketNotificationFactsQuery = defineQuery(GetTicketNotificationFacts, {
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const event = input.event;
    if (event === null) return ok({ facts: {}, stillRelevant: true });
    const typeKey = input.typeKey;
    // Privacy types: the subject is the privacy request.
    if (typeKey.startsWith('support.privacy_request')) {
      const id = String(event.payload['privacy_request_id'] ?? event.aggregate.id);
      const pr = await privacyById(ctx.tx, id);
      if (pr === null) return ok({ facts: {}, stillRelevant: false });
      const recipient = pr.requesterUserId !== null ? await resolveRecipient(ctx, pr.requesterUserId) : pr.requesterEmail !== null ? [{ userId: null, kind: 'visitor' as const, email: pr.requesterEmail }] : [];
      const facts: Record<string, string | number | boolean | null> = { request_ref: pr.ref, request_type_label: REQUEST_TYPE_LABELS[pr.requestType] ?? pr.requestType, due_on: pr.dueAt };
      if (typeKey === 'support.privacy_request_decided') { facts['outcome_label'] = pr.status; facts['dr_ref'] = pr.decisionRecordId ?? ''; }
      return ok({ facts, recipients: recipient, replyTarget: pr.ticketId ? { ticketId: pr.ticketId } : undefined });
    }
    const ticketId = String(event.payload['ticket_id'] ?? event.aggregate.id);
    const t = await ticketById(ctx.tx, ticketId);
    if (t === null) return ok({ facts: {}, stillRelevant: false });
    const clock = await clockById(ctx.tx, t.currentClockId);
    const facts: Record<string, string | number | boolean | null> = {
      ticket_ref: t.ref, topic_label: t.routeKey.replace(/_/g, ' '), reply_by_at: t.replyDueAt ?? clock?.dueAt ?? '', reopen_until_on: t.reopenUntil ?? '',
      escalated_role_label: ROLE_LABELS[t.overdueEscalatedRole ?? ''] ?? (t.overdueEscalatedRole ?? 'a lead'),
    };
    if (typeKey === 'support.ticket_reply') {
      const msgs = await messagesOf(ctx.tx, t.id, false);
      const lastStaff = [...msgs].reverse().find((m) => m.authorKind === 'staff' && m.body !== null);
      facts['staff_label'] = lastStaff?.authorPublicLabel ?? 'A person';
      facts['reply_excerpt'] = lastStaff?.body ? excerpt(lastStaff.body) : '';
    }
    // Staff alert types resolve their own recipients (recipient_query rule).
    if (typeKey.startsWith('staff.')) {
      const recipients = await staffRecipients(ctx, t, typeKey);
      return ok({ facts, recipients });
    }
    const recipients = t.requesterUserId !== null ? await resolveRecipient(ctx, t.requesterUserId) : t.requesterEmail !== null ? [{ userId: null, kind: 'visitor' as const, email: t.requesterEmail }] : [];
    const lastAuthor = await lastPublicAuthor(ctx.tx, t.id);
    return ok({ facts, recipients, replyTarget: { ticketId: t.id }, stillRelevant: typeKey !== 'support.ticket_reply' || lastAuthor === 'staff' });
  },
});

async function resolveRecipient(ctx: Parameters<Parameters<typeof defineQuery>[1]['handler']>[0], userId: string): Promise<{ userId: string; kind: 'practitioner' | 'lab_member' | 'staff' }[]> {
  const r = await ctx.query(GetDeliveryAddress, ctx.tx, { userId, channel: 'in_app' });
  if (!r.ok || r.value === null || r.value.closed) return [];
  return [{ userId, kind: r.value.recipientKind }];
}

async function staffRecipients(ctx: Parameters<Parameters<typeof defineQuery>[1]['handler']>[0], t: TicketRow, typeKey: string): Promise<{ userId: string; kind: 'staff' }[]> {
  const role = typeKey === 'staff.lab_p1_security_page' ? 'security_admin' : 'delivery_lead';
  const r = await ctx.query(ListEligibleStaff, ctx.tx, { role, labOrgId: t.labOrgId });
  if (!r.ok) return [];
  return r.value.staff.map((s) => ({ userId: s.userId, kind: 'staff' as const }));
}
