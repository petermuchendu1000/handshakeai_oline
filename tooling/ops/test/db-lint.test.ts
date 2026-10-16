import { describe, expect, it } from 'vitest';
import { classifyFile, lintFile, narrowingStatements, parseHeader, statements } from '../src/db-lint.ts';

const header = (over: Partial<Record<'module' | 'class' | 'forwardFix' | 'contractAfter', string>> = {}): string =>
  [
    `-- module: ${over.module ?? 'pay'}`,
    `-- class: ${over.class ?? 'expand'}`,
    ...(over.contractAfter === undefined ? [] : [`-- contract-after: ${over.contractAfter}`]),
    `-- forward-fix: ${over.forwardFix ?? 'drop the column in a later pay migration.'}`,
    '--',
  ].join('\n');

const NAME = '20261015120000_pay_add_a_column.sql';
const rules = (vs: ReadonlyArray<{ rule: string }>): string[] => vs.map((v) => v.rule);

describe('db:lint header', () => {
  it('reads the fields and ignores wrapped continuation lines', () => {
    const parsed = parseHeader('-- module: pay\n-- class: expand\n-- forward-fix: one sentence\n--   that wraps\n\ncreate table x();');
    expect(parsed).toMatchObject({ module: 'pay', class: 'expand', forwardFix: 'one sentence', contractAfter: null });
  });

  it('does not take a field from prose after the comment block', () => {
    expect(parseHeader('-- module: pay\n\nselect 1;\n-- class: contract\n').class).toBeNull();
  });

  it('accepts the four classes and rejects anything else', () => {
    for (const c of ['expand', 'contract', 'data', 'reference']) {
      const sql = `${header({ class: c, ...(c === 'contract' ? { contractAfter: 'abc1234' } : {}) })}\nselect 1;`;
      expect(rules(lintFile(NAME, sql))).not.toContain('MIG-HEADER');
    }
    // Two merged migrations used the `forward-fix` field name as a class; it is a field, never a class.
    expect(rules(lintFile(NAME, `${header({ class: 'forward-fix' })}\nselect 1;`))).toContain('MIG-HEADER');
  });

  it('requires contract-after on a contract migration', () => {
    expect(rules(lintFile(NAME, `${header({ class: 'contract' })}\nselect 1;`))).toContain('MIG-HEADER');
  });

  it('flags a missing module, class or forward-fix', () => {
    expect(rules(lintFile(NAME, 'select 1;'))).toEqual(['MIG-HEADER', 'MIG-HEADER', 'MIG-HEADER']);
  });
});

describe('db:lint MIG-NAME', () => {
  it('matches the schema in the file name against the header', () => {
    expect(rules(lintFile('20261015120000_labs_thing.sql', `${header({ module: 'pay' })}\nselect 1;`))).toContain('MIG-NAME');
  });

  it('reads the module as the first word, so a parenthetical note is not the schema', () => {
    const sql = `${header({ module: 'standing (reference data for 16 Quality)' })}\nselect 1;`;
    expect(rules(lintFile('20261015120000_standing_seed.sql', sql))).not.toContain('MIG-NAME');
  });

  it('rejects a name that is not timestamp_schema_description', () => {
    expect(rules(lintFile('add-a-column.sql', `${header()}\nselect 1;`))).toContain('MIG-NAME');
  });
});

describe('db:lint statement scanning', () => {
  it('strips comments and strings so prose cannot look like a statement', () => {
    expect(narrowingStatements(statements("-- we never drop table here\nselect 'drop table x';"))).toEqual([]);
  });

  it('does not read a forbid_mutation trigger as a truncation', () => {
    const sql = 'create trigger forbid_mutation_truncate before truncate on pay.pay_lines execute function f();';
    expect(narrowingStatements(statements(sql))).toEqual([]);
  });

  it('catches a real truncate', () => {
    expect(narrowingStatements(statements('truncate pay.pay_lines;'))).toContain('truncate');
  });

  it('treats drop not null as widening and set not null as narrowing', () => {
    expect(narrowingStatements(statements('alter table t alter column c drop not null;'))).toEqual([]);
    expect(narrowingStatements(statements('alter table t alter column c set not null;'))).toContain('set not null');
  });

  it('treats a policy dropped and recreated in the same file as a replacement', () => {
    const replaced = 'drop policy p__select__staff on t; create policy p__select__staff on t for select using (true);';
    expect(narrowingStatements(statements(replaced))).toEqual([]);
    expect(narrowingStatements(statements('drop policy if exists p__select__staff on t;'))).toContain('drop policy p__select__staff');
  });
});

describe('db:lint MIG-CLASS and privileges', () => {
  it('requires contract for a drop', () => {
    expect(rules(lintFile(NAME, `${header()}\nalter table pay.t drop column c;`))).toContain('MIG-CLASS');
  });

  it('allows the same drop in a contract migration', () => {
    const sql = `${header({ class: 'contract', contractAfter: 'abc1234' })}\nalter table pay.t drop column c;`;
    expect(rules(lintFile(NAME, sql))).toEqual([]);
  });

  it('refuses a grant to service_role', () => {
    expect(rules(lintFile(NAME, `${header()}\ngrant select on pay.t to service_role;`))).toContain('MIG-NO-SERVICE-ROLE');
  });

  it('passes a clean expand migration', () => {
    expect(lintFile(NAME, `${header()}\nalter table pay.t add column c text;`)).toEqual([]);
  });
});

describe('db:lint --classify (the production gate)', () => {
  it('passes expand, data and reference', () => {
    for (const c of ['expand', 'data', 'reference']) {
      expect(classifyFile(NAME, `${header({ class: c })}\nselect 1;`)).toEqual([]);
    }
  });

  it('refuses contract, because the gate is expand-only', () => {
    const sql = `${header({ class: 'contract', contractAfter: 'abc1234' })}\nselect 1;`;
    expect(rules(classifyFile(NAME, sql))).toEqual(['MIG-CLASS']);
  });

  it('refuses an unclassified migration', () => {
    expect(rules(classifyFile(NAME, 'select 1;'))).toEqual(['MIG-HEADER']);
  });

  it('reports the same message as the lint, so one baseline line covers both modes', () => {
    const sql = `${header({ class: 'forward-fix' })}\nselect 1;`;
    const fromLint = lintFile(NAME, sql).find((v) => v.rule === 'MIG-HEADER')?.message;
    expect(classifyFile(NAME, sql)[0]?.message).toBe(fromLint);
  });
});
