import { describe, expect, test } from 'vitest';
import { checkRuleInputs, isSeededSpywareInput, reclassificationAllowed, SEEDED_FORBIDDEN_INPUTS, type CatalogueInput } from '../../src/domain/c9';
import { evaluateProposalGuards, serverChecklist, type GuardFacts } from '../../src/domain/proposal-guards';
import { decideMove, evaluateGate, parameterSetCanonical, type GateFacts } from '../../src/domain/claimability';
import { computeAllowance, civilDayIn, isoWeekStart, personalCapAllowed } from '../../src/domain/exposure';
import { isWeakening, fraudApproverRoles, disclosureModeFor } from '../../src/domain/parameters';
import { applyClockEvent, pickNext } from '../../src/domain/queue';
import { drawSample, mulberry32 } from '../../src/domain/sampling';
import { nextConsent } from '../../src/domain/consent';
import { RESTRICTION_KINDS_OPS_MAY_IMPOSE } from '../../src/domain/locks';

const allowed = (key: string, c9: CatalogueInput['c9Class'] = 'allowed', m11: string | null = null): CatalogueInput => ({ inputKey: key, c9Class: c9, disclosedOnM11Version: m11, isActive: true });

describe('C9 (OTS-3)', () => {
  const cat = [allowed('work_log.session_intervals'), allowed('work.paste_event_count', 'disclosure_required'), { inputKey: 'input.keystrokes', c9Class: 'forbidden' as const, disclosedOnM11Version: null, isActive: true }];
  test('ops.c9.forbidden_inputs_seeded: the spyware inputs are listed and recognised', () => {
    expect(SEEDED_FORBIDDEN_INPUTS.length).toBeGreaterThanOrEqual(12);
    expect(isSeededSpywareInput('input.keystrokes')).toBe(true);
    expect(isSeededSpywareInput('work_log.session_intervals')).toBe(false);
  });
  test('ops.c9.rule_inputs_allowed_only: a forbidden input is rejected', () => {
    expect(checkRuleInputs(['work_log.session_intervals'], cat)).toEqual({ ok: true });
    expect(checkRuleInputs(['input.keystrokes'], cat)).toMatchObject({ ok: false, reason: 'forbidden' });
    expect(checkRuleInputs(['work.paste_event_count'], cat)).toMatchObject({ ok: false, reason: 'not_disclosed' });
    expect(checkRuleInputs(['work.paste_event_count'], [allowed('work.paste_event_count', 'disclosure_required', 'M-11-v3')])).toEqual({ ok: true });
    expect(checkRuleInputs([], cat)).toMatchObject({ ok: false, reason: 'none_declared' });
  });
  test('ops.c9: a seeded spyware input never leaves forbidden', () => {
    expect(reclassificationAllowed('input.keystrokes', 'forbidden', 'allowed')).toBe(false);
    expect(reclassificationAllowed('work.paste_event_count', 'disclosure_required', 'allowed')).toBe(true);
    expect(reclassificationAllowed('reports.conduct_report', 'forbidden', 'allowed')).toBe(false); // from forbidden never widens
  });
});

function baseFacts(over: Partial<GuardFacts> = {}): GuardFacts {
  return {
    caseType: 'fraud', stage: 'investigating', approving: false,
    actor: { userId: 'inv', isAssignee: true, isTsLead: false, excluded: false },
    findings: [{ id: 'f1', kind: 'assert', category: 'payment', ruleRef: 'PA §7', withdrawn: false }],
    evidence: [{ evidenceItemId: 'e1', findingId: 'f1', role: 'primary', isDetectorOutput: false, isPractitionerVisible: true, redactionReasonCode: null }],
    independentSignalCount: 2, account: { status: 'received', dueAtPassed: false },
    proposal: { scope: 'new_briefs', isInterim: false, leastRestrictiveRationale: false, reasonCode: 'RESTRICT/payment_fraud', reasonCodeCurrent: true, reasoningLength: 100, evidenceItemIds: ['e1'], payEffect: 'none', holdIds: [], checklist: { reason_specific: true, evidence_visible_or_redacted: true, review_route_shown: true, pay_effect_stated: true, no_banned_words: true, dr_id_placeholder: true }, proposedBy: 'inv' },
    minReasoningChars: 80, permittedInterimScopes: ['engagement', 'new_briefs', 'referee'], linkedActiveHoldIds: [],
    ...over,
  };
}

