/**
 * Pay-setup queries (17 §4.13, §5.2; E-33, M-13, 14 onboarding): rails for a country, a practitioner's setup state,
 * readiness and the payees on a rail (for rail-change notices).
 */
import { GetPayeeReadiness, GetPaySetup, ListPayeesOnRail, ListRailsForCountry } from '@pantheons/contracts/pay';
import { defineQuery, ok } from '@pantheons/kernel';
import { anyRole, isPaySystem } from '../domain/authz';
import { taxFormFor, taxReady } from '../domain/methods-tax';
import { q } from '../infra/db';
import { currentTaxProfile, getPayee, methodsOf, railsForCountry, taxProfilesOf } from '../infra/payees';
import { ProfileGetWorkAuthorisation } from '../infra/upstream';
import { callerPractitionerId } from './_shared';

function railViews(rails: Awaited<ReturnType<typeof railsForCountry>>) {
  return rails.map((r) => ({ payRailId: r.payRailId, countryCode: r.countryCode, rail: r.rail, sourceCurrency: r.sourceCurrency, payoutCurrency: r.payoutCurrency, fee: r.fee, feeBorneBy: r.feeBorneBy, speedMinBusinessDays: r.speedMinBusinessDays, speedMaxBusinessDays: r.speedMaxBusinessDays, priority: r.priority, status: r.status, retireOn: r.retireOn }));
}

function methodViews(methods: Awaited<ReturnType<typeof methodsOf>>) {
  return methods.map((m) => ({ payoutMethodId: m.id, payRailId: m.payRailId, rail: m.rail, payoutCurrency: m.payoutCurrency, displayHint: m.displayHint, status: m.status, priority: m.priority, eligibleFromAt: m.eligibleFromAt, changedAt: m.changedAt, requirements: m.requirements, statusReasonCode: m.statusReasonCode, frozen: m.frozenByLockId !== null }));
}

function taxView(tp: ReturnType<typeof currentTaxProfile>) {
  return tp ? { taxProfileId: tp.id, formType: tp.formType, collectedVia: tp.collectedVia, status: tp.status, signedAt: tp.signedAt, validUntilOn: tp.validUntilOn, treatyClaimed: tp.treatyClaimed, invalidReasonCode: tp.invalidReasonCode, hasDocument: tp.fileId !== null } : null;
}

export const listRailsForCountryQuery = defineQuery(ListRailsForCountry, {
  handler: async (ctx, input) => ok(railViews(await railsForCountry(ctx.tx, input.countryCode ?? null))),
});

export const getPaySetupQuery = defineQuery(GetPaySetup, {
  authorize: (actor) => actor.kind === 'practitioner',
  handler: async (ctx, input) => {
    const practitionerId = await callerPractitionerId(ctx.tx);
    if (!practitionerId) return ok({ payee: null, countryCode: input.countryCode ?? null, rails: [], methods: [], taxProfile: null, taxFormNeeded: null, readiness: { ready: false, missing: ['payee'] }, nextPayOn: null, owedMinor: '0', methodChangeHoldHours: null });
    const payee = await getPayee(ctx.tx, practitionerId);
    const declared = await ctx.query(ProfileGetWorkAuthorisation, ctx.tx, { practitionerId });
    const countryCode = input.countryCode ?? payee?.countryCode ?? (declared.ok ? declared.value.workAuthorisation.residenceCountry : null);
    const rails = await railsForCountry(ctx.tx, countryCode);
    const methods = (await methodsOf(ctx.tx, [practitionerId])).filter((m) => m.status !== 'removed');
    const tp = currentTaxProfile(await taxProfilesOf(ctx.tx, practitionerId));
    const owed = await q(ctx.tx)<{ owed_minor: string }[]>`select coalesce(sum(owed_minor),0)::text as owed_minor from pay.get_pay_owed(${practitionerId})`;
    const next = await q(ctx.tx)<{ d: Date | null }[]>`select min(scheduled_pay_on) as d from pay.pay_cycles where status = 'open'`;
    const holdHours = await ctx.getParameter<number>('pay.method_change_hold_hours', ctx.now);
    const missing: ('payee' | 'payout_method' | 'tax_form')[] = [];
    if (!payee) missing.push('payee');
    if (!methods.some((m) => m.status === 'ready')) missing.push('payout_method');
    if (!taxReady(tp)) missing.push('tax_form');
    const form = countryCode ? taxFormFor(countryCode, rails[0]?.rail ?? null) : null;
    return ok({
      payee: payee ? { payeeId: payee.id, countryCode: payee.countryCode, contractCurrency: payee.contractCurrency, status: payee.status } : null,
      countryCode, rails: railViews(rails), methods: methodViews(methods), taxProfile: taxView(tp),
      taxFormNeeded: !taxReady(tp) && form ? { formType: form.formType, collectedVia: form.collectedVia } : null,
      readiness: { ready: missing.length === 0, missing }, nextPayOn: next[0]?.d ? next[0].d.toISOString().slice(0, 10) : null,
      owedMinor: owed[0]?.owed_minor ?? '0', methodChangeHoldHours: holdHours.ok && typeof holdHours.value.value === 'number' ? holdHours.value.value : null,
    });
  },
});

export const getPayeeReadinessQuery = defineQuery(GetPayeeReadiness, {
  authorize: (actor, input) => isPaySystem(actor) || anyRole(actor, ['finance_preparer', 'finance_approver', 'delivery_lead']) || (actor.kind === 'practitioner' && actor.practitionerId === input.practitionerId),
  handler: async (ctx, input) => {
    const payee = await getPayee(ctx.tx, input.practitionerId);
    const methods = (await methodsOf(ctx.tx, [input.practitionerId])).filter((m) => m.status !== 'removed');
    const tp = currentTaxProfile(await taxProfilesOf(ctx.tx, input.practitionerId));
    const missing: ('payee' | 'payout_method' | 'tax_form')[] = [];
    if (!payee) missing.push('payee');
    if (!methods.some((m) => m.status === 'ready')) missing.push('payout_method');
    if (!taxReady(tp)) missing.push('tax_form');
    return ok({ ready: missing.length === 0, missing });
  },
});

export const listPayeesOnRailQuery = defineQuery(ListPayeesOnRail, {
  authorize: (actor) => isPaySystem(actor) || anyRole(actor, ['finance_preparer', 'finance_approver']),
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx)<{ practitioner_id: string }[]>`select distinct practitioner_id from pay.payout_methods where pay_rail_id = ${input.payRailId} and status <> 'removed'`;
    return ok({ practitionerIds: rows.map((r) => r.practitioner_id) });
  },
});
