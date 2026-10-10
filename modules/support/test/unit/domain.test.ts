import { describe, expect, test } from 'vitest';
import { allowedEscalationTargets, canStaffResolve, canTransition, excerpt, planReply, reopenUntil, staffPublicLabel } from '../../src/domain/ticket';
import { addCalendarMonths, extendedDueAt, regimeForCountry, statutoryDueAt } from '../../src/domain/privacy';
import { containsPii, scrubPii } from '../../src/domain/scrub';
import { checkAnswer, numeralsIn } from '../../src/domain/ai-checks';
import { labVisibility, routeByKey, routeServes, tierClockCode } from '../../src/domain/routes';

describe('ticket state machine', () => {
  test('allowed transitions and self-loops', () => {
    expect(canTransition('open', 'waiting_on_requester')).toBe(true);
    expect(canTransition('open', 'open')).toBe(true);
    expect(canTransition('resolved', 'open')).toBe(false);
    expect(canTransition('waiting_on_requester', 'reopened')).toBe(false);
  });

  test('a staff public reply awaiting the requester stops the clock and waits', () => {
    const plan = planReply({ status: 'open', author: 'staff', awaitsRequester: true, now: '2026-10-10T00:00:00Z', reopenUntil: null });
    expect(plan).not.toBe('invalid');
    if (plan === 'invalid') return;
    expect(plan).toMatchObject({ statusAfter: 'waiting_on_requester', stopClock: true, startClock: false });
  });

  test('an interim staff reply keeps the ticket open with a fresh clock', () => {
    const plan = planReply({ status: 'open', author: 'staff', awaitsRequester: false, now: 'x', reopenUntil: null });
    if (plan === 'invalid') throw new Error('invalid');
    expect(plan).toMatchObject({ statusAfter: 'open', stopClock: true, startClock: true });
  });

  test('a requester reply after the reopen window becomes a follow-up, within it reopens', () => {
    const within = planReply({ status: 'resolved', author: 'requester', awaitsRequester: false, now: '2026-10-10T00:00:00Z', reopenUntil: '2026-10-20T00:00:00Z' });
    const after = planReply({ status: 'resolved', author: 'requester', awaitsRequester: false, now: '2026-10-25T00:00:00Z', reopenUntil: '2026-10-20T00:00:00Z' });
    expect(within).toMatchObject({ reopens: true, followUp: false });
    expect(after).toMatchObject({ reopens: false, followUp: true });
  });

  test('staff cannot reply to a resolved ticket', () => {
    expect(planReply({ status: 'resolved', author: 'staff', awaitsRequester: true, now: 'x', reopenUntil: null })).toBe('invalid');
  });

  test('staff resolve guard: answered needs a staff reply, routed needs a linked escalation', () => {
    expect(canStaffResolve('answered', 'requester', false)).toBe('needs_reply');
    expect(canStaffResolve('answered', 'staff', false)).toBe('ok');
    expect(canStaffResolve('routed', 'staff', false)).toBe('needs_linked_escalation');
    expect(canStaffResolve('routed', 'staff', true)).toBe('ok');
    expect(canStaffResolve('duplicate', 'requester', false)).toBe('ok');
  });

  test('escalation targets: ts_signal and welfare only from practitioner routes', () => {
    expect(allowedEscalationTargets('good_standing', 'practitioner')).toContain('ts_signal');
    expect(allowedEscalationTargets('lab_delivery', 'lab')).not.toContain('ts_signal');
    expect(allowedEscalationTargets('pay', 'practitioner')).toContain('pay_query');
  });

  test('staff label is first name and role, never a surname', () => {
    expect(staffPublicLabel('Sam Rivera', 'Support')).toBe('Sam · Support');
    expect(staffPublicLabel(null, 'Practitioner Advocate')).toBe('Practitioner Advocate');
  });

  test('excerpt collapses whitespace and truncates', () => {
    expect(excerpt('  a\n\n b  ')).toBe('a b');
    expect(excerpt('x'.repeat(400)).length).toBe(280);
  });

  test('reopenUntil adds whole days', () => {
    expect(reopenUntil('2026-10-10T09:00:00.000Z', 14)).toBe('2026-10-24T09:00:00.000Z');
  });
});

