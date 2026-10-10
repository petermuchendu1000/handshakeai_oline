/**
 * Staff ledger and books reads (17 §5.2; A-18 practitioner ledger, A-16/A-17 journal and reconciliation). Pay is
 * read pseudonymously; full detail needs pay:read_full, journal needs pay_journal:read (enforced by RLS + authz).
 */
import { GetJournal, GetPractitionerPayLedger, GetReconciliationStatus } from '@pantheons/contracts/pay';
import { defineQuery, ok } from '@pantheons/kernel';
import { anyRole, isPaySystem } from '../domain/authz';
import { canReadPay } from './_shared';
import { q } from '../infra/db';

export const getPractitionerPayLedgerQuery = defineQuery(GetPractitionerPayLedger, {
  authorize: (actor) => canReadPay(actor),
  handler: async (ctx, input) => {
    const p = input.practitionerId;
    const payee = await q(ctx.tx)<{ country_code: string; contract_currency: string; status: string; closure_requested_at: Date | null }[]>`select country_code, contract_currency, status, closure_requested_at from pay.payees where practitioner_id = ${p}`;
    const bal = await q(ctx.tx)<{ currency: string; submitted_minor: string; accepted_minor: string; held_minor: string; in_payment_minor: string }[]>`select currency, submitted_minor::text, accepted_minor::text, held_minor::text, in_payment_minor::text from pay.get_pay_owed(${p})`;
    const paid = await q(ctx.tx)<{ currency: string; amount: string }[]>`select currency, sum(net_amount_minor)::text as amount from pay.pay_run_items where practitioner_id = ${p} and status = 'paid' group by currency`;
    const lines = await q(ctx.tx)<Record<string, unknown>[]>`
      select l.id, l.work_date_on, l.engagement_id, l.line_type, l.source_type, l.source_id, l.revision, l.direction, l.amount_minor::text as amount, l.currency, coalesce(s.status,'submitted') as status, s.pay_run_id, s.hold_id, l.decision_record_id, l.logged_seconds, l.paid_seconds, l.cap_seconds, l.estimate_max_seconds
        from pay.pay_lines l left join pay.pay_line_states s on s.pay_line_id = l.id where l.practitioner_id = ${p} order by l.work_date_on desc, l.id limit 500`;
    const holds = await q(ctx.tx)<Record<string, unknown>[]>`select h.id, h.held_amount_minor::text as amount, h.currency, h.basis_type, h.basis_id, h.status, h.activated_at, h.reason_code, h.proposed_dr_id, h.approved_dr_id, h.hold_sla_clock_id, (select count(*)::int from pay.hold_lines hl where hl.hold_id = h.id) as line_count from pay.holds h where h.practitioner_id = ${p} order by h.created_at desc`;
    const methods = await q(ctx.tx)<Record<string, unknown>[]>`select m.id, m.pay_rail_id, r.rail, m.payout_currency, m.display_hint, m.status, m.priority, m.eligible_from_at, m.changed_at, m.provider_requirements, m.status_reason_code, m.frozen_by_lock_id from pay.payout_methods m join pay.pay_rails r on r.id = m.pay_rail_id where m.practitioner_id = ${p} and m.status <> 'removed' order by m.priority`;
    const adjustments = await q(ctx.tx)<Record<string, unknown>[]>`select id, direction, amount_minor::text as amount, currency, reason_code, decision_record_id, recorded_at from pay.adjustments where practitioner_id = ${p} order by recorded_at desc`;
    const oldestHold = await q(ctx.tx)<{ d: Date | null }[]>`select min(activated_at) as d from pay.holds where practitioner_id = ${p} and status = 'active'`;
    return ok({
      practitionerId: p, masked: !(isPaySystem(ctx.actor) || anyRole(ctx.actor, ['finance_preparer', 'finance_approver'])),
      payee: payee[0] ? { countryCode: payee[0].country_code, contractCurrency: payee[0].contract_currency.trim(), status: payee[0].status as never, closureRequestedAt: payee[0].closure_requested_at ? payee[0].closure_requested_at.toISOString() : null } : null,
      balances: bal.map((b) => ({ currency: b.currency.trim(), submittedMinor: b.submitted_minor, acceptedMinor: b.accepted_minor, heldMinor: b.held_minor, inPaymentMinor: b.in_payment_minor })),
      paidToDate: paid.map((x) => ({ currency: x.currency.trim(), amountMinor: x.amount })),
      oldestHoldActivatedAt: oldestHold[0]?.d ? oldestHold[0].d.toISOString() : null,
      lines: lines.map((l) => ({ payLineId: l['id'] as string, workDateOn: (l['work_date_on'] as Date).toISOString().slice(0, 10), engagementId: (l['engagement_id'] as string | null) ?? null, lineType: l['line_type'] as never, sourceType: l['source_type'] as string, sourceId: l['source_id'] as string, revision: l['revision'] as number, direction: l['direction'] as 'credit' | 'debit', amountMinor: l['amount'] as string, currency: (l['currency'] as string).trim(), status: l['status'] as never, payRunId: (l['pay_run_id'] as string | null) ?? null, holdId: (l['hold_id'] as string | null) ?? null, decisionRecordId: (l['decision_record_id'] as string | null) ?? null, loggedSeconds: l['logged_seconds'] as number | null, paidSeconds: l['paid_seconds'] as number | null, capSeconds: l['cap_seconds'] as number | null, estimateMaxSeconds: l['estimate_max_seconds'] as number | null, events: [] })),
      holds: holds.map((h) => ({ holdId: h['id'] as string, amountMinor: h['amount'] as string, currency: (h['currency'] as string).trim(), basisType: h['basis_type'] as never, basisId: h['basis_id'] as string, status: h['status'] as never, activatedAt: h['activated_at'] ? (h['activated_at'] as Date).toISOString() : null, lineCount: h['line_count'] as number, reasonCode: h['reason_code'] as string, proposedDrId: h['proposed_dr_id'] as string, approvedDrId: (h['approved_dr_id'] as string | null) ?? null, slaClockId: (h['hold_sla_clock_id'] as string | null) ?? null })),
      methods: methods.map((m) => ({ payoutMethodId: m['id'] as string, payRailId: m['pay_rail_id'] as string, rail: m['rail'] as string, payoutCurrency: (m['payout_currency'] as string).trim(), displayHint: (m['display_hint'] as string | null) ?? null, status: m['status'] as never, priority: m['priority'] as 1 | 2, eligibleFromAt: (m['eligible_from_at'] as Date).toISOString(), changedAt: (m['changed_at'] as Date).toISOString(), requirements: (m['provider_requirements'] as string[]) ?? [], statusReasonCode: (m['status_reason_code'] as string | null) ?? null, frozen: m['frozen_by_lock_id'] !== null })),
      adjustments: adjustments.map((a) => ({ adjustmentId: a['id'] as string, direction: a['direction'] as 'credit' | 'debit', amountMinor: a['amount'] as string, currency: (a['currency'] as string).trim(), reasonCode: a['reason_code'] as string, decisionRecordId: a['decision_record_id'] as string, recordedAt: (a['recorded_at'] as Date).toISOString() })),
      workLogCrossCheck: lines.filter((l) => l['source_type'] === 'work_session').map((l) => ({ sourceId: l['source_id'] as string, loggedSeconds: l['logged_seconds'] as number | null, paidSeconds: l['paid_seconds'] as number | null, capSeconds: l['cap_seconds'] as number | null, estimateMaxSeconds: l['estimate_max_seconds'] as number | null })),
    });
  },
});

