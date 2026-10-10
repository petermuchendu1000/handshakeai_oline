/**
 * Ops reads (17 §5.2; A-19 disputes and holds, A-20 rate tables). ListDisputesAndHolds is the A-19 queue (A-01 tile
 * reads it, R-035); GetRateTables is A-20 (every method version and its cards, plus the rails).
 */
import { GetRateTables, ListDisputesAndHolds } from '@pantheons/contracts/pay';
import { defineQuery, ok } from '@pantheons/kernel';
import { canReadPay } from './_shared';
import { canReadRates } from '../domain/authz';
import { OPEN_DISPUTE_STATUSES } from '../domain/holds-disputes';
import { q } from '../infra/db';
import { railsForCountry } from '../infra/payees';

/** A hold is open while it is proposed or active (17 §3.3). */
const OPEN_HOLD_STATUSES = ['proposed', 'active'] as const;

export const listDisputesAndHoldsQuery = defineQuery(ListDisputesAndHolds, {
  authorize: (actor) => canReadPay(actor),
  handler: async (ctx, input) => {
    const open = [...OPEN_DISPUTE_STATUSES];
    const disputes = await q(ctx.tx).unsafe<Record<string, unknown>[]>(
      `select d.id, d.ref, d.category, d.status, d.outcome, d.amount_in_question_minor::text as aiq, d.expected_amount_minor::text as expected, d.currency, d.created_at, d.acknowledge_by_at, d.decide_by_on, d.practitioner_id, d.opened_by_kind, d.decision_level,
              (select ref from pay.statements st where st.id = d.statement_id) as statement_ref,
              (select count(*)::int from pay.pay_dispute_lines dl where dl.pay_dispute_id = d.id) as line_count
         from pay.pay_disputes d where ${input.status === 'open' ? 'd.status = any($1)' : 'true'} order by d.decide_by_on nulls last, d.created_at desc limit 200`,
      input.status === 'open' ? [open] as never : []);
    // The status filter is a fixed clause chosen by `input.status`, spliced through `.unsafe` with its values bound:
    // a tagged template would bind the clause itself as a parameter and Postgres would refuse `from pay.holds $1`.
    const holds = await q(ctx.tx).unsafe<Record<string, unknown>[]>(
      `select h.id, h.held_amount_minor::text as amount, h.currency, h.basis_type, h.basis_id, h.status, h.activated_at, h.practitioner_id, h.reason_code, h.created_at, h.proposed_by, h.approved_by, h.hold_sla_clock_id, h.resolution,
              (select count(*)::int from pay.hold_lines hl where hl.hold_id = h.id) as line_count
         from pay.holds h where ${input.status === 'open' ? 'h.status = any($1)' : 'true'} order by h.created_at desc limit 200`,
      input.status === 'open' ? [OPEN_HOLD_STATUSES] as never : []);
    const counts = await q(ctx.tx)<{ open_disputes: number; active_holds: number; proposed_holds: number }[]>`
      select (select count(*)::int from pay.pay_disputes where status = any(${open})) as open_disputes,
             (select count(*)::int from pay.holds where status = 'active') as active_holds,
             (select count(*)::int from pay.holds where status = 'proposed') as proposed_holds`;
    return ok({
      disputes: disputes.map((d) => ({ disputeId: d['id'] as string, ref: d['ref'] as string, category: d['category'] as never, status: d['status'] as never, outcome: (d['outcome'] as never) ?? null, amountInQuestionMinor: (d['aiq'] as string | null) ?? null, expectedAmountMinor: (d['expected'] as string | null) ?? null, currency: (d['currency'] as string).trim(), createdAt: (d['created_at'] as Date).toISOString(), acknowledgeByAt: d['acknowledge_by_at'] ? (d['acknowledge_by_at'] as Date).toISOString() : null, decideByOn: d['decide_by_on'] ? (d['decide_by_on'] as Date).toISOString().slice(0, 10) : null, statementRef: (d['statement_ref'] as string | null) ?? null, lineCount: d['line_count'] as number, firstLineType: null, ownerRole: null, practitionerId: d['practitioner_id'] as string, openedByKind: d['opened_by_kind'] as 'practitioner' | 'staff', decisionLevel: d['decision_level'] as number })),
      holds: holds.map((h) => ({ holdId: h['id'] as string, amountMinor: h['amount'] as string, currency: (h['currency'] as string).trim(), basisType: h['basis_type'] as never, basisId: h['basis_id'] as string, status: h['status'] as never, activatedAt: h['activated_at'] ? (h['activated_at'] as Date).toISOString() : null, lineCount: h['line_count'] as number, practitionerId: h['practitioner_id'] as string, reasonCode: h['reason_code'] as string, createdAt: (h['created_at'] as Date).toISOString(), proposedBy: h['proposed_by'] as string, approvedBy: (h['approved_by'] as string | null) ?? null, slaClockId: (h['hold_sla_clock_id'] as string | null) ?? null, resolution: (h['resolution'] as string | null) ?? null })),
      counts: { openDisputes: counts[0]?.open_disputes ?? 0, activeHolds: counts[0]?.active_holds ?? 0, proposedHolds: counts[0]?.proposed_holds ?? 0 },
    });
  },
});

