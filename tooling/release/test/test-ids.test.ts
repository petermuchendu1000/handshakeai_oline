/**
 * `src/test-ids.ts`: the test-ID registry of 33 §7.2. Pure functions only; `cli-test-ids.ts` is exercised by
 * running `pnpm test:ids` itself, because what it does at its edges is spawn `vitest list` and `playwright
 * test --list` over the real repository.
 *
 * No title in this file starts with a canonical test ID, on purpose: these titles are read by the very tool they
 * test (`vitest list --json` covers `tooling/release`), and a title starting with an ID would put a test ID into
 * the registry that no document names. For the same reason the fixture helper is `carriedBy` and not `codeTest`:
 * `vitest list` collects any call whose name merely STARTS with `test`, `it` or `describe`, which is the quirk
 * `scanVitestList` has to defend against and which a helper named `codeTest` walks straight into.
 */
import { describe, expect, it } from 'vitest';
import {
  OWNERS,
  assertOwnersMatchRegex,
  buildRegistry,
  codeTokens,
  layerOfPath,
  markdownTables,
  moduleOfPath,
  calleeAt,
  scanDocument,
  scanPgTapTap,
  scanPlaywrightList,
  scanVitestList,
  splitRow,
  type CodeTest,
  type DocumentedId,
  type SourceState,
} from '../src/test-ids.ts';

const COLLECTED: SourceState = { name: 'documents', collected: true, detail: 'x', idCount: 1, titleCount: 1 };

function sources(...extra: readonly SourceState[]): SourceState[] {
  return [COLLECTED, ...extra];
}

function carriedBy(partial: Partial<CodeTest> & { id: string }): CodeTest {
  return {
    written: partial.id,
    kind: 'vitest',
    layer: 'L1 unit',
    file: 'modules/pay/test/unit/x.test.ts',
    module: 'pay',
    title: partial.id,
    tags: [],
    ...partial,
  };
}

describe('the canonical form and the owner list', () => {
  it('keeps OWNERS and the regex in enforcement.ts in step', () => {
    expect(() => {
      assertOwnersMatchRegex();
    }).not.toThrow();
    expect(OWNERS).toContain('sec');
    expect(OWNERS).toContain('e2e');
    expect(OWNERS).toHaveLength(19);
  });
});

describe('markdown table reading', () => {
  it('does not split a pipe inside backticks or an escaped pipe', () => {
    expect(splitRow('| a | `x | y` | b \\| c |')).toEqual(['a', '`x | y`', 'b | c']);
  });

  it('reads the header, the rows and the nearest heading, and skips fenced blocks', () => {
    const tables = markdownTables(
      ['# Doc', '', '### 10.1 Invariants', '', '| ID | Test name |', '|---|---|', '| X1 | `pay.one` |', '', '```', '| not | a table |', '|---|---|', '```'].join('\n'),
    );
    expect(tables).toHaveLength(1);
    expect(tables[0]?.header).toEqual(['ID', 'Test name']);
    expect(tables[0]?.section).toBe('10.1 Invariants');
    expect(tables[0]?.rows[0]?.line).toBe(7);
  });

  it('reads only the backticked tokens of a cell', () => {
    expect(codeTokens('`a` and `b`, plus prose')).toEqual(['a', 'b']);
  });
});

describe('reading the ID columns of a document', () => {
  const doc = [
    '### 1.3 Commitments enforced',
    '',
    '| Commitment | Hard control | Test name | Ledger metric |',
    '|---|---|---|---|',
    '| C5 Paid in Full | guard in `ApproveHold` | `pay.c5.hold_requires_basis` · `plt_legacy_name` | LG-ONTIME |',
    '| C16 Referee | composite FKs | `labs.c16_cross_tenant_denial_<table>`, `wrk` RLS tests | none |',
    '',
    '| Thing | Penetration test |',
    '|---|---|',
    '| a | `pay.not_an_id_column` |',
  ].join('\n');

  it('takes IDs from an ID column, normalises a legacy spelling and keeps what the document wrote', () => {
    const scan = scanDocument('docs/x.md', doc, new Set(['ApproveHold']));
    expect(scan.ids.map((i) => i.id)).toEqual(['pay.c5.hold_requires_basis', 'platform.legacy_name']);
    expect(scan.ids[1]?.written).toBe('plt_legacy_name');
    expect(scan.ids[0]?.commitment).toBe('C5');
    expect(scan.ids[0]?.line).toBe(5);
  });

  it('records a templated ID apart, and ignores prose in the same cell', () => {
    const scan = scanDocument('docs/x.md', doc, new Set());
    expect(scan.templated.map((t) => t.written)).toEqual(['labs.c16_cross_tenant_denial_<table>']);
    expect(scan.otherTokens).toBe(1);
  });

  it('does not read a column merely containing the word test', () => {
    const scan = scanDocument('docs/x.md', doc, new Set());
    expect(scan.ids.map((i) => i.id)).not.toContain('pay.not_an_id_column');
  });

  it('notes the row commands only when a manifest declares them', () => {
    expect(scanDocument('docs/x.md', doc, new Set(['ApproveHold'])).ids[0]?.rowCommands).toEqual(['ApproveHold']);
    expect(scanDocument('docs/x.md', doc, new Set()).ids[0]?.rowCommands).toEqual([]);
  });
});