describe('C4 guards G1–G10 (25 §4.2)', () => {
  test('a complete proposal passes', () => {
    expect(evaluateProposalGuards(baseFacts())).toEqual([]);
  });
  test('G2: a finding resting on rule outputs only is refused', () => {
    const fails = evaluateProposalGuards(baseFacts({ evidence: [{ evidenceItemId: 'r', findingId: 'f1', role: 'rule_output', isDetectorOutput: true, isPractitionerVisible: true, redactionReasonCode: null }] }));
    expect(fails.map((f) => f.guard)).toContain('G2');
  });
  test('G3 (C16): undisclosed AI use needs two independent signals, non-detector evidence and an analysis finding', () => {
    const fails = evaluateProposalGuards(baseFacts({ caseType: 'undisclosed_ai_use', independentSignalCount: 1, evidence: [{ evidenceItemId: 'd', findingId: 'f1', role: 'rule_output', isDetectorOutput: true, isPractitionerVisible: true, redactionReasonCode: null }] }));
    expect(fails.map((f) => f.guard)).toContain('G3');
  });
  test('G4: missing practitioner account blocks', () => {
    expect(evaluateProposalGuards(baseFacts({ account: { status: 'not_requested', dueAtPassed: false } })).map((f) => f.guard)).toContain('G4');
  });
  test('G5: account scope needs a least-restrictive rationale; interim scope must be permitted', () => {
    expect(evaluateProposalGuards(baseFacts({ proposal: { ...baseFacts().proposal, scope: 'account' } })).map((f) => f.guard)).toContain('G5');
    expect(evaluateProposalGuards(baseFacts({ proposal: { ...baseFacts().proposal, scope: 'account', isInterim: true } })).map((f) => f.guard)).toContain('G5');
  });
  test('G8: hold_lines with no linked active hold fails closed when 17 is unavailable', () => {
    expect(evaluateProposalGuards(baseFacts({ linkedActiveHoldIds: null, proposal: { ...baseFacts().proposal, payEffect: 'hold_lines', holdIds: ['h1'] } })).map((f) => f.guard)).toContain('G8');
  });
  test('G9: an incomplete preview checklist blocks', () => {
    expect(evaluateProposalGuards(baseFacts({ proposal: { ...baseFacts().proposal, checklist: { reason_specific: true } } })).map((f) => f.guard)).toContain('G9');
  });
  test('G10 (approve): the approver differs from the proposer and is not a system actor', () => {
    const facts = baseFacts({ approving: true, stage: 'restriction_proposed', approver: { userId: 'inv', excluded: false, hasApprovePermission: true, isSystem: false } });
    expect(evaluateProposalGuards(facts).map((f) => f.guard)).toContain('G10');
    const ok = baseFacts({ approving: true, stage: 'restriction_proposed', approver: { userId: 'lead', excluded: false, hasApprovePermission: true, isSystem: false } });
    expect(evaluateProposalGuards(ok)).toEqual([]);
  });
  test('serverChecklist never promotes a server-false tick to true', () => {
    const c = serverChecklist({ ticks: { reason_specific: true, evidence_visible_or_redacted: true, review_route_shown: true, pay_effect_stated: true, dr_id_placeholder: true }, reasoningLength: 10, minReasoningChars: 80, evidenceOk: true, bannedTerms: [], snapshotText: 'x', payEffect: 'none' });
    expect(c.reason_specific).toBe(false); // too short, despite the tick
  });
});

