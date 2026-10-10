/**
 * pay.GetPayOwed (17 §4.15, §5.2; used by 10 closure), pay.GetBriefPayStatus / pay.GetWorkLogPayAnnotations (W-06,
 * E-49; 15/16), pay.ListBillableCost (L-22 reconciliation, aggregated; 13). Read-only through RLS and DB functions.
 */
import { GetBriefPayStatus, GetPayOwed, GetWorkLogPayAnnotations, ListBillableCost } from '@pantheons/contracts/pay';
import { defineQuery, ok } from '@pantheons/kernel';
import { anyRole, isPaySystem } from '../domain/authz';
import { q } from '../infra/db';

export const getPayOwedQuery = defineQuery(GetPayOwed, {
  authorize: (actor, input) => isPaySystem(actor) || anyRole(actor, ['finance_preparer', 'finance_approver']) || (actor.kind === 'practitioner' && actor.practitionerId === input.practitionerId),
  handler: async (ctx, input) => {
    const owed = await q(ctx.tx)<{ currency: string; submitted_minor: string; accepted_minor: string; held_minor: string; in_payment_minor: string; owed_minor: string }[]>`
      select currency, submitted_minor::text, accepted_minor::text, held_minor::text, in_payment_minor::text, owed_minor::text from pay.get_pay_owed(${input.practitionerId})`;
    const holds = await q(ctx.tx)<{ id: string; held_amount_minor: string; currency: string; basis_type: string; basis_id: string; hold_sla_clock_id: string | null }[]>`
      select id, held_amount_minor::text, currency, basis_type, basis_id, hold_sla_clock_id from pay.holds where practitioner_id = ${input.practitionerId} and status = 'active'`;
    const disputes = await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from pay.pay_disputes where practitioner_id = ${input.practitionerId} and status in ('received','with_finance','needs_input','in_second_review','escalated')`;
    const next = await q(ctx.tx)<{ d: Date | null }[]>`select min(scheduled_pay_on) as d from pay.pay_cycles where status = 'open'`;
    return ok({
      owed: owed.map((r) => ({ currency: r.currency.trim(), submittedMinor: r.submitted_minor, acceptedMinor: r.accepted_minor, heldMinor: r.held_minor, inPaymentMinor: r.in_payment_minor, owedMinor: r.owed_minor })),
      anyOwed: owed.some((r) => BigInt(r.owed_minor) !== 0n),
      openDisputes: disputes[0]?.n ?? 0,
      activeHolds: holds.map((h) => ({ holdId: h.id, amountMinor: h.held_amount_minor, currency: h.currency.trim(), basisType: h.basis_type, basisId: h.basis_id, slaClockId: h.hold_sla_clock_id })),
      nextPayOn: next[0]?.d ? next[0].d.toISOString().slice(0, 10) : null,
    });
  },
});

export const getBriefPayStatusQuery = defineQuery(GetBriefPayStatus, {
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx)<{ pay_line_id: string; line_type: string; revision: number; status: string | null; is_accepted: boolean; paid_seconds: number | null; amount_minor: string; currency: string; statement_ref: string | null }[]>`
      select pay_line_id, line_type, revision, status, is_accepted, paid_seconds, amount_minor::text, currency, statement_ref from pay.get_brief_pay_status(${input.briefId})`;
    return ok(rows.map((r) => ({ payLineId: r.pay_line_id, lineType: r.line_type as never, revision: r.revision, status: (r.status as never) ?? null, isAccepted: r.is_accepted, paidSeconds: r.paid_seconds, amountMinor: r.amount_minor, currency: r.currency.trim(), statementRef: r.statement_ref })));
  },
});

export const getWorkLogPayAnnotationsQuery = defineQuery(GetWorkLogPayAnnotations, {
  handler: async (ctx, input) => {
    if (input.sessionIds.length === 0) return ok([]);
    const rows = await q(ctx.tx).unsafe<{ session_id: string; pay_line_id: string; line_type: string; paid_seconds: number | null; cap_seconds: number | null; status: string; amount_minor: string; currency: string; statement_ref: string | null }[]>(
      `select l.source_id as session_id, l.id as pay_line_id, l.line_type, l.paid_seconds, l.cap_seconds, coalesce(s.status, 'submitted') as status, l.amount_minor::text, l.currency,
              (select st.ref from pay.statement_lines sl join pay.statements st on st.id = sl.statement_id where sl.pay_line_id = l.id order by st.published_at desc limit 1) as statement_ref
         from pay.pay_lines l left join pay.pay_line_states s on s.pay_line_id = l.id
        where l.source_type = 'work_session' and l.source_id = any($1::uuid[]) and coalesce(s.status, '') <> 'superseded'`,
      [input.sessionIds as never],
    );
    return ok(rows.map((r) => ({ sessionId: r.session_id, payLineId: r.pay_line_id, lineType: r.line_type as never, paidSeconds: r.paid_seconds, capSeconds: r.cap_seconds, status: r.status as never, amountMinor: r.amount_minor, currency: r.currency.trim(), statementRef: r.statement_ref })));
  },
});

export const listBillableCostQuery = defineQuery(ListBillableCost, {
  authorize: (actor) => isPaySystem(actor) || anyRole(actor, ['finance_preparer', 'finance_approver', 'delivery_lead', 'external_auditor']),
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx).unsafe<{ project_id: string | null; lab_org_id: string | null; line_type: string; billable_class: string; period_key: string; currency: string; amount_minor: string; line_count: number }[]>(
      `select l.project_id, l.lab_org_id, l.line_type, l.billable_class, to_char(l.work_date_on, 'YYYY-MM') as period_key, l.currency,
              sum(l.amount_minor)::text as amount_minor, count(*)::int as line_count
         from pay.pay_lines l join pay.pay_line_states s on s.pay_line_id = l.id
        where s.status not in ('superseded','forfeited') and l.work_date_on >= $1::date and l.work_date_on <= $2::date
          and ($3::uuid is null or l.lab_org_id = $3::uuid) and ($4::uuid is null or l.project_id = $4::uuid)
        group by l.project_id, l.lab_org_id, l.line_type, l.billable_class, period_key, l.currency
        order by period_key, l.line_type`,
      [input.from, input.to, input.labOrgId ?? null, input.projectId ?? null] as never,
    );
    return ok(rows.map((r) => ({ projectId: r.project_id, labOrgId: r.lab_org_id, lineType: r.line_type as never, billableClass: r.billable_class as never, periodKey: r.period_key, currency: r.currency.trim(), amountMinor: r.amount_minor, lineCount: r.line_count })));
  },
});