describe('layers and module attribution', () => {
  it('maps a path to its §7.1 layer', () => {
    expect(layerOfPath('modules/pay/test/unit/domain.test.ts')).toBe('L1 unit');
    expect(layerOfPath('modules/pay/test/property/domain.prop.test.ts')).toBe('L2 property');
    expect(layerOfPath('modules/pay/test/contract/upstream.test.ts')).toBe('L3 contract');
    expect(layerOfPath('supabase/tests/database/pay/pay_lines.test.sql')).toBe('L4 database');
    expect(layerOfPath('modules/pay/test/integration/accrual.int.test.ts')).toBe('L5 integration');
    expect(layerOfPath('apps/web/test/journeys/j3-money-flow.test.ts')).toBe('L5 integration');
    expect(layerOfPath('apps/jobs/test/dispatch.test.ts')).toBe('L6 worker');
    expect(layerOfPath('apps/e2e/tests/smoke/marketing.spec.ts')).toBe('L7 e2e');
  });

  it('attributes a file to a module only where a module owns it', () => {
    expect(moduleOfPath('modules/pay/test/unit/x.test.ts')).toBe('pay');
    expect(moduleOfPath('supabase/tests/database/pay/pay_lines.test.sql')).toBe('pay');
    expect(moduleOfPath('supabase/tests/database/_catalogue/rls.test.sql')).toBeNull();
    expect(moduleOfPath('apps/e2e/tests/smoke/x.spec.ts')).toBeNull();
    expect(moduleOfPath('tooling/arch/test/checks.test.ts')).toBeNull();
  });
});

describe('reading the three code sources', () => {
  it('takes the innermost ID of a Vitest full name and the file it is in', () => {
    const scan = scanVitestList(
      [
        { name: 'pay properties > pay.c1.overrun_paid_to_cap: paid never exceeds the cap', file: '/repo/modules/pay/test/property/domain.prop.test.ts' },
        { name: 'iam.ScheduleAccountDeletion (C5) > an active engagement blocks', file: '/repo/modules/iam/test/integration/x.int.test.ts' },
        { name: 'ordinary unit title', file: '/repo/modules/pay/test/unit/x.test.ts' },
      ],
      '/repo',
    );
    expect(scan.tests.map((t) => t.id)).toEqual(['pay.c1.overrun_paid_to_cap']);
    expect(scan.tests[0]?.layer).toBe('L2 property');
    expect(scan.malformed.map((m) => m.written)).toEqual(['iam.ScheduleAccountDeletion']);
    expect(scan.malformed[0]?.legacy).toBe(false);
    expect(scan.examined).toHaveLength(3);
  });

  it('rejects a listed entry that is not a test call at the location vitest reported', () => {
    // The real case: `vitest list` collects `testIdOf('…')` because the callee merely starts with `test`, which
    // put four control IDs into the registry as covered by a parser assertion (`scanVitestList`'s header).
    const source = [
      "describe('x', () => {",
      "  it('a real one', () => {",
      "    expect(testIdOf('pay.c5.real_control refuses')).toBe('pay.c5.real_control');",
      '  ])(\'%s\', (a) => {',
    ].join('\n');
    const scan = scanVitestList(
      [
        { name: 'x > a real one', file: '/repo/t/x.test.ts', location: { line: 2, column: 3 } },
        { name: 'x > pay.c5.real_control refuses', file: '/repo/t/x.test.ts', location: { line: 3, column: 12 } },
        // `test.each([…])('%s', …)`: Vitest points at the title's argument list, so there is no identifier there.
        { name: 'x > %s', file: '/repo/t/x.test.ts', location: { line: 4, column: 5 } },
      ],
      '/repo',
      () => source,
    );
    expect(scan.tests).toHaveLength(0);
    expect(scan.examined.map((e) => e.title)).toEqual(['x > a real one', 'x > %s']);
    expect(scan.phantoms).toEqual([{ file: 't/x.test.ts', title: 'x > pay.c5.real_control refuses', callee: 'testIdOf', line: 3 }]);
  });

  it('reads the identifier that starts at a reported location', () => {
    const source = ["  it('a', () => {", "    expect(testIdOf('b')).toBe('b');"].join('\n');
    expect(calleeAt(source, 1, 3)).toBe('it');
    expect(calleeAt(source, 2, 12)).toBe('testIdOf');
    expect(calleeAt(source, 9, 1)).toBeNull();
  });

  it('collapses one Playwright spec listed once per project and keeps its tags', () => {
    const spec = { title: 'e2e.smoke.m01_home_renders_its_facts', file: 'smoke/marketing.spec.ts', tags: ['@control'] };
    const scan = scanPlaywrightList(
      {
        config: { rootDir: '/repo/apps/e2e/tests' },
        suites: [
          { title: 'smoke/marketing.spec.ts', file: 'smoke/marketing.spec.ts', suites: [{ title: 'M-01 home', file: 'smoke/marketing.spec.ts', specs: [spec, spec] }] },
        ],
      },
      '/repo',
      'apps/e2e/tests',
    );
    expect(scan.tests).toHaveLength(1);
    expect(scan.tests[0]?.file).toBe('apps/e2e/tests/smoke/marketing.spec.ts');
    expect(scan.tests[0]?.tags).toEqual(['@control']);
  });

  it('attributes a pgTAP assertion to the file pg_prove named, and allows the `: detail` suffix', () => {
    const tap = [
      'supabase/tests/database/pay/pay_lines.test.sql ....',
      '1..2',
      'ok 1 - pay.c17.draft_method_never_quotes: a draft method quotes nothing',
      'not ok 2 - pay.c5.no_negative_without_fraud_finding',
      '# Failed test 2',
      'supabase/tests/database/_catalogue/x.test.sql ....',
      '1..1',
      'ok 1 - plt_legacy_catalogue_name',
    ].join('\n');
    const scan = scanPgTapTap(tap);
    expect(scan.tests.map((t) => [t.id, t.file, t.module])).toEqual([
      ['pay.c17.draft_method_never_quotes', 'supabase/tests/database/pay/pay_lines.test.sql', 'pay'],
      ['pay.c5.no_negative_without_fraud_finding', 'supabase/tests/database/pay/pay_lines.test.sql', 'pay'],
      ['platform.legacy_catalogue_name', 'supabase/tests/database/_catalogue/x.test.sql', null],
    ]);
  });
});

