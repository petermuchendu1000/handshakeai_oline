/**
 * Pay query (dispute) reads (17 §4.9, §5.2; E-32, A-19). ListPayDisputes and GetPayDispute for the practitioner and
 * for staff (through RLS); messages and lines read from the dispute's joins. "Pay query" is the UI term.
 */
import { GetPayDispute, ListPayDisputes } from '@pantheons/contracts/pay';
import { defineQuery, ok } from '@pantheons/kernel';
import { OPEN_DISPUTE_STATUSES } from '../domain/holds-disputes';
import { q } from '../infra/db';

const DISPUTE_COLS = `d.id, d.ref, d.category, d.status, d.outcome, d.amount_in_question_minor::text as aiq, d.expected_amount_minor::text as expected,
  d.currency, d.created_at, d.acknowledge_by_at, d.decide_by_on, d.statement_id, d.practitioner_id, d.opened_by_kind, d.decision_level,
  d.assigned_to, d.decided_by, d.second_reviewer_id, d.appeal_id, d.decision_dr_id, d.second_review_window_ends_at, d.updated_at,
  (select ref from pay.statements st where st.id = d.statement_id) as statement_ref,
  (select count(*)::int from pay.pay_dispute_lines dl where dl.pay_dispute_id = d.id) as line_count,
  (select l.line_type from pay.pay_dispute_lines dl join pay.pay_lines l on l.id = dl.pay_line_id where dl.pay_dispute_id = d.id limit 1) as first_line_type`;

function summary(r: Record<string, unknown>) {
  return {
    disputeId: r['id'] as string, ref: r['ref'] as string, category: r['category'] as never, status: r['status'] as never, outcome: (r['outcome'] as never) ?? null,
    amountInQuestionMinor: (r['aiq'] as string | null) ?? null, expectedAmountMinor: (r['expected'] as string | null) ?? null, currency: (r['currency'] as string).trim(),
    createdAt: (r['created_at'] as Date).toISOString(), acknowledgeByAt: r['acknowledge_by_at'] ? (r['acknowledge_by_at'] as Date).toISOString() : null,
    decideByOn: r['decide_by_on'] ? (r['decide_by_on'] as Date).toISOString().slice(0, 10) : null, statementRef: (r['statement_ref'] as string | null) ?? null,
    lineCount: r['line_count'] as number, firstLineType: (r['first_line_type'] as never) ?? null, ownerRole: null, practitionerId: r['practitioner_id'] as string,
    openedByKind: r['opened_by_kind'] as 'practitioner' | 'staff', decisionLevel: r['decision_level'] as number,
  };
}

export const listPayDisputesQuery = defineQuery(ListPayDisputes, {
  handler: async (ctx, input) => {
    const open = [...OPEN_DISPUTE_STATUSES];
    const rows = await q(ctx.tx).unsafe<Record<string, unknown>[]>(
      `select ${DISPUTE_COLS} from pay.pay_disputes d where d.status ${input.tab === 'open' ? '= any($1)' : '<> all($1)'} order by d.created_at desc limit 200`,
      [open] as never,
    );
    return ok(rows.map(summary));
  },
});

export const getPayDisputeQuery = defineQuery(GetPayDispute, {
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx).unsafe<Record<string, unknown>[]>(`select ${DISPUTE_COLS} from pay.pay_disputes d where d.id = $1`, [input.disputeId]);
    const r = rows[0];
    if (!r) return ok({ dispute: { ...summary({}), disputeId: input.disputeId } as never, lines: [], messages: [], hold: null, otherScheduled: null, adjustments: [], canAddInformation: false, canWithdraw: false, canRequestSecondReview: false } as never);
    const base = summary(r);
    const messages = await q(ctx.tx)<{ id: string; author_kind: string; kind: string; recorded_at: Date; attachment_count: number; body: string | null }[]>`
      select m.id, m.author_kind, m.kind, m.recorded_at, cardinality(m.attachment_file_ids) as attachment_count,
             (select t.body from pay.pay_dispute_message_texts t where t.pay_dispute_message_id = m.id) as body
        from pay.pay_dispute_messages m where m.pay_dispute_id = ${input.disputeId} order by m.recorded_at`;
    const lines = await q(ctx.tx)<Record<string, unknown>[]>`
      select l.id as pay_line_id, l.line_type, l.direction, l.amount_minor::text as amount, l.work_date_on, l.engagement_id, l.brief_id, l.rate_minor::text as rate, l.rate_unit, l.logged_seconds, l.paid_seconds, l.cap_seconds, l.estimate_min_seconds, l.estimate_max_seconds, l.explanation_code, l.revision, coalesce(s.status,'submitted') as status
        from pay.pay_dispute_lines dl join pay.pay_lines l on l.id = dl.pay_line_id left join pay.pay_line_states s on s.pay_line_id = l.id where dl.pay_dispute_id = ${input.disputeId} order by l.work_date_on`;
    const adjustments = await q(ctx.tx)<{ amount_minor: string; currency: string; reason_code: string; ref: string | null }[]>`
      select a.amount_minor::text, a.currency, a.reason_code, null::text as ref from pay.adjustments a where a.dispute_id = ${input.disputeId}`;
    const dispute = { ...base, secondReviewWindowEndsAt: r['second_review_window_ends_at'] ? (r['second_review_window_ends_at'] as Date).toISOString() : null, decidedAt: null, decisionDrId: (r['decision_dr_id'] as string | null) ?? null, appealId: (r['appeal_id'] as string | null) ?? null, assignedTo: (r['assigned_to'] as string | null) ?? null, decidedBy: (r['decided_by'] as string | null) ?? null };
    return ok({
      dispute,
      lines: lines.map((l) => ({ lineNo: 0, payLineId: l['pay_line_id'] as string, presentationGroup: '', engagementId: (l['engagement_id'] as string | null) ?? null, briefId: (l['brief_id'] as string | null) ?? null, workDateOn: (l['work_date_on'] as Date).toISOString().slice(0, 10), lineType: l['line_type'] as never, status: ((l['status'] as string) === 'held' ? 'held' : (l['status'] as string) === 'paid' ? 'paid' : 'pending') as never, direction: l['direction'] as 'credit' | 'debit', amountMinor: l['amount'] as string, loggedSeconds: l['logged_seconds'] as number | null, paidSeconds: l['paid_seconds'] as number | null, capSeconds: l['cap_seconds'] as number | null, estimateMinSeconds: l['estimate_min_seconds'] as number | null, estimateMaxSeconds: l['estimate_max_seconds'] as number | null, rateMinor: (l['rate'] as string | null) ?? null, rateUnit: (l['rate_unit'] as string | null) ?? null, explanationCode: (l['explanation_code'] as string | null) ?? null, holdId: null, relatedStatementId: null, adjustmentReasonCode: null, revision: l['revision'] as number })),
      messages: messages.map((m) => ({ messageId: m.id, authorKind: m.author_kind as 'practitioner' | 'staff' | 'system', kind: m.kind as 'message' | 'information_request' | 'decision_notice', body: m.body, recordedAt: m.recorded_at.toISOString(), attachmentCount: m.attachment_count })),
      hold: null, otherScheduled: null,
      adjustments: adjustments.map((a) => ({ amountMinor: a.amount_minor, currency: a.currency.trim(), reasonCode: a.reason_code, statementRef: a.ref })),
      canAddInformation: base.status === 'needs_input' || base.status === 'with_finance', canWithdraw: OPEN_DISPUTE_STATUSES.has(base.status as never), canRequestSecondReview: base.status === 'resolved' && base.decisionLevel === 1,
    });
  },
});