export const getJournalQuery = defineQuery(GetJournal, {
  authorize: (actor) => isPaySystem(actor) || anyRole(actor, ['finance_preparer', 'finance_approver', 'external_auditor']),
  handler: async (ctx, input) => {
    const entries = await q(ctx.tx).unsafe<Record<string, unknown>[]>(
      `select e.id, e.entry_type, e.effective_at, e.period_key, e.description_code, e.source_type, e.reverses_entry_id,
              exists (select 1 from pay.journal_entries r where r.reverses_entry_id = e.id) as reversed
         from pay.journal_entries e
        where ($2::text is null or e.period_key = $2)
          and ($1::uuid is null or exists (select 1 from pay.journal_postings p join pay.gl_accounts a on a.id = p.gl_account_id where p.journal_entry_id = e.id and a.practitioner_id = $1))
        order by e.effective_at desc limit $3`,
      [input.practitionerId ?? null, input.periodKey ?? null, input.limit] as never);
    const entryIds = entries.map((e) => e['id'] as string);
    const postings = entryIds.length > 0 ? await q(ctx.tx).unsafe<Record<string, unknown>[]>(
      `select p.journal_entry_id, p.line_no, a.code, a.name, p.direction, p.amount_minor::text as amount, p.currency, a.practitioner_id
         from pay.journal_postings p join pay.gl_accounts a on a.id = p.gl_account_id where p.journal_entry_id = any($1::uuid[]) order by p.journal_entry_id, p.line_no`,
      [entryIds] as never) : [];
    const byEntry = new Map<string, Record<string, unknown>[]>();
    for (const p of postings) (byEntry.get(p['journal_entry_id'] as string) ?? byEntry.set(p['journal_entry_id'] as string, []).get(p['journal_entry_id'] as string)!).push(p);
    const tb = await q(ctx.tx).unsafe<{ code: string; name: string; currency: string; debit: string; credit: string }[]>(
      `select a.code, a.name, a.currency, sum(case when p.direction='debit' then p.amount_minor else 0 end)::text as debit, sum(case when p.direction='credit' then p.amount_minor else 0 end)::text as credit
         from pay.journal_postings p join pay.journal_entries e on e.id = p.journal_entry_id join pay.gl_accounts a on a.id = p.gl_account_id
        where ($1::text is null or e.period_key = $1) group by a.code, a.name, a.currency order by a.code`, [input.periodKey ?? null] as never);
    const periods = await q(ctx.tx)<{ period_key: string; status: string }[]>`select period_key, status from pay.accounting_periods order by period_key desc limit 24`;
    return ok({
      entries: entries.map((e) => ({ journalEntryId: e['id'] as string, entryType: e['entry_type'] as string, effectiveAt: (e['effective_at'] as Date).toISOString(), periodKey: e['period_key'] as string, descriptionCode: e['description_code'] as string, sourceType: e['source_type'] as string, reversesEntryId: (e['reverses_entry_id'] as string | null) ?? null, reversed: e['reversed'] as boolean, postings: (byEntry.get(e['id'] as string) ?? []).map((p) => ({ lineNo: p['line_no'] as number, code: p['code'] as string, name: p['name'] as string, direction: p['direction'] as 'debit' | 'credit', amountMinor: p['amount'] as string, currency: (p['currency'] as string).trim(), practitionerId: (p['practitioner_id'] as string | null) ?? null })) })),
      trialBalance: tb.map((t) => ({ code: t.code, name: t.name, currency: t.currency.trim(), debitMinor: t.debit, creditMinor: t.credit })),
      periods: periods.map((p) => ({ periodKey: p.period_key, status: p.status as 'open' | 'closing' | 'closed' })),
    });
  },
});