describe('what fails the gate and what does not', () => {
  const documented = (id: string, owner: string): DocumentedId => ({
    id,
    written: id,
    owner,
    doc: 'docs/architecture/17_pay_payouts.md',
    line: 1,
    section: '10.1 Invariants',
    column: 'Test name',
    commitment: null,
    rowCommands: [],
  });

  it('makes a missing test an error for a built module and a warning for a skeleton one', () => {
    const input = {
      documented: [documented('pay.c5.x', 'pay'), documented('work.c1.y', 'work')],
      templated: [],
      tests: [],
      malformed: [],
      examined: [],
      sources: sources(),
      waived: [],
    };
    const built = buildRegistry({ ...input, moduleStatus: new Map([['pay', 'built'], ['work', 'skeleton']]) });
    expect(built.findings.filter((f) => f.severity === 'error').map((f) => f.code)).toEqual(['missing_test_built_module']);
    expect(built.counts.documentedWithoutTest).toBe(2);
    expect(built.counts.errors).toBe(1);
  });

  it('separates "no test mentions it" from "a title mentions it but not at its start"', () => {
    const result = buildRegistry({
      documented: [documented('pay.c5.x', 'pay')],
      templated: [],
      tests: [],
      malformed: [],
      examined: [{ kind: 'vitest', file: 'modules/pay/test/unit/x.test.ts', title: 'holds (pay.c5.x and pay.c5.y)' }],
      sources: sources(),
      waived: [],
      moduleStatus: new Map([['pay', 'skeleton']]),
    });
    expect(result.findings.map((f) => f.code)).toContain('document_id_mentioned_but_not_carried');
    expect(result.counts.documentedMentionedButNotCarried).toBe(1);
    expect(result.counts.errors).toBe(0);
  });

  it('fails on one ID claimed by two modules and not on one claimed by an unattributed file', () => {
    const twoModules = buildRegistry({
      documented: [],
      templated: [],
      tests: [carriedBy({ id: 'pay.c5.x', module: 'pay' }), carriedBy({ id: 'pay.c5.x', module: 'labs', file: 'modules/labs/test/unit/y.test.ts' })],
      malformed: [],
      examined: [],
      sources: sources(),
      waived: [],
      moduleStatus: new Map([['pay', 'skeleton']]),
    });
    expect(twoModules.findings.filter((f) => f.code === 'two_modules_one_control')).toHaveLength(1);
    expect(twoModules.counts.errors).toBe(1);

    const archTest = buildRegistry({
      documented: [],
      templated: [],
      tests: [carriedBy({ id: 'pay.c5.x', module: 'pay' }), carriedBy({ id: 'pay.c5.x', module: null, file: 'tooling/arch/test/rules.test.ts' })],
      malformed: [],
      examined: [],
      sources: sources(),
      waived: [],
      moduleStatus: new Map([['pay', 'skeleton']]),
    });
    expect(archTest.counts.errors).toBe(0);
  });

  it('errors on a legacy spelling in code and only warns on another ID-shaped title', () => {
    const result = buildRegistry({
      documented: [],
      templated: [],
      tests: [],
      malformed: [
        { written: 'plt_outbox_atomic', kind: 'vitest', file: 'modules/platform/test/unit/x.test.ts', title: 'plt_outbox_atomic', legacy: true },
        { written: 'pay.AccrueWorkTime', kind: 'vitest', file: 'modules/pay/test/unit/x.test.ts', title: 'pay.AccrueWorkTime > prices', legacy: false },
      ],
      examined: [],
      sources: sources(),
      waived: [],
      moduleStatus: new Map(),
    });
    expect(result.findings.filter((f) => f.severity === 'error').map((f) => f.code)).toEqual(['non_canonical_id_in_code']);
    expect(result.findings.filter((f) => f.code === 'id_shaped_title_in_code')).toHaveLength(1);
  });

  it('refuses an uncollected source, and does not run the missing-test check on a partial set', () => {
    const uncollected: SourceState = { name: 'pgtap', collected: false, detail: 'no TAP capture', idCount: 0, titleCount: 0 };
    const input = {
      documented: [documented('pay.c5.x', 'pay')],
      templated: [],
      tests: [],
      malformed: [],
      examined: [],
      moduleStatus: new Map<string, 'skeleton' | 'built'>([['pay', 'built']]),
    };
    const hard = buildRegistry({ ...input, sources: sources(uncollected), waived: [] });
    expect(hard.findings.filter((f) => f.code === 'source_not_collected')[0]?.severity).toBe('error');
    expect(hard.counts.missingTestCheckPerformed).toBe(false);
    // The built module's missing test is NOT reported: the source that would have carried it was not read.
    expect(hard.findings.map((f) => f.code)).not.toContain('missing_test_built_module');

    const waived = buildRegistry({ ...input, sources: sources(uncollected), waived: ['pgtap'] });
    expect(waived.findings.filter((f) => f.code === 'source_not_collected')[0]?.severity).toBe('warning');
    expect(waived.counts.errors).toBe(0);
    expect(waived.findings.map((f) => f.code)).toContain('missing_test_check_not_performed');
  });

  it('warns, never fails, on docs drift, a legacy spelling in a document and a templated ID', () => {
    const result = buildRegistry({
      documented: [{ ...documented('platform.legacy', 'platform'), written: 'plt_legacy' }],
      templated: [{ written: 'labs.c16_x_<table>', doc: 'docs/x.md', line: 2, section: '1.3' }],
      tests: [carriedBy({ id: 'platform.legacy', module: 'platform', file: 'modules/platform/test/unit/x.test.ts' }), carriedBy({ id: 'pay.undocumented' })],
      malformed: [],
      examined: [],
      sources: sources(),
      waived: [],
      moduleStatus: new Map([['platform', 'skeleton']]),
    });
    expect(result.counts.errors).toBe(0);
    const codes = result.findings.map((f) => f.code);
    expect(codes).toContain('legacy_spelling_in_document');
    expect(codes).toContain('templated_document_id');
    expect(codes).toContain('code_id_without_document_row');
    expect(result.counts.testedWithoutDocument).toBe(1);
  });

  it('writes one registry entry per ID, with its layers, files and documents', () => {
    const result = buildRegistry({
      documented: [{ ...documented('pay.c5.x', 'pay'), commitment: 'C5' }],
      templated: [],
      tests: [carriedBy({ id: 'pay.c5.x' }), carriedBy({ id: 'pay.c5.x', kind: 'pgtap', layer: 'L4 database', file: 'supabase/tests/database/pay/a.test.sql' })],
      malformed: [],
      examined: [],
      sources: sources(),
      waived: [],
      moduleStatus: new Map([['pay', 'skeleton']]),
    });
    expect(result.entries).toEqual([
      {
        id: 'pay.c5.x',
        module: 'pay',
        commitment: 'C5',
        layers: ['L1 unit', 'L4 database'],
        files: ['modules/pay/test/unit/x.test.ts', 'supabase/tests/database/pay/a.test.sql'],
        documents: ['docs/architecture/17_pay_payouts.md:1'],
      },
    ]);
  });
});
