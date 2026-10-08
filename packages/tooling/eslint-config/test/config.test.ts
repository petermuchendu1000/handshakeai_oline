import { Linter } from 'eslint';
import { describe, expect, test } from 'vitest';
import { pantheons } from '../src/index.js';

const lint = (code: string, filename: string, kind?: 'module' | 'observability'): string[] => {
  const linter = new Linter({ configType: 'flat', cwd: '/repo' });
  const config = pantheons(kind ? { packageKind: kind } : {});
  return linter.verify(code, config, { filename }).map((m) => m.ruleId ?? 'parse');
};

describe('eslint-config', () => {
  test('console is banned outside observability and allowed inside it', () => {
    expect(lint('console.log(1);\n', '/repo/modules/pay/src/x.ts', 'module')).toContain('pantheons/no-console');
    expect(lint('console.log(1);\n', '/repo/packages/observability/src/x.ts', 'observability')).not.toContain('pantheons/no-console');
  });

  test('clock rule applies only under src/domain', () => {
    expect(lint('export const t = Date.now();\n', '/repo/modules/pay/src/domain/a.ts')).toContain('pantheons/no-clock-in-domain');
    expect(lint('export const t = Date.now();\n', '/repo/modules/pay/src/infra/a.ts')).not.toContain('pantheons/no-clock-in-domain');
  });

  test('page rule applies to app pages', () => {
    expect(lint('export default function P() { return null; }\n', '/repo/apps/web/app/(app)/pay/page.tsx')).toContain('pantheons/page-id-export');
  });

  test('set role is allowed only in packages/db/src/with-actor.ts', () => {
    const code = "export const q = 'set local role authenticated';\n";
    expect(lint(code, '/repo/modules/pay/src/infra/q.ts')).toContain('pantheons/no-set-role-outside-db');
    expect(lint(code, '/repo/packages/db/src/with-actor.ts')).not.toContain('pantheons/no-set-role-outside-db');
  });
});