export const getReconciliationStatusQuery = defineQuery(GetReconciliationStatus, {
  authorize: (actor) => isPaySystem(actor) || anyRole(actor, ['finance_preparer', 'finance_approver', 'external_auditor']),
  handler: async (ctx) => {
    const latest = await q(ctx.tx)<Record<string, unknown>[]>`select distinct on (kind, provider_account_id) id, kind, provider_account_id, status, window_end_at, finished_at, matched_count, exception_count from pay.reconciliation_runs order by kind, provider_account_id, window_end_at desc limit 50`;
    const open = await q(ctx.tx)<Record<string, unknown>[]>`select id, exception_type, severity, status, provider_account_id, practitioner_id, expected_minor::text as expected, actual_minor::text as actual, currency, first_seen_at, last_seen_at from pay.reconciliation_exceptions where status in ('open','investigating') order by severity, first_seen_at desc`;
    const counts = await q(ctx.tx)<{ open: number; blocking: number }[]>`select count(*)::int as open, count(*) filter (where severity='blocking')::int as blocking from pay.reconciliation_exceptions where status in ('open','investigating')`;
    const periods = await q(ctx.tx)<{ period_key: string; status: string }[]>`select period_key, status from pay.accounting_periods order by period_key desc limit 12`;
    return ok({
      latestRuns: latest.map((r) => ({ reconciliationRunId: r['id'] as string, kind: r['kind'] as string, providerAccountId: (r['provider_account_id'] as string | null) ?? null, status: r['status'] as string, windowEndAt: (r['window_end_at'] as Date).toISOString(), finishedAt: r['finished_at'] ? (r['finished_at'] as Date).toISOString() : null, matched: r['matched_count'] as number, exceptions: r['exception_count'] as number })),
      openExceptions: open.map((e) => ({ exceptionId: e['id'] as string, type: e['exception_type'] as string, severity: e['severity'] as 'blocking' | 'warning', status: e['status'] as string, providerAccountId: (e['provider_account_id'] as string | null) ?? null, practitionerId: (e['practitioner_id'] as string | null) ?? null, expectedMinor: (e['expected'] as string | null) ?? null, actualMinor: (e['actual'] as string | null) ?? null, currency: e['currency'] ? (e['currency'] as string).trim() : null, firstSeenAt: (e['first_seen_at'] as Date).toISOString(), lastSeenAt: (e['last_seen_at'] as Date).toISOString() })),
      counts: { open: counts[0]?.open ?? 0, blocking: counts[0]?.blocking ?? 0 },
      periods: periods.map((p) => ({ periodKey: p.period_key, status: p.status as 'open' | 'closing' | 'closed' })),
    });
  },
});