describe('privacy statutory clocks', () => {
  test('month rule: never later than the day count; end-of-month clamps', () => {
    expect(addCalendarMonths('2026-01-31T00:00:00.000Z', 1)).toBe('2026-02-28T00:00:00.000Z');
    const due = statutoryDueAt('uk_gdpr', '2026-01-15T00:00:00.000Z', 30);
    expect(Date.parse(due)).toBeLessThanOrEqual(Date.parse('2026-02-14T00:00:00.000Z'));
  });

  test('CCPA uses day count, not the month rule', () => {
    expect(statutoryDueAt('ccpa_cpra', '2026-01-01T00:00:00.000Z', 45)).toBe('2026-02-15T00:00:00.000Z');
  });

  test('extension: (UK) GDPR totals three months from receipt', () => {
    const first = statutoryDueAt('gdpr', '2026-01-15T00:00:00.000Z', 30);
    const ext = extendedDueAt('gdpr', '2026-01-15T00:00:00.000Z', first, 60);
    expect(Date.parse(ext)).toBeLessThanOrEqual(Date.parse(addCalendarMonths('2026-01-15T00:00:00.000Z', 3)) + 1);
  });

  test('regime from country', () => {
    expect(regimeForCountry('GB')).toBe('uk_gdpr');
    expect(regimeForCountry('DE')).toBe('gdpr');
    expect(regimeForCountry('US', 'CA')).toBe('ccpa_cpra');
    expect(regimeForCountry('US', 'NY')).toBe('other');
    expect(regimeForCountry(null)).toBe('uk_gdpr');
  });
});

describe('PII scrubber (C15)', () => {
  test('removes emails, phones, references and long numbers', () => {
    const out = scrubPii('Email me at jo@x.com or +44 7700 900123, ref TK-7K2QMA, card 4111 1111 1111 1111');
    expect(out).not.toContain('jo@x.com');
    expect(out).not.toContain('900123');
    expect(out).toContain('[email]');
    expect(out).toContain('[reference]');
    expect(containsPii('plain question about pay')).toBe(false);
  });
});

describe('AI answer grounding (C8, no invented numbers)', () => {
  const sources = [{ id: 'a', title: 'Pay', text: 'You are paid every 2 weeks, on a Wednesday.' }];
  test('an unsourced number is blocked', () => {
    expect(checkAnswer({ answer: 'You are paid within 5 days.', citedSourceIds: ['a'], sources })).toEqual({ ok: false, reason: 'unsourced_number' });
  });
  test('a sourced number passes', () => {
    expect(checkAnswer({ answer: 'You are paid every 2 weeks.', citedSourceIds: ['a'], sources })).toEqual({ ok: true });
  });
  test('a citation to an unsupplied source is policy-blocked', () => {
    expect(checkAnswer({ answer: 'Yes.', citedSourceIds: ['z'], sources })).toEqual({ ok: false, reason: 'policy' });
  });
  test('an echoed email is blocked', () => {
    expect(checkAnswer({ answer: 'Write to a@b.com.', citedSourceIds: ['a'], sources })).toEqual({ ok: false, reason: 'pii_in_output' });
  });
  test('numeralsIn strips thousands separators', () => {
    expect(numeralsIn('1,000 and 2.5%')).toEqual(['1000', '2.5']);
  });
});

describe('contact route catalogue', () => {
  test('lab tickets take their priority tier; others their own clock', () => {
    const lab = routeByKey('lab_delivery');
    expect(lab).toBeDefined();
    if (lab) expect(tierClockCode(lab, 'p1', 'lab')).toBe('SLA-SUPPORT-LAB-P1');
    const pay = routeByKey('pay');
    if (pay) expect(tierClockCode(pay, null, 'practitioner')).toBe('SLA-SUPPORT-URGENT');
  });
  test('routeServes honours alsoAudiences', () => {
    const acc = routeByKey('account_access');
    if (acc) { expect(routeServes(acc, 'visitor')).toBe(true); expect(routeServes(acc, 'lab')).toBe(false); }
  });
  test('lab visibility by category', () => {
    expect(labVisibility('lab_security')).toBe('lab_security');
    expect(labVisibility('lab_billing')).toBe('lab_finance');
    expect(labVisibility('lab_delivery')).toBe('lab_org');
  });
  test('safety_welfare opens a welfare request, never a ticket', () => {
    expect(routeByKey('safety_welfare')?.redirectKind).toBe('welfare_request');
    expect(routeByKey('safety_welfare')?.slaClockCode).toBeNull();
  });
});
