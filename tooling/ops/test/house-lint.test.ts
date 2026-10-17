import { describe, expect, it } from 'vitest';
import { findEmDashes, scanned } from '../src/house-lint.ts';

/** U+2014, written as an escape so this test file does not fail the rule it tests. */
const EM = '\u2014';


describe('binary files', () => {
  it('skips the image and media formats whose bytes can hold the sequence by chance', () => {
    for (const file of ['apps/web/public/briefs/x.webp', 'apps/web/public/a.avif', 'apps/web/public/b.mp4']) {
      expect(scanned(file)).toBe(false);
    }
  });
});

describe('house:lint HOUSE-EM-DASH', () => {
  it('finds one, and names its line', () => {
    const found = findEmDashes('a.ts', `const a = 1;\n// a note ${EM} and its aside\n`);
    expect(found).toEqual([{ file: 'a.ts', line: 2, text: `// a note ${EM} and its aside` }]);
  });

  it('reports each line once, however many the line holds', () => {
    const found = findEmDashes('a.ts', `x ${EM} y ${EM} z\nclean\nq ${EM} r\n`);
    expect(found.map((f) => f.line)).toEqual([1, 3]);
  });

  it('passes a file that has none', () => {
    expect(findEmDashes('a.ts', 'const a = 1; // a note, and its aside\n')).toEqual([]);
  });

  it('passes the escape, which is how a program that must match the character writes it', () => {
    // The lexicon's own pattern and the W-8BEN WinAnsi mapper both do this.
    expect(findEmDashes('a.ts', String.raw`.replace(/[\u2013\u2014]/g, '-')`)).toEqual([]);
  });

  it('passes an en dash, which is the glyph an empty cell takes', () => {
    expect(findEmDashes('a.tsx', "<Td>{value ?? '–'}</Td>")).toEqual([]);
  });
});

describe('house:lint scope', () => {
  it('scans what ships, the tools that build it, and the root files', () => {
    for (const p of [
      'apps/web/app/page.tsx',
      'packages/ui/src/tokens/color.ts',
      'modules/pay/src/index.ts',
      'tooling/arch/src/check.ts',
      'supabase/tests/database/iam/x.test.sql',
      '.github/workflows/pr.yml',
      'docs/architecture/17_pay_payouts.md',
      'design_research/blueprint/02_marketing_pages_M.md',
      'CLAUDE.md',
      'package.json',
    ])
      expect(scanned(p), p).toBe(true);
  });

  it('leaves third-party copy alone, because editing a quotation falsifies its source', () => {
    for (const p of [
      'competitor_research/raw/mercor-home.md',
      'research_notes/Why we train AI using humans/notes.md',
      'reports/Why we train AI using humans.md',
    ])
      expect(scanned(p), p).toBe(false);
  });

  it('leaves merged migrations alone, because 33 6.2 forbids editing them', () => {
    expect(scanned('supabase/migrations/20261015120000_pay_x.sql')).toBe(false);
  });

  it('leaves the teardowns out, because they quote competitors to the character', () => {
    expect(scanned('design_research/teardowns/mercor_core_1.md')).toBe(false);
    expect(scanned('design_research/app_screens/outlier/_manifest.md')).toBe(false);
  });

  it('skips binaries and build output wherever they sit', () => {
    for (const p of [
      'apps/web/public/logo.svg',
      'packages/ui/src/fonts/x.woff2',
      'apps/web/.next/static/x.css',
      'modules/pay/dist/index.js',
      'apps/web/.enforcement/vitest-test-unit.json',
    ])
      expect(scanned(p), p).toBe(false);
  });
});
