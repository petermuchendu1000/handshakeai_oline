/**
 * Practitioner pay home (17 §5.2; E-29 overview and E-29 tile) and the public pay sheet (M-10). GetPayOverview folds
 * the caller's balances, cycle, next pay, holds, disputes, recent statements and the action strip; GetPayTile is the
 * E-01 summary. All read through RLS (own rows). GetPublicPaySheet is anonymous (published method, schedule, rails).
 */
import { GetPayOverview, GetPayTile, GetPublicPaySheet } from '@pantheons/contracts/pay';
import { defineQuery, ok } from '@pantheons/kernel';
import { currentTaxProfile, getPayee, methodsOf, railsForCountry, taxProfilesOf } from '../infra/payees';
import { versionCards } from '../infra/rates';
import { q } from '../infra/db';
import { upcomingCycles } from '../commands/_schedule';
import { callerPractitionerId } from './_shared';

async function balances(tx: Parameters<typeof getPayee>[0], practitionerId: string) {
  const rows = await q(tx)<{ currency: string; submitted_minor: string; accepted_minor: string; held_minor: string; in_payment_minor: string }[]>`
    select currency, submitted_minor::text, accepted_minor::text, held_minor::text, in_payment_minor::text from pay.get_pay_owed(${practitionerId})`;
  return rows.map((r) => ({ currency: r.currency.trim(), submittedMinor: r.submitted_minor, acceptedMinor: r.accepted_minor, heldMinor: r.held_minor, inPaymentMinor: r.in_payment_minor }));
}