describe('claimability gate (25 §4.9)', () => {
  function gate(over: Partial<GateFacts> = {}): GateFacts {
    return {
      ownerSet: true, versionEffective: true, parameterKeys: ['C4.appeal_sla_business_days'], parametersEffective: new Set(['C4.appeal_sla_business_days']),
      controls: [{ controlKey: 'C4.x', probeKind: 'both', isRequiredForClaim: true, twoPersonRuleKey: 'restriction.impose', latestCi: { outcome: 'pass', runAtMs: 1000 }, latestProduction: { outcome: 'pass', runAtMs: 1000 } }],
      nowMs: 1000 + 86_400_000, maxResultAgeDays: 7, metricKeys: ['LG-C4'], liveMetrics: new Set(['LG-C4']),
      signoffs: [
        { fn: 'ops', signerId: 'a', action: 'sign', parameterSetSha256: 'sha', recordedAtMs: 2000 },
        { fn: 'legal', signerId: 'b', action: 'sign', parameterSetSha256: 'sha', recordedAtMs: 2000 },
        { fn: 'finance', signerId: 'c', action: 'sign', parameterSetSha256: 'sha', recordedAtMs: 2000 },
      ],
      currentParameterSetSha256: 'sha', minDistinctSigners: 2, revokedAtMs: null, requiresTwoPerson: true,
      eligibleByRule: new Map([['restriction.impose', 2]]), minEligibleHumans: 2, ...over,
    };
  }
  test('ops.register.claimability_gate: all conditions pass → claimable', () => {
    expect(evaluateGate(gate()).every((c) => c.passes)).toBe(true);
    expect(decideMove('not_claimable', evaluateGate(gate()))).toMatchObject({ kind: 'to_claimable' });
  });
  test('ops.register.staffing_sufficiency: too few eligible humans blocks (K4, D-73)', () => {
    const checks = evaluateGate(gate({ eligibleByRule: new Map([['restriction.impose', 1]]) }));
    expect(checks.find((c) => c.condition === 'staffing_sufficient')?.passes).toBe(false);
    expect(decideMove('claimed', checks)).toMatchObject({ kind: 'revoke', eventKind: 'auto_revoked_staffing' });
  });
  test('ops.register.auto_revoke_on_failed_probe: a failing production probe revokes a claimed commitment', () => {
    const checks = evaluateGate(gate({ controls: [{ controlKey: 'C4.x', probeKind: 'both', isRequiredForClaim: true, twoPersonRuleKey: null, latestCi: { outcome: 'pass', runAtMs: 1000 }, latestProduction: { outcome: 'fail', runAtMs: 1000 } }] }));
    expect(decideMove('claimed', checks)).toMatchObject({ kind: 'revoke', eventKind: 'auto_revoked_test_failed' });
  });
  test('metric unavailable (ledger down) fails closed', () => {
    expect(evaluateGate(gate({ liveMetrics: null })).find((c) => c.condition === 'metrics_live')?.passes).toBe(false);
  });
  test('parameterSetCanonical is order-independent', () => {
    expect(parameterSetCanonical([{ key: 'C4.b', versionNo: 2 }, { key: 'C4.a', versionNo: 1 }])).toBe(parameterSetCanonical([{ key: 'C4.a', versionNo: 1 }, { key: 'C4.b', versionNo: 2 }]));
  });
});

describe('exposure (C14)', () => {
  test('ops.c14.cap_blocks_reservation: logged + estimate over the effective cap is refused', () => {
    const a = computeAllowance({ optedIn: true, consentedCategories: ['g'], categoryKeys: ['g'], defaultDailyCap: 3600, defaultWeeklyCap: 18000, overrideDailyCaps: [], overrideWeeklyCaps: [], personalDailyCap: null, personalWeeklyCap: null, loggedToday: 3000, loggedThisWeek: 3000, inFlightEstimateMax: 1200 });
    expect(a.allowed).toBe(false);
    expect(a.reason).toBe('daily_cap');
  });
  test('ops.c14.opt_in_required: a category not consented is refused', () => {
    expect(computeAllowance({ optedIn: true, consentedCategories: ['g'], categoryKeys: ['h'], defaultDailyCap: 3600, defaultWeeklyCap: 18000, overrideDailyCaps: [], overrideWeeklyCaps: [], personalDailyCap: null, personalWeeklyCap: null, loggedToday: 0, loggedThisWeek: 0, inFlightEstimateMax: 60 }).reason).toBe('category_not_consented');
    expect(computeAllowance({ optedIn: false, consentedCategories: [], categoryKeys: ['g'], defaultDailyCap: 3600, defaultWeeklyCap: 18000, overrideDailyCaps: [], overrideWeeklyCaps: [], personalDailyCap: null, personalWeeklyCap: null, loggedToday: 0, loggedThisWeek: 0, inFlightEstimateMax: 60 }).reason).toBe('not_opted_in');
  });
  test('ops.c14.override_only_lowers: the effective cap is the minimum of default, override and personal', () => {
    const a = computeAllowance({ optedIn: true, consentedCategories: ['g'], categoryKeys: ['g'], defaultDailyCap: 3600, defaultWeeklyCap: 18000, overrideDailyCaps: [1800], overrideWeeklyCaps: [], personalDailyCap: 1200, personalWeeklyCap: null, loggedToday: 0, loggedThisWeek: 0, inFlightEstimateMax: 0 });
    expect(a.effectiveDailyCap).toBe(1200);
    expect(personalCapAllowed(1200, 3600)).toBe(true);
    expect(personalCapAllowed(4000, 3600)).toBe(false);
  });
  test('ISO week start and civil day in a zone', () => {
    expect(isoWeekStart('2026-10-10')).toBe('2026-10-05'); // Saturday → Monday
    expect(civilDayIn(Date.parse('2026-10-10T23:30:00Z'), 'Pacific/Auckland')).toBe('2026-10-11');
  });
});

