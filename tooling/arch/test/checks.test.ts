import type { ModuleManifest } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import { runChecks } from '../src/checks';
import { topLevelKeys } from '../src/generate/emitted-keys';
import type { DeclaredEvent, EmitSite, UnreadableEmit } from '../src/generate/emitted-keys';
import type { OpaquePayloadRead, PayloadRead, PayloadShape, ReadGuard } from '../src/generate/payload-reads';
import type { RecordedReasonCode } from '../src/generate/reason-codes';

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

  describe('11: a subscriber only reads payload keys the owner declares', () => {
    // `.passthrough()` on event payloads means a key the owner never declared is `undefined`, not a validation
    // error, and the subscribers widen the envelope to `Record<string, unknown>` before indexing it, so `tsc` is
    // silent too. These are the two halves of the class, on a hand-built scan rather than the repository.
    const shape = (fields: Record<string, { nullable?: boolean; optional?: boolean; nested?: PayloadShape; isArray?: boolean; unknownShape?: boolean }>): PayloadShape =>
      new Map(Object.entries(fields).map(([k, v]) => [k, { nullable: v.nullable ?? false, optional: v.optional ?? false, nested: v.nested ?? null, isArray: v.isArray ?? false, unknownShape: v.unknownShape ?? false }]));

    const appealDecided = shape({ appeal_id: {}, outcome: {}, fraud_finding_dr_id: { nullable: true }, subject: { unknownShape: true } });
    const declared = new Map<string, PayloadShape>([
      ['standing.appeal.decided', appealDecided],
      ['standing.account_review.decided', shape({ account_review_id: {}, outcome: {} })],
    ]);
    const read = (path: string[], eventType = 'standing.appeal.decided', guard: ReadGuard = 'narrowed', line = 190) =>
      ({ module: 'pay', file: 'modules/pay/src/subscribers.ts', line, eventType, path, guard });
    const withReads = (reads: PayloadRead[], known: string[] = [], opaque: OpaquePayloadRead[] = []): string[] =>
      runChecks([manifest('pay', 17)], { ...ctx, payloadReads: { scan: { reads, opaque, declared }, known } })
        .filter((f) => f.check.startsWith('11 '))
        .map((f) => `${f.severity}|${f.check}|${f.module}|${f.message}`);

    test('a declared key, read through a narrowing helper, says nothing', () => {
      expect(withReads([read(['appeal_id']), read(['outcome'])])).toEqual([]);
    });

    test('the key that shipped: `fraud_finding_id` on standing.appeal.decided is an error naming the real fields', () => {
      const out = withReads([read(['fraud_finding_id'])]);
      expect(out).toHaveLength(1);
      expect(out[0]).toContain('error|11 payload-key-is-declared-by-the-owner|pay|');
      expect(out[0]).toContain('reads `fraud_finding_id` from standing.appeal.decided');
      expect(out[0]).toContain('fraud_finding_dr_id');
    });

    test('and `finding` on standing.account_review.decided', () => {
      const out = withReads([read(['finding'], 'standing.account_review.decided', 'narrowed', 174)]);
      expect(out).toHaveLength(1);
      expect(out[0]).toContain('error|11 payload-key-is-declared-by-the-owner|pay|');
      expect(out[0]).toContain('reads `finding` from standing.account_review.decided');
    });

    test('a path is reported truncated at the first key the owner does not declare', () => {
      const out = withReads([read(['amount', 'amount_minor'])]);
      expect(out[0]).toContain('reads `amount` from');
      expect(out[0]).not.toContain('amount.amount_minor');
    });

    test('nothing below a `z.unknown()` field is claimed to be checked', () => {
      expect(withReads([read(['subject', 'id']), read(['subject', 'type'])])).toEqual([]);
    });

    test('a key only some of a shared handler\'s events carry is a warning, not an error', () => {
      const out = withReads([read(['outcome']), read(['outcome'], 'standing.account_review.decided'), read(['appeal_id']), read(['appeal_id'], 'standing.account_review.decided')]);
      expect(out.filter((x) => x.startsWith('error|'))).toEqual([]);
      expect(out).toHaveLength(1);
      expect(out[0]).toContain('warning|11 payload-key-not-on-every-event|pay|');
      expect(out[0]).toContain('reads `appeal_id`');
    });

    test('an entry on the known backlog warns instead of failing, and says where the entry lives', () => {
      const out = withReads([read(['fraud_finding_id'])], ['pay|standing.appeal.decided|fraud_finding_id']);
      expect(out).toHaveLength(1);
      expect(out[0]).toContain('warning|11 payload-key-is-declared-by-the-owner|pay|');
      expect(out[0]).toContain('tooling/arch/src/generate/payload-reads.ts');
    });

    test('the backlog never excuses a key it does not name', () => {
      const out = withReads([read(['fraud_finding_id']), read(['finding'])], ['pay|standing.appeal.decided|finding']);
      const errors = out.filter((x) => x.startsWith('error|'));
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain('fraud_finding_id');
    });

    test('a backlog entry nobody reads any more warns that it is stale', () => {
      const out = withReads([read(['appeal_id'])], ['pay|standing.appeal.decided|fraud_finding_id']);
      expect(out).toEqual(['warning|11 payload-read-backlog-stale|pay|pay|standing.appeal.decided|fraud_finding_id is on the known backlog in tooling/arch/src/generate/payload-reads.ts but no subscriber reads it any more: delete the entry']);
    });

    test('a nullable field read with nothing testing it warns; a guard anywhere on that read silences it', () => {
      const raw = withReads([read(['fraud_finding_dr_id'], 'standing.appeal.decided', 'raw')]);
      expect(raw).toHaveLength(1);
      expect(raw[0]).toContain('warning|11 nullable-payload-read-unguarded|pay|');
      expect(withReads([read(['fraud_finding_dr_id'], 'standing.appeal.decided', 'raw'), read(['fraud_finding_dr_id'], 'standing.appeal.decided', 'tested')])).toEqual([]);
      expect(withReads([read(['appeal_id'], 'standing.appeal.decided', 'raw')])).toEqual([]);
    });

    test('a read the scanner cannot name is reported, not passed over as checked', () => {
      const out = withReads([], [], [{ module: 'pay', file: 'modules/pay/src/subscribers.ts', line: 188, eventType: 'record.letter.signed', reason: 'computed key on payload: no literal' }]);
      expect(out).toHaveLength(1);
      expect(out[0]).toContain('warning|11 payload-read-unreadable|pay|');
      expect(out[0]).toContain('is NOT checked against the owner');
    });
  });

  // 12 guards the sibling defect of 9, and a harder one: an unregistered ACTION is not a constraint failure at
  // insert but `STANDING.UNKNOWN_ACTION` from the recorder, so the consequential command can never write at all.
  // 22 were in use when the check landed, among them the whole identity-verification decision path.
  describe('12: Decision Record actions are in the catalogue', () => {
    const withActions = (registered: string[], used: Record<string, string[]>, known?: string[]): string[] =>
      runChecks([manifest('profile', 11), manifest('work', 15)], {
        ...ctx,
        decisionActions: {
          registered: new Set(registered),
          used: new Map(Object.entries(used).map(([k, v]) => [k, new Set(v)])),
          ...(known ? { known } : {}),
        },
      }).map((f) => `${f.severity}|${f.check}|${f.module}|${f.message}`);

    test('passes when every action a module records is in the catalogue', () => {
      expect(withActions(['IDV/pass', 'TIME-CREDIT/outage'], { profile: ['IDV/pass'], work: ['TIME-CREDIT/outage'] })).toEqual([]);
    });

    test('errors, naming the module and the action, on one the catalogue does not hold', () => {
      const out = withActions(['IDV/pass'], { profile: ['IDV/pass', 'IDV/refer_ts'], work: ['TIME-CREDIT/outage'] });
      expect(out.filter((x) => x.startsWith('error|'))).toHaveLength(2);
      expect(out[0]).toContain("error|12 dr-action-catalogued|profile|records the Decision Record action 'IDV/refer_ts'");
      expect(out[0]).toContain('STANDING.UNKNOWN_ACTION');
      expect(out[1]).toContain("error|12 dr-action-catalogued|work|records the Decision Record action 'TIME-CREDIT/outage'");
    });

    test('the backlog downgrades the entries it names and nothing else', () => {
      const out = withActions(['IDV/pass'], { profile: ['IDV/refer_ts'], work: ['TIME-CREDIT/outage'] }, ['work|TIME-CREDIT/outage']);
      expect(out.filter((x) => x.startsWith('error|'))).toHaveLength(1);
      expect(out.filter((x) => x.startsWith('error|'))[0]).toContain("'IDV/refer_ts'");
      const warnings = out.filter((x) => x.startsWith('warning|'));
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("'TIME-CREDIT/outage'");
      expect(warnings[0]).toContain('known backlog');
    });

    test('a backlog entry whose migration has landed warns that it is stale', () => {
      expect(withActions(['TIME-CREDIT/outage'], { work: ['TIME-CREDIT/outage'] }, ['work|TIME-CREDIT/outage'])).toEqual([
        'warning|12 dr-action-backlog-stale|work|work|TIME-CREDIT/outage is on the known backlog in tooling/arch/src/generate/decision-actions.ts but is no longer an uncatalogued action: delete the entry',
      ]);
    });

    test('fails when no migration seeds the catalogue at all', () => {
      expect(withActions([], { work: ['TIME-CREDIT/outage'] })).toEqual([
        'error|12 dr-action-catalogued|standing|no migration seeds standing.decision_action_types; the action catalogue is missing',
      ]);
    });

    test('an action built at run time is reported as unchecked, naming the family the template fixes', () => {
      const out = runChecks([manifest('staffing', 14)], {
        ...ctx,
        decisionActions: {
          registered: new Set(['ENG-END/withdraw']),
          used: new Map(),
          templated: [{ module: 'staffing', file: 'modules/staffing/src/commands/_endings.ts', line: 56, family: 'ENG-END', expression: '`ENG-END/${notice.reasonCode}`' }],
        },
      }).map((f) => `${f.severity}|${f.check}|${f.module}|${f.message}`);
      expect(out).toHaveLength(1);
      expect(out[0]).toContain('warning|12 dr-action-unreadable|staffing|modules/staffing/src/commands/_endings.ts:56');
      expect(out[0]).toContain('Only the family `ENG-END` is fixed');
      expect(out[0]).toContain('is NOT checked against standing.decision_action_types');
    });
  });

  // 13 guards the other half of a Decision Record. `record_decision` splits `reasonCode` on '/', so a bare code
  // resolves to the family `<code>` and the empty code, matches nothing, and the command can never write — the
  // same consequence as check 12's uncatalogued action, from a missing five-character prefix.
  describe('13: Decision Record reason codes are FAMILY/code in an allowed family', () => {
    const rc = (code: string | null, action: string | null = 'GOLD/publish', module = 'quality'): RecordedReasonCode => ({
      module,
      file: `modules/${module}/src/commands/x.ts`,
      line: 7,
      action,
      code,
      expression: code === null ? 'input.reasonCode' : null,
      kind: 'call',
    });
    const withCodes = (recorded: RecordedReasonCode[], families: Record<string, string[]> = { 'GOLD/publish': ['GOLD'] }, known?: string[]): string[] =>
      runChecks([manifest('quality', 16), manifest('work', 15)], {
        ...ctx,
        reasonCodes: {
          recorded,
          families: new Map(Object.entries(families).map(([k, v]) => [k, new Set(v)])),
          ...(known ? { known } : {}),
        },
      }).map((f) => `${f.severity}|${f.check}|${f.module}|${f.message}`);

    test('passes a well-formed code whose family the action admits', () => {
      expect(withCodes([rc('GOLD/publish')])).toEqual([]);
    });

    test('errors on a bare code, naming the family and code the split would produce', () => {
      const out = withCodes([rc('publish')]);
      expect(out).toHaveLength(1);
      expect(out[0]).toContain("error|13 dr-reason-code-shape|quality|modules/quality/src/commands/x.ts:7 records `reasonCode: 'publish'`");
      expect(out[0]).toContain("the family 'publish' and the code ''");
      expect(out[0]).toContain('STANDING.REASON_CODE_NOT_CURRENT');
    });

    test('errors when the family is well-formed but the action does not admit it', () => {
      const out = withCodes([rc('REVIEW/upheld')]);
      expect(out).toHaveLength(1);
      expect(out[0]).toContain('error|13 dr-reason-code-family|quality|');
      expect(out[0]).toContain("whose family 'REVIEW' is not in that action's allowed_families [GOLD]");
    });

    test('leaves an uncatalogued action to check 12 rather than reporting it twice', () => {
      expect(withCodes([rc('TIME-CREDIT/outage', 'TIME-CREDIT/outage', 'work')])).toEqual([]);
    });

    test('a non-literal reason code is reported as unchecked, never passed over', () => {
      const out = withCodes([rc(null)]);
      expect(out).toHaveLength(1);
      expect(out[0]).toContain('warning|13 dr-reason-code-unreadable|quality|');
      expect(out[0]).toContain('is NOT checked');
    });

    test('the backlog downgrades the entry it names and nothing else', () => {
      const out = withCodes([rc('publish'), rc('TIME-CREDIT-OUTAGE', 'TIME-CREDIT/outage', 'work')], { 'GOLD/publish': ['GOLD'], 'TIME-CREDIT/outage': ['TIME-CREDIT'] }, ['work|TIME-CREDIT-OUTAGE']);
      expect(out.filter((x) => x.startsWith('error|'))).toHaveLength(1);
      expect(out.filter((x) => x.startsWith('error|'))[0]).toContain("'publish'");
      const warnings = out.filter((x) => x.startsWith('warning|'));
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain('TIME-CREDIT-OUTAGE');
      expect(warnings[0]).toContain('known backlog');
    });

    test('a zod `.default()` reason code is checked too, not only the one at the call', () => {
      const out = withCodes([{ module: 'work', file: 'modules/work/src/commands/catalogue.ts', line: 229, action: null, code: 'CONFIG-PUBLISH', expression: null, kind: 'default' }]);
      expect(out).toHaveLength(1);
      expect(out[0]).toContain('error|13 dr-reason-code-shape|work|');
      expect(out[0]).toContain("defaults a Decision Record `reasonCode` to 'CONFIG-PUBLISH'");
    });

    test('an UPPERCASE code is malformed even with a slash, because ck_reason_codes__code is lowercase', () => {
      const out = withCodes([rc('TIME-CREDIT/OUTAGE')]);
      expect(out).toHaveLength(1);
      expect(out[0]).toContain('error|13 dr-reason-code-shape|quality|');
      expect(out[0]).toContain('ck_reason_codes__code');
    });

    test('a backlog entry nobody records any more warns that it is stale', () => {
      expect(withCodes([rc('GOLD/publish')], { 'GOLD/publish': ['GOLD'] }, ['work|TIME-CREDIT-OUTAGE'])).toEqual([
        'warning|13 dr-reason-code-backlog-stale|work|work|TIME-CREDIT-OUTAGE is on the known backlog in tooling/arch/src/generate/reason-codes.ts but no recorded reason code matches it any more: delete the entry',
      ]);
    });
  });

  // 14 is check 11 read from the other end. 11 reports a SUBSCRIBER reading a key the producer does not declare;
  // 14 reports the EMITTER sending one, which is the authoritative side, because the emit site is the truth and the
  // descriptor is generated from a §5.3 cell that can be wrong about it. `payload` is `.passthrough()`, so the key
  // travels, nothing fails, and every consumer is told it is not there — the defect is silent by construction,
  // which is the whole reason it needs a gate.
  describe('14: a command emits a payload key its own descriptor does not declare', () => {
    const declared = (exportName: string, type: string, keys: string[]): [string, DeclaredEvent] => [exportName, { exportName, type, keys: new Set(keys) }];
    const site = (exportName: string, keys: string[], module = 'staffing', line = 41): EmitSite => ({ module, file: `modules/${module}/src/commands/x.ts`, line, exportName, keys: new Set(keys) });
    const withEmits = (
      sites: EmitSite[],
      declaredEvents: [string, DeclaredEvent][] = [declared('StaffingPlacementRateRaised', 'staffing.placement.rate_raised', ['placement_id'])],
      known?: string[],
      unreadable?: UnreadableEmit[],
    ): string[] =>
      runChecks([manifest('staffing', 14), manifest('work', 15)], {
        ...ctx,
        emittedKeys: {
          declared: new Map(declaredEvents),
          sites,
          ...(known ? { known } : {}),
          ...(unreadable ? { unreadable } : {}),
        },
      }).map((f) => `${f.severity}|${f.check}|${f.module}|${f.message}`);

    test('passes when every emitted key is declared', () => {
      expect(withEmits([site('StaffingPlacementRateRaised', ['placement_id'])])).toEqual([]);
    });

    test('errors on an emitted key the descriptor does not declare, naming what it does declare and the fix', () => {
      const out = withEmits([site('StaffingPlacementRateRaised', ['placement_id', 'old_rate', 'new_rate'])]);
      expect(out).toHaveLength(2);
      expect(out[0]).toContain('error|14 emitted-key-not-declared|staffing|modules/staffing/src/commands/x.ts:41 emits `new_rate` on staffing.placement.rate_raised');
      expect(out[0]).toContain('it declares [placement_id]');
      expect(out[0]).toContain('`.passthrough()`');
      expect(out[0]).toContain('§5.3 payload cell');
      expect(out[1]).toContain('emits `old_rate`');
    });

    test('an emit of a descriptor this run did not read is left alone rather than guessed at', () => {
      // A descriptor the generator does not own (hand-written, or in a schema whose events.ts failed to read) has
      // no declared key set, and a check that treated "unknown" as "undeclared" would report every key it sends.
      expect(withEmits([site('SomeHandWrittenEvent', ['anything', 'at', 'all'])])).toEqual([]);
    });

    test('the backlog downgrades the entry it names to a warning and nothing else', () => {
      const out = withEmits(
        [site('StaffingPlacementRateRaised', ['old_rate', 'new_rate'])],
        [declared('StaffingPlacementRateRaised', 'staffing.placement.rate_raised', ['placement_id'])],
        ['staffing|staffing.placement.rate_raised|old_rate'],
      );
      const errors = out.filter((x) => x.startsWith('error|'));
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain('emits `new_rate`');
      const warnings = out.filter((x) => x.startsWith('warning|'));
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain('emits `old_rate`');
      expect(warnings[0]).toContain('known backlog');
    });

    test('the backlog is keyed by module AND event, so it never silences the same key elsewhere', () => {
      const out = withEmits(
        [site('StaffingPlacementRateRaised', ['old_rate']), site('WorkSessionClosed', ['old_rate'], 'work', 88)],
        [declared('StaffingPlacementRateRaised', 'staffing.placement.rate_raised', ['placement_id']), declared('WorkSessionClosed', 'work.work_session.closed', ['session_id'])],
        ['staffing|staffing.placement.rate_raised|old_rate'],
      );
      expect(out.filter((x) => x.startsWith('error|'))).toHaveLength(1);
      expect(out.filter((x) => x.startsWith('error|'))[0]).toContain('|work|modules/work/src/commands/x.ts:88');
    });

    test('a backlog entry no emitter sends undeclared any more warns that it is stale', () => {
      expect(withEmits([site('StaffingPlacementRateRaised', ['placement_id'])], undefined, ['work|work.work_session.closed|rate'])).toEqual([
        'warning|14 emitted-key-backlog-stale|work|work|work.work_session.closed|rate is on the known backlog in tooling/arch/src/generate/emitted-keys.ts but is no longer emitted undeclared: delete the entry',
      ]);
    });

    test('an emit whose payload is not an object literal is reported as unchecked, never passed over', () => {
      const out = withEmits([], undefined, undefined, [
        { module: 'comms', file: 'modules/comms/src/jobs/dispatch.ts', line: 132, exportName: 'CommsMessageFailed', expression: 'payloadFor(message, failure)' },
      ]);
      expect(out).toHaveLength(1);
      expect(out[0]).toContain('warning|14 emitted-payload-unreadable|comms|modules/comms/src/jobs/dispatch.ts:132 emits CommsMessageFailed');
      expect(out[0]).toContain('payloadFor(message, failure)');
      expect(out[0]).toContain('no static check can say which keys it sends');
    });
  });
});

