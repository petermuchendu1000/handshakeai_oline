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

  // 9 guards the defect that had 68 of the 97 subject types in use rejected by the ledger: a DR recorded against an
  // unregistered subject fails at insert with a constraint name and no cause.
  describe('9: Decision Record subject types are registered', () => {
    const withSubjects = (registered: string[], used: Record<string, string[]>): string[] =>
      runChecks([manifest('vetting', 12), manifest('labs', 13)], {
        ...ctx,
        subjectTypes: { registered: new Set(registered), used: new Map(Object.entries(used).map(([k, v]) => [k, new Set(v)])) },
      })
        .filter((f) => f.severity === 'error')
        .map((f) => `${f.check}|${f.module}|${f.message}`);

    test('passes when every subject type a module passes is in the registry', () => {
      expect(withSubjects(['application', 'score_band_scheme', 'standard_version'], { vetting: ['application', 'score_band_scheme'], labs: ['standard_version'] })).toEqual([]);
    });

    test('fails, naming the module and the subject type, when one is not registered', () => {
      const out = withSubjects(['application'], { vetting: ['application', 'score_band_scheme'], labs: ['standard_version'] });
      expect(out).toHaveLength(2);
      expect(out[0]).toContain("9 dr-subject-type-registered|vetting|records a Decision Record against subject type 'score_band_scheme'");
      expect(out[1]).toContain("9 dr-subject-type-registered|labs|records a Decision Record against subject type 'standard_version'");
    });

    test('fails when no migration seeds the registry at all', () => {
      expect(withSubjects([], { vetting: ['application'] })).toEqual([
        '9 dr-subject-type-registered|standing|no migration seeds standing.decision_subject_types; the subject-type registry is missing',
      ]);
    });
  });

  describe('10: an upstream query descriptor is the owner\'s, never a local copy', () => {
    const withDescriptors = (published: string[], local: { module: string; name: string; owner: string; file: string }[], known: string[] = []) =>
      runChecks([manifest('vetting', 12), manifest('ops', 25)], { ...ctx, upstreamDescriptors: { published: new Set(published), local, known } }).map((f) => `${f.severity}|${f.check}|${f.module}|${f.message}`);

    const vettingLocal = { module: 'vetting', name: 'profile.GetReusableSteps', owner: 'profile', file: 'modules/vetting/src/infra/upstream.ts' };

    test('passes when a module declares no descriptor for another module\'s query', () => {
      expect(withDescriptors(['profile.GetReusableSteps'], [])).toEqual([]);
    });

    test('fails when the owner publishes the descriptor and the caller declares its own anyway', () => {
      const out = withDescriptors(['profile.GetReusableSteps'], [vettingLocal]);
      expect(out).toHaveLength(1);
      expect(out[0]).toContain('error|10 upstream-descriptor-is-the-owners|vetting|');
      expect(out[0]).toContain('import it from @pantheons/contracts/profile');
    });

    test('warns, rather than fails, when the owner publishes nothing to import', () => {
      const out = withDescriptors([], [{ module: 'ops', name: 'ledger.GetMetricStatus', owner: 'ledger', file: 'modules/ops/src/infra/upstream.ts' }]);
      expect(out).toHaveLength(1);
      expect(out[0]).toContain('warning|10 upstream-descriptor-has-no-contract|ops|');
      expect(out[0]).toContain('packages/contracts/src/ledger/descriptors.ts');
    });

    test('a module\'s own queries are not upstream descriptors', () => {
      expect(withDescriptors(['ops.GetCase'], [])).toEqual([]);
    });

    test('one on the known backlog warns instead of failing, and says where the entry lives', () => {
      const out = withDescriptors(['profile.GetReusableSteps'], [vettingLocal], ['vetting|profile.GetReusableSteps']);
      expect(out).toHaveLength(1);
      expect(out[0]).toContain('warning|10 upstream-descriptor-is-the-owners|vetting|');
      expect(out[0]).toContain('tooling/arch/src/generate/local-descriptors.ts');
    });

    test('a backlog entry that is no longer declared warns that it is stale', () => {
      const out = withDescriptors(['profile.GetReusableSteps'], [], ['vetting|profile.GetReusableSteps']);
      expect(out).toEqual(['warning|10 upstream-descriptor-backlog-stale|vetting|vetting|profile.GetReusableSteps is on the known backlog in tooling/arch/src/generate/local-descriptors.ts but no longer declared: delete the entry']);
    });

    test('the backlog never excuses a descriptor it does not name', () => {
      const out = withDescriptors(['profile.GetReusableSteps', 'profile.GetTaxonomy'], [vettingLocal, { ...vettingLocal, name: 'profile.GetTaxonomy' }], ['vetting|profile.GetTaxonomy']);
      expect(out.filter((x) => x.startsWith('error|'))).toHaveLength(1);
      expect(out.filter((x) => x.startsWith('error|'))[0]).toContain('profile.GetReusableSteps');
    });
  });
});