export const getPayOverviewQuery = defineQuery(GetPayOverview, {
  authorize: (actor) => actor.kind === 'practitioner',
  handler: async (ctx) => {
    const practitionerId = await callerPractitionerId(ctx.tx);
    const empty = { asOf: ctx.now, payee: null, balances: [], paidThisYear: [], nextPay: null, currentCycle: null, hoursThisCycleSeconds: 0, series: [], action: null, holds: [], openDisputes: { count: 0, top: null }, recentStatements: [], lateIncidents: { count: 0, credited: 0 }, method: null, taxProfile: null };
    if (!practitionerId) return ok(empty);
    const payee = await getPayee(ctx.tx, practitionerId);
    const bals = await balances(ctx.tx, practitionerId);
    const cyc = await q(ctx.tx)<{ id: string; period_start_at: Date; cutoff_at: Date; scheduled_pay_on: Date; send_not_before_at: Date; status: string }[]>`select id, period_start_at, cutoff_at, scheduled_pay_on, send_not_before_at, status from pay.pay_cycles where status = 'open'`;
    const c = cyc[0];
    const holds = await q(ctx.tx)<{ id: string; held_amount_minor: string; currency: string; basis_type: string; basis_id: string; status: string; activated_at: Date | null; line_count: number }[]>`
      select h.id, h.held_amount_minor::text, h.currency, h.basis_type, h.basis_id, h.status, h.activated_at, (select count(*)::int from pay.hold_lines hl where hl.hold_id = h.id) as line_count from pay.holds h where h.practitioner_id = ${practitionerId} and h.status in ('proposed','active') order by h.created_at desc`;
    const disputes = await q(ctx.tx)<{ id: string; ref: string; category: string }[]>`select id, ref, category from pay.pay_disputes where practitioner_id = ${practitionerId} and status in ('received','with_finance','needs_input','in_second_review','escalated') order by created_at desc`;
    const statements = await q(ctx.tx)<{ id: string; ref: string; kind: string; cycle_id: string | null; scheduled_pay_on: Date; published_at: Date; currency: string; gross: string; credits: string; held: string; debits: string; net: string; paid_seconds: number }[]>`
      select s.id, s.ref, s.kind, s.cycle_id, r.scheduled_pay_on, s.published_at, s.currency, s.gross_minor::text as gross, s.credits_minor::text as credits, s.held_minor::text as held, s.debits_minor::text as debits, s.net_minor::text as net,
             (select coalesce(sum(coalesce(sl.paid_seconds,0)),0)::int from pay.statement_lines sl where sl.statement_id = s.id) as paid_seconds
        from pay.statements s join pay.pay_runs r on r.id = s.pay_run_id order by s.published_at desc limit 6`;
    const late = await q(ctx.tx)<{ count: number; credited: number }[]>`select count(*)::int as count, count(*) filter (where status = 'credited')::int as credited from pay.late_pay_incidents where practitioner_id = ${practitionerId}`;
    const hoursRow = c ? await q(ctx.tx)<{ s: string | null }[]>`select sum(l.paid_seconds)::text as s from pay.pay_lines l where l.practitioner_id = ${practitionerId} and l.cycle_id = ${c.id} and l.paid_seconds is not null` : [];
    const methods = (await methodsOf(ctx.tx, [practitionerId])).filter((m) => m.status !== 'removed').sort((a, b) => a.priority - b.priority);
    const tp = currentTaxProfile(await taxProfilesOf(ctx.tx, practitionerId));
    const method = methods[0];
    const paidThisYear = await q(ctx.tx)<{ currency: string; amount: string; run_count: number; late_count: number }[]>`
      select i.currency, sum(i.net_amount_minor)::text as amount, count(distinct i.pay_run_id)::int as run_count, 0::int as late_count
        from pay.pay_run_items i where i.practitioner_id = ${practitionerId} and i.status = 'paid' and extract(year from i.updated_at) = extract(year from ${ctx.now}::timestamptz) group by i.currency`;
    return ok({
      asOf: ctx.now,
      payee: payee ? { countryCode: payee.countryCode, contractCurrency: payee.contractCurrency, status: payee.status, paidThisYearBasis: 'calendar_year' as const } : null,
      balances: bals,
      paidThisYear: paidThisYear.map((p) => ({ currency: p.currency.trim(), amountMinor: p.amount, runCount: p.run_count, lateCount: p.late_count })),
      nextPay: c ? { scheduledPayOn: c.scheduled_pay_on.toISOString().slice(0, 10), cutoffAt: c.cutoff_at.toISOString(), amountMinor: bals[0]?.acceptedMinor ?? null, currency: bals[0]?.currency ?? null, methodHint: method?.displayHint ?? null, status: method?.status === 'ready' ? 'scheduled' as const : 'waiting_for_method' as const } : null,
      currentCycle: c ? { cycleId: c.id, periodStartAt: c.period_start_at.toISOString(), cutoffAt: c.cutoff_at.toISOString(), scheduledPayOn: c.scheduled_pay_on.toISOString().slice(0, 10), sendNotBeforeAt: c.send_not_before_at.toISOString(), status: c.status as 'open' } : null,
      hoursThisCycleSeconds: Number(hoursRow[0]?.s ?? '0'),
      series: statements.map((s) => ({ cycleId: s.cycle_id ?? s.id, scheduledPayOn: s.scheduled_pay_on.toISOString().slice(0, 10), currency: s.currency.trim(), paidMinor: s.net, pendingMinor: '0', heldMinor: s.held })).reverse(),
      action: method && method.status === 'needs_attention' ? { kind: 'method_needs_attention' as const, tone: 'notice' as const, amountMinor: null, currency: null, date: null, href: '/pay/setup' } : !method ? { kind: 'method_missing' as const, tone: 'notice' as const, amountMinor: null, currency: null, date: null, href: '/pay/setup' } : null,
      holds: holds.map((h) => ({ holdId: h.id, amountMinor: h.held_amount_minor, currency: h.currency.trim(), basisType: h.basis_type as never, basisId: h.basis_id, status: h.status as never, activatedAt: h.activated_at ? h.activated_at.toISOString() : null, lineCount: h.line_count })),
      openDisputes: { count: disputes.length, top: disputes[0] ? { disputeId: disputes[0].id, ref: disputes[0].ref, category: disputes[0].category } : null },
      recentStatements: statements.map((s) => ({ statementId: s.id, ref: s.ref, kind: s.kind as never, cycleId: s.cycle_id, periodStartAt: null, cutoffAt: null, scheduledPayOn: s.scheduled_pay_on.toISOString().slice(0, 10), publishedAt: s.published_at.toISOString(), currency: s.currency.trim(), grossMinor: s.gross, creditsMinor: s.credits, heldMinor: s.held, debitsMinor: s.debits, netMinor: s.net, paidSeconds: s.paid_seconds, status: 'paid' as const })),
      lateIncidents: { count: late[0]?.count ?? 0, credited: late[0]?.credited ?? 0 },
      method: method ? { payoutMethodId: method.id, payRailId: method.payRailId, rail: method.rail, payoutCurrency: method.payoutCurrency, displayHint: method.displayHint, status: method.status, priority: method.priority, eligibleFromAt: method.eligibleFromAt, changedAt: method.changedAt, requirements: method.requirements, statusReasonCode: method.statusReasonCode, frozen: method.frozenByLockId !== null } : null,
      taxProfile: tp ? { taxProfileId: tp.id, formType: tp.formType, collectedVia: tp.collectedVia, status: tp.status, signedAt: tp.signedAt, validUntilOn: tp.validUntilOn, treatyClaimed: tp.treatyClaimed, invalidReasonCode: tp.invalidReasonCode, hasDocument: tp.fileId !== null } : null,
    });
  },
});