// The scanner behind check 14. Its job is to answer one question about a `ctx.emit(D, { … })` call — which keys does
// this payload SEND — and the two ways to get that wrong are opposite: miss a key spread in conditionally
// (`...(x ? { k } : {})`), and so leave a real undeclared field invisible; or collect a key out of a NESTED object
// (`rate: { amount_minor, currency }`) and report a field no event has. Both happened while this was being written.
describe('emitted payload keys are read from the object literal (check 14 scanner)', () => {
  test('plain keys at the top level, quoted or not', () => {
    expect(topLevelKeys(`\n  placement_id: input.placementId,\n  'old-rate': old,\n`)).toEqual(['placement_id', 'old-rate']);
  });

  test('a nested object contributes its OWN key and none of its members', () => {
    expect(topLevelKeys('session_id: id, rate: { amount_minor: 1200, currency: \'USD\' }')).toEqual(['session_id', 'rate']);
  });

  test('a conditional spread contributes its keys, because they ARE emitted', () => {
    expect(topLevelKeys('run_id: r, ...(batchId ? { delivery_batch_id: batchId } : {})')).toEqual(['run_id', 'delivery_batch_id']);
  });

  test('a nested object INSIDE a conditional spread still contributes only the spread key', () => {
    expect(topLevelKeys('id: a, ...(x ? { new_rate: { amount_minor: 1, currency: \'USD\' } } : {})')).toEqual(['id', 'new_rate']);
  });

  test('a shorthand property is a key, even with no colon to find it by', () => {
    expect(topLevelKeys('pay_run_id: id, totals')).toEqual(['pay_run_id', 'totals']);
  });

  test('a spread of a variable adds nothing without a resolver, and does not swallow what follows', () => {
    expect(topLevelKeys('...base, due_at: at')).toEqual(['due_at']);
  });

  test('a spread of a variable the resolver CAN see contributes that object’s keys', () => {
    // `work.brief.resubmitted` is emitted as `{ ...base, rework_round, … }`, so without this every key of the
    // shared submission payload was invisible to the check — which is how `pay_subject` sat undeclared.
    const resolve = (name: string) => (name === 'base' ? ['brief_id', 'pay_subject'] : null);
    expect(topLevelKeys('...base, rework_round: n', resolve)).toEqual(['brief_id', 'pay_subject', 'rework_round']);
  });

  test('a spread the resolver cannot resolve is not guessed at', () => {
    expect(topLevelKeys('...fromAnotherFile, id: x', () => null)).toEqual(['id']);
  });

  test('a nested spread is resolved only where its keys would count', () => {
    const resolve = () => ['amount_minor'];
    expect(topLevelKeys('rate: { ...money }, id: x', resolve)).toEqual(['rate', 'id']);
  });

  test("a ternary's alternative is not a key", () => {
    expect(topLevelKeys('outcome: met ? ok : no, stop_reason: r')).toEqual(['outcome', 'stop_reason']);
  });

  test('a colon inside a string or a comment is never read as a key', () => {
    expect(topLevelKeys("clock_code: 'SLA:APPEAL', // note: not a key\n  subject_id: s, /* nor: this */")).toEqual(['clock_code', 'subject_id']);
  });

  test('a template literal is skipped whole', () => {
    expect(topLevelKeys('action: `ENG-END/${reason}`, subject_type: t')).toEqual(['action', 'subject_type']);
  });
});
