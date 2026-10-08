import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const readJson = (p: string): { compilerOptions: Record<string, unknown> } =>
  JSON.parse(readFileSync(p, 'utf8')) as { compilerOptions: Record<string, unknown> };

describe('tsconfig.bases_match_root', () => {
  test('tsconfig.bases_match_root: base.json carries exactly the root compiler options', () => {
    const root = readJson(here('../../../../tsconfig.base.json'));
    const base = readJson(here('../base.json'));
    expect(base.compilerOptions).toEqual(root.compilerOptions);
  });
});
