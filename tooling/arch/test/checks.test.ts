import type { ModuleManifest } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import { runChecks } from '../src/checks';

function manifest(schema: string, moduleNumber: number, partial: Partial<ModuleManifest> = {}): ModuleManifest {
  return {
    schema: schema as ModuleManifest['schema'],
    moduleNumber,
    status: 'skeleton',
    document: `docs/architecture/${moduleNumber}.md`,
    commands: [],
    queries: [],
    publishes: [],
    consumes: [],
    jobs: [],
    flags: [],
    parameters: { owns: [], reads: [] },
    permissions: [],
    pages: { primary: [], contributes: [] },
    ...partial,
  };
}

const ctx = {
  kernelCommands: new Set(['standing.RecordDecision', 'platform.StartClock']),
  reasonFamilies: new Set(['PAY-RUN', 'ACCESS']),
  pageIds: new Set(['E-29', 'A-16']),
  permissionPattern: /^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$/,
};

const checks = (ms: ModuleManifest[]): string[] => runChecks(ms, ctx).filter((f) => f.severity === 'error').map((f) => `${f.check}|${f.module}|${f.message}`);
const cmd = (name: string, extra: Partial<ModuleManifest['commands'][number]> = {}) => ({ name, consequential: false, reasonFamily: null, calls: [], pages: [], ...extra });

describe('module manifest checks (33 §2.5)', () => {
  test('a consistent pair of manifests passes', () => {
    const pay = manifest('pay', 17, { publishes: [{ type: 'pay.statement.published', version: 1, auditOnly: false }], commands: [cmd('pay.ApprovePayRun', { consequential: true, reasonFamily: 'PAY-RUN', calls: ['standing.RecordDecision'], pages: ['A-16'] })] });
    const comms = manifest('comms', 22, { consumes: [{ type: 'pay.statement.published', version: 1, handler: null }] });
    expect(checks([pay, comms])).toEqual([]);
  });

  test('1: consumed events need exactly one producer at that version', () => {
    const iam = manifest('iam', 10, { consumes: [{ type: 'pay.balance.settled', version: 1, handler: null }, { type: 'pay.statement.published', version: 2, handler: null }] });
    const pay = manifest('pay', 17, { publishes: [{ type: 'pay.statement.published', version: 1, auditOnly: true }] });
    const out = checks([iam, pay]);
    expect(out.filter((x) => x.startsWith('1 '))).toHaveLength(2);
  });

  test('2: published events need a consumer or auditOnly', () => {
    const pay = manifest('pay', 17, { publishes: [{ type: 'pay.a.b', version: 1, auditOnly: false }, { type: 'pay.c.d', version: 1, auditOnly: true }] });
    expect(checks([pay])).toEqual(['2 published-event-has-consumer|pay|pay.a.b has no subscriber in any manifest and is not marked audit-only']);
  });

  test('3: only kernel commands cross modules, and the graph is acyclic', () => {
    const pay = manifest('pay', 17, { commands: [cmd('pay.X', { calls: ['labs.CreateInvoice'] })] });
    const labs = manifest('labs', 13, { commands: [cmd('labs.CreateInvoice', { calls: ['pay.X'] })] });
    const out = checks([pay, labs]);
    expect(out.some((x) => x.startsWith('3 only-kernel') && x.includes('labs.CreateInvoice'))).toBe(true);
    expect(out.some((x) => x.startsWith('3 command-graph-acyclic'))).toBe(true);
  });

  test('4: names follow 00 §6; C-prefixed parameters only in ops', () => {
    const pay = manifest('pay', 17, {
      jobs: [{ name: 'pay.open_cycles', trigger: '', critical: false }, { name: 'PayRunWorkflow', trigger: '', critical: true }, { name: 'labs.x', trigger: '', critical: false }],
      flags: [{ key: 'pay.payouts_enabled', kind: 'kill_switch' }],
      permissions: ['pay_runs:approve', 'Bad'],
      parameters: { owns: ['pay.cycle_cadence', 'C5.late_credit_cap_bps'], reads: [] },
    });
    const ops = manifest('ops', 25, { parameters: { owns: ['C4.appeal_sla_business_days'], reads: [] } });
    const out = checks([pay, ops]).filter((x) => x.startsWith('4 '));
    expect(out).toHaveLength(3);
  });

  test('5: consequential commands declare a seeded reason-code family', () => {
    const pay = manifest('pay', 17, { commands: [cmd('pay.A', { consequential: true, reasonFamily: null }), cmd('pay.B', { consequential: true, reasonFamily: 'PAY-LATE' })] });
    expect(checks([pay]).filter((x) => x.startsWith('5 '))).toHaveLength(2);
  });

  test('6 and 7: unknown page IDs; pay must not hear invoices, record must not hear pay', () => {
    const labs = manifest('labs', 13, { publishes: [{ type: 'labs.invoice.issued', version: 1, auditOnly: false }] });
    const pay = manifest('pay', 17, { pages: { primary: ['E-99'], contributes: [] }, consumes: [{ type: 'labs.invoice.issued', version: 1, handler: null }], publishes: [{ type: 'pay.x.y', version: 1, auditOnly: false }] });
    const record = manifest('record', 19, { consumes: [{ type: 'pay.x.y', version: 1, handler: null }] });
    const out = checks([labs, pay, record]);
    expect(out.filter((x) => x.startsWith('6 '))).toEqual(['6 page-ids-exist|pay|page E-99 is not in design_research/blueprint/00_README.md']);
    expect(out.filter((x) => x.startsWith('7 '))).toHaveLength(2);
  });

  test('7: REC-3 allows only the level-ladder exception', () => {
    const pay = manifest('pay', 17, { publishes: [{ type: 'pay.rate_method.published', version: 1, auditOnly: false }] });
    const record = manifest('record', 19, { consumes: [{ type: 'pay.rate_method.published', version: 1, handler: 'onRateMethodPublished' }] });
    expect(checks([pay, record]).filter((x) => x.startsWith('7 '))).toEqual([]);
  });
});