describe('parameters', () => {
  test('is_weakening: a longer SLA is weaker; a lower minimum is weaker', () => {
    expect(isWeakening('C4.appeal_sla_business_days', 'business_days', 10, 15)).toBe(true);
    expect(isWeakening('C4.appeal_sla_business_days', 'business_days', 10, 5)).toBe(false);
    expect(isWeakening('C2.min_notice_days.long', 'calendar_days', 7, 3)).toBe(true);
  });
  test('fraudApproverRoles respects amount thresholds', () => {
    const v = [{ role: 'legal_approver' }, { role: 'ts_lead', max_amount_minor: '10000' }];
    expect(fraudApproverRoles(v, 5000n).sort()).toEqual(['legal_approver', 'ts_lead']);
    expect(fraudApproverRoles(v, 50000n)).toEqual(['legal_approver']);
  });
  test('disclosureModeFor reads the per-case-type list', () => {
    const v = [{ case_type: 'fraud', mode: 'at_proposal' }, { case_type: 'harassment', mode: 'at_opening' }];
    expect(disclosureModeFor(v, 'fraud')).toBe('at_proposal');
    expect(disclosureModeFor(v, 'confidentiality')).toBeNull();
  });
});

describe('queue projection and sampling', () => {
  test('stale clock events are ignored (ordering by event id)', () => {
    expect(applyClockEvent({ state: 'open', paused: false, lastEventId: 'b' }, 'breached', 'a')).toMatchObject({ kind: 'ignore', why: 'stale' });
    expect(applyClockEvent({ state: 'open', paused: false, lastEventId: 'a' }, 'breached', 'b')).toMatchObject({ kind: 'update', state: 'breached' });
  });
  test('"Open next item" picks the oldest breached, then at-risk, then open, by due time', () => {
    const next = pickNext([{ state: 'open', dueAt: '2026-01-01' }, { state: 'breached', dueAt: '2026-02-01' }, { state: 'at_risk', dueAt: '2026-01-02' }]);
    expect(next?.state).toBe('breached');
  });
  test('drawSample is reproducible from a seed and input-order independent', () => {
    expect(drawSample(['a', 'b', 'c', 'd', 'e'], 3, 42)).toEqual(drawSample(['e', 'd', 'c', 'b', 'a'], 3, 42));
    expect(mulberry32(1)()).toBeGreaterThanOrEqual(0);
  });
});

describe('consent (C14, no penalty)', () => {
  test('step-away is always allowed when opted in and writes no categories', () => {
    const r = nextConsent({ versionNo: 1, status: 'opted_in', categories: ['g'], personalDailyCapSeconds: null, personalWeeklyCapSeconds: null, warnBeforeEach: false }, 'step_away', {}, { activeCategories: ['g'], defaultDailyCap: 3600, defaultWeeklyCap: 18000 });
    expect(r.ok && r.row.status).toBe('stepped_away');
    expect(r.ok && r.row.categories).toEqual([]);
  });
  test('a personal cap above the default is refused', () => {
    const r = nextConsent(null, 'opt_in', { categories: ['g'], dailyCap: 9999 }, { activeCategories: ['g'], defaultDailyCap: 3600, defaultWeeklyCap: 18000 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('personalCapAboveDefault');
  });
});

describe('ops.c5.lock_never_withholds_pay_owed / integration round 4 ruling', () => {
  test('ops never imposes a protective restriction: the kinds it may impose are only interim and final', () => {
    expect([...RESTRICTION_KINDS_OPS_MAY_IMPOSE]).toEqual(['interim', 'final']);
    expect((RESTRICTION_KINDS_OPS_MAY_IMPOSE as readonly string[]).includes('protective')).toBe(false);
  });
});