export const getRateTablesQuery = defineQuery(GetRateTables, {
  authorize: (actor) => canReadRates(actor),
  handler: async (ctx) => {
    const methods = await q(ctx.tx)<{ id: string; key: string; name: string; current_version_id: string | null }[]>`select id, key, name, current_version_id from pay.rate_methods order by key`;
    const out = [];
    for (const m of methods) {
      const versions = await q(ctx.tx)<Record<string, unknown>[]>`select id, version_no, status, effective_from_at, published_at, location_policy, overrun_cap_kind, overrun_cap_multiple_bps, protected_premium_bps, unit_overrun_rule, changelog, content_sha256, created_by from pay.rate_method_versions where rate_method_id = ${m.id} order by version_no desc`;
      const vviews = [];
      for (const v of versions) {
        const cards = await q(ctx.tx)<Record<string, unknown>[]>`select id, pay_subject, field_id, level, pay_location_group, rate_minor::text as rate, rate_unit, currency, estimate_min_seconds, estimate_max_seconds, cap_seconds from pay.rate_cards where rate_method_version_id = ${v['id'] as string} order by pay_subject`;
        vviews.push({ rateMethodVersionId: v['id'] as string, versionNo: v['version_no'] as number, status: v['status'] as never, effectiveFromAt: v['effective_from_at'] ? (v['effective_from_at'] as Date).toISOString() : null, publishedAt: v['published_at'] ? (v['published_at'] as Date).toISOString() : null, locationPolicy: v['location_policy'] as string, overrunCapKind: v['overrun_cap_kind'] as string, overrunCapMultipleBps: (v['overrun_cap_multiple_bps'] as number | null) ?? null, protectedPremiumBps: v['protected_premium_bps'] as number, unitOverrunRule: v['unit_overrun_rule'] as string, changelog: (v['changelog'] as string | null) ?? null, contentSha256: (v['content_sha256'] as string | null) ?? null, createdBy: (v['created_by'] as string | null) ?? null, cards: cards.map((c) => ({ rateCardId: c['id'] as string, rateMethodVersionId: v['id'] as string, versionNo: v['version_no'] as number, paySubject: c['pay_subject'] as never, fieldId: (c['field_id'] as string | null) ?? null, level: (c['level'] as never) ?? null, payLocationGroup: c['pay_location_group'] as string, rateMinor: c['rate'] as string, rateUnit: c['rate_unit'] as never, currency: (c['currency'] as string).trim(), estimateMinSeconds: (c['estimate_min_seconds'] as number | null) ?? null, estimateMaxSeconds: (c['estimate_max_seconds'] as number | null) ?? null, capSeconds: (c['cap_seconds'] as number | null) ?? null })) });
      }
      out.push({ rateMethodId: m.id, key: m.key, name: m.name, currentVersionId: m.current_version_id, versions: vviews });
    }
    const rails = await railsForCountry(ctx.tx, null, true);
    return ok({ methods: out, rails: rails.map((r) => ({ payRailId: r.payRailId, countryCode: r.countryCode, rail: r.rail, sourceCurrency: r.sourceCurrency, payoutCurrency: r.payoutCurrency, fee: r.fee, feeBorneBy: r.feeBorneBy, speedMinBusinessDays: r.speedMinBusinessDays, speedMaxBusinessDays: r.speedMaxBusinessDays, priority: r.priority, status: r.status, retireOn: r.retireOn })) });
  },
});
