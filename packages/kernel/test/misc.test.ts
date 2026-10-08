import { describe, expect, test } from 'vitest';
import {
  KERNEL_COMMAND_NAMES,
  defineFlags,
  isCommitmentParameterKey,
  isKernelCommand,
  isOperationalParameterKey,
  reasonFamilyOf,
  recordDecisionInputSchema,
} from '../src/index';

describe('flags (ADR-0029, 33 §12)', () => {
  test('keys, owners and kind rules are enforced at declaration', () => {
    expect(defineFlags({ 'labs.workflow_designer': { kind: 'release', owner: 'labs', default: false, removeBy: '2027-03-31', description: 'x' } })).toBeTruthy();
    expect(() => defineFlags({ 'labs.workflow_designer': { kind: 'release', owner: 'labs', default: false, description: 'x' } })).toThrow(/removeBy/);
    expect(() => defineFlags({ 'pay.payouts_enabled': { kind: 'kill_switch', owner: 'pay', default: true, description: 'x' } })).toThrow(/safeState/);
    expect(() => defineFlags({ 'pay.new_rates': { kind: 'experiment', owner: 'pay', default: false, description: 'x' } })).toThrow(/experiments/);
    expect(() => defineFlags({ 'labs.x': { kind: 'ops', owner: 'pay', default: false, description: 'x' } })).toThrow(/owned/);
  });
});

describe('parameters (00 §12.3)', () => {
  test('commitment keys are C1–C22; operational keys are <schema>.<name>', () => {
    expect(isCommitmentParameterKey('C4.appeal_sla_business_days')).toBe(true);
    expect(isCommitmentParameterKey('C23.x')).toBe(false);
    expect(isOperationalParameterKey('work.idle_hold_minutes')).toBe(true);
    expect(isOperationalParameterKey('C4.appeal_sla_business_days')).toBe(false);
    expect(isOperationalParameterKey('billing.x')).toBe(false);
  });
});

describe('Decision Records (00 §12.1, 18 §5.1)', () => {
  test('actions are <REASON-FAMILY>/<action>', () => {
    expect(reasonFamilyOf('ENG-END/notice')).toBe('ENG-END');
    expect(reasonFamilyOf('RESTRICT/impose')).toBe('RESTRICT');
    expect(() => reasonFamilyOf('restrict')).toThrow();
  });

  test('the RecordDecision input needs commitments and a subject', () => {
    const base = { action: 'RESTRICT/impose', reasonCode: 'RESTRICT/undisclosed_ai_use', reasoning: 'Two cited submissions.', subject: { type: 'practitioner', id: 'p' }, commitments: ['C4'] };
    expect(recordDecisionInputSchema.safeParse(base).success).toBe(true);
    expect(recordDecisionInputSchema.safeParse({ ...base, commitments: ['C99'] }).success).toBe(false);
  });
});

describe('kernel commands (03 §2.6 rule 3)', () => {
  test('exactly the documented list', () => {
    expect(KERNEL_COMMAND_NAMES.size).toBe(24);
    expect(isKernelCommand('standing.RecordDecision')).toBe(true);
    expect(isKernelCommand('platform.StartClock')).toBe(true);
    expect(isKernelCommand('pay.ApprovePayRun')).toBe(false);
  });
});