export const getPayTileQuery = defineQuery(GetPayTile, {
  authorize: (actor) => actor.kind === 'practitioner',
  handler: async (ctx) => {
    const practitionerId = await callerPractitionerId(ctx.tx);
    if (!practitionerId) return ok({ pendingMinor: null, currency: null, nextPayOn: null, actionNeeded: false });
    const bals = await balances(ctx.tx, practitionerId);
    const next = await q(ctx.tx)<{ d: Date | null }[]>`select min(scheduled_pay_on) as d from pay.pay_cycles where status = 'open'`;
    const methods = (await methodsOf(ctx.tx, [practitionerId])).filter((m) => m.status !== 'removed');
    return ok({ pendingMinor: bals[0]?.acceptedMinor ?? null, currency: bals[0]?.currency ?? null, nextPayOn: next[0]?.d ? next[0].d.toISOString().slice(0, 10) : null, actionNeeded: !methods.some((m) => m.status === 'ready') });
  },
});

export const getPublicPaySheetQuery = defineQuery(GetPublicPaySheet, {
  handler: async (ctx) => {
    const ver = await q(ctx.tx)<{ id: string; version_no: number; effective_from_at: Date; location_policy: string; overrun_cap_kind: string; overrun_cap_multiple_bps: number | null; protected_premium_bps: number; changelog: string | null }[]>`
      select v.id, v.version_no, v.effective_from_at, v.location_policy, v.overrun_cap_kind, v.overrun_cap_multiple_bps, v.protected_premium_bps, v.changelog
        from pay.rate_method_versions v join pay.rate_methods m on m.id = v.rate_method_id where v.status = 'published' and m.status = 'active' and v.effective_from_at <= ${ctx.now}::timestamptz order by v.effective_from_at desc limit 1`;
    const v = ver[0];
    const cards = v ? await versionCards(ctx.tx, v.id) : [];
    const cadence = await ctx.getParameter<string>('pay.cycle_cadence', ctx.now);
    const weekday = await ctx.getParameter<number>('pay.cycle_cutoff_weekday', ctx.now);
    const timeUtc = await ctx.getParameter<string>('pay.cycle_cutoff_time_utc', ctx.now);
    const offset = await ctx.getParameter<number>('pay.pay_day_offset_business_days', ctx.now);
    const tz = await ctx.getParameter<string>('pay.reference_time_zone', ctx.now);
    const hold = await ctx.getParameter<number>('pay.method_change_hold_hours', ctx.now);
    const last = await q(ctx.tx)<{ cutoff_at: Date | null }[]>`select max(cutoff_at) as cutoff_at from pay.pay_cycles`;
    const upcoming = await upcomingCycles(ctx, last[0]?.cutoff_at ? last[0].cutoff_at.toISOString() : null, 6);
    const rails = await railsForCountry(ctx.tx, null);
    const num = <T>(r: { ok: true; value: { value: unknown } } | { ok: false }): T | null => (r.ok ? (r.value.value as T) : null);
    return ok({
      method: v ? { rateMethodVersionId: v.id, versionNo: v.version_no, effectiveFromAt: v.effective_from_at.toISOString(), locationPolicy: v.location_policy as 'parity' | 'location_table', overrunCapKind: v.overrun_cap_kind as 'multiple_of_estimate_max' | 'fixed_per_subject', overrunCapMultipleBps: v.overrun_cap_multiple_bps, protectedPremiumBps: v.protected_premium_bps, changelog: v.changelog, cards: cards.map((c) => ({ rateCardId: c.id, rateMethodId: v.id, rateMethodVersionId: v.id, versionNo: v.version_no, paySubject: c.paySubject, fieldId: c.fieldId, level: c.level, payLocationGroup: c.payLocationGroup, rateMinor: c.rateMinor.toString(), rateUnit: c.rateUnit, currency: c.currency, estimateMinSeconds: c.estimateMinSeconds, estimateMaxSeconds: c.estimateMaxSeconds, capSeconds: c.capSeconds, overrunCapKind: v.overrun_cap_kind as 'multiple_of_estimate_max' | 'fixed_per_subject', overrunCapMultipleBps: v.overrun_cap_multiple_bps, protectedPremiumBps: v.protected_premium_bps })) } : null,
      schedule: { cadence: num<string>(cadence), cutoffWeekday: num<number>(weekday), cutoffTimeUtc: num<string>(timeUtc), payDayOffsetBusinessDays: num<number>(offset), referenceTimeZone: num<string>(tz), methodChangeHoldHours: num<number>(hold), upcoming: upcoming.map((u) => ({ cycleId: '00000000-0000-0000-0000-000000000000', periodStartAt: u.periodStartAt, cutoffAt: u.cutoffAt, scheduledPayOn: u.scheduledPayOn, sendNotBeforeAt: u.sendNotBeforeAt, status: 'open' as const })) },
      rails: rails.map((r) => ({ payRailId: r.payRailId, countryCode: r.countryCode, rail: r.rail, sourceCurrency: r.sourceCurrency, payoutCurrency: r.payoutCurrency, fee: r.fee, feeBorneBy: r.feeBorneBy, speedMinBusinessDays: r.speedMinBusinessDays, speedMaxBusinessDays: r.speedMaxBusinessDays, priority: r.priority, status: r.status, retireOn: r.retireOn })),
    });
  },
});
