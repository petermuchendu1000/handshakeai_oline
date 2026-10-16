// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkContrast,
  color,
  colorTokenNames,
  contrastRatio,
  fontSize,
  tokens,
} from '../src/tokens';
import { generateTokensCss } from '../src/tokens/css';

describe('design tokens', () => {
  it('computes WCAG contrast ratios correctly', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    // Walden navy #00334c on Walden paper #faf8f6, both literals from its `wal_base_2024` CSS.
    expect(contrastRatio(color.light.action, color.light.paper)).toBeCloseTo(12.56, 1);
    // `seal` is Walden Gold #fdb71a darkened to the first point that reads on white (4.78:1).
    // Gold itself is 1.76:1 there, which is why it is a fill and never text — see color.ts.
    expect(contrastRatio('#FDB71A', color.light.surface)).toBeCloseTo(1.76, 1);
    expect(contrastRatio(color.light.seal, color.light.surface)).toBeCloseTo(4.78, 1);
  });

  it('every required pairing passes WCAG 2.2 AA in both themes', () => {
    const failures = checkContrast().filter((r) => !r.pass);
    expect(failures.map((f) => `${f.theme} ${f.fg} on ${f.bg} ${f.ratio.toFixed(2)}`)).toEqual([]);
  });

  it('keeps seal text off its own Walden Gold fill (2.72:1), which carries navy instead', () => {
    expect(color.light['seal-fill']).toBe('#FDB71A'); // `.e-btn--primary{background-color:#fdb71a}`
    expect(color.light['on-seal-fill']).toBe('#00334C'); // `.e-btn--primary{color:#00334c}`
    expect(contrastRatio(color.light.seal, color.light['seal-fill'])).toBeLessThan(4.5);
    expect(
      contrastRatio(color.light['on-seal-fill'], color.light['seal-fill']),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('defines every colour token in both themes as a 6-digit hex', () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const name of colorTokenNames) expect(color[theme][name]).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it('never goes below 12px type and keeps app body at 16', () => {
    expect(Math.min(...Object.values(fontSize))).toBe(12);
    expect(tokens.fontSize['16']).toBe(16);
  });

  it('committed tokens.css matches the generator (single source of truth)', () => {
    const file = readFileSync(
      fileURLToPath(new URL('../src/styles/tokens.css', import.meta.url)),
      'utf8',
    );
    // Compared ignoring whitespace so Prettier formatting of the file does not matter.
    const norm = (css: string) =>
      css
        .replace(/\s+/g, ' ')
        .replace(/\s*([{};,:])\s*/g, '$1')
        .trim();
    expect(norm(file)).toBe(norm(generateTokensCss()));
  });

  it('component CSS uses only token colours', () => {
    const css = readFileSync(
      fileURLToPath(new URL('../src/styles/components.css', import.meta.url)),
      'utf8',
    );
    // Comments are stripped first: a rule may not carry a literal colour, but a comment SHOULD
    // quote the Walden declaration a token came from — that citation is how the palette stays
    // checkable against its source, and it is not something the browser ever paints.
    const literals = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
    expect(literals).toEqual([]);
  });
});
