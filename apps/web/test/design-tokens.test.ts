// @vitest-environment node
/**
 * Every `--pa-*` custom property this app REFERENCES must be one something DEFINES.
 *
 * A `var()` fallback makes a misspelled custom property invisible: the browser has no way to know
 * the name is wrong, so it silently renders the fallback and the page looks fine. Seven such names
 * were live in this app — `--pa-color-surface`, `--pa-color-surface-sunk`, `--pa-color-line`,
 * `--pa-color-ink-700`, `--pa-color-ink-500`, `--pa-color-review-surface`, `--pa-border` and
 * `--pa-font-meta` — none of which the token generator has ever emitted (it emits `--pa-surface`,
 * `--pa-line`, `--pa-ink-700` and so on, with no `color` segment). The whole workspace surface and
 * both Good Standing pages were therefore painted in hardcoded hex from a palette we had already
 * replaced, and `[data-theme='dark']` could not reach any of them, because the name it sets was
 * never the name they read. Nothing failed; the colours were simply wrong everywhere.
 *
 * So this check is deliberately crude and total: collect the definitions, collect the references,
 * and fail on any reference with no definition. A typo in a token name is now a red test, not a
 * silently off-brand page.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const TOKENS_CSS = fileURLToPath(
  new URL('../../../packages/ui/src/styles/tokens.css', import.meta.url),
);
const UI_STYLES = fileURLToPath(new URL('../../../packages/ui/src/styles', import.meta.url));

const SKIP = new Set(['node_modules', '.next', '.open-next', '.enforcement', '.wrangler', 'dist']);

function sources(dir: string, exts: readonly string[]): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (SKIP.has(entry)) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...sources(path, exts));
    else if (exts.some((e) => entry.endsWith(e))) out.push(path);
  }
  return out;
}

/** `--pa-foo: value` — a definition. */
const DEFINED = /(--pa-[a-z0-9-]+)\s*:/g;
/** `var(--pa-foo` — a reference, with or without a fallback. */
const REFERENCED = /var\(\s*(--pa-[a-z0-9-]+)/g;

function namesIn(re: RegExp, text: string): string[] {
  return [...text.matchAll(re)].map((m) => m[1] as string);
}

describe('design tokens are referenced by the names that exist', () => {
  const defined = new Set<string>(namesIn(DEFINED, readFileSync(TOKENS_CSS, 'utf8')));
  // The app's own stylesheets may define properties too (app/fonts.css defines nothing, but
  // next/font injects `--pa-nf-*`, which fonts.css then reads), as may the ui base layer.
  for (const file of [
    ...sources(join(WEB, 'app'), ['.css']),
    ...sources(UI_STYLES, ['.css']),
    join(WEB, 'src/fonts.ts'),
  ]) {
    for (const name of namesIn(DEFINED, readFileSync(file, 'utf8'))) defined.add(name);
  }
  // next/font/local's `variable` option declares these; fonts.ts names them as string literals.
  for (const nf of ['--pa-nf-sans', '--pa-nf-serif', '--pa-nf-mono']) defined.add(nf);

  const files = [
    ...sources(join(WEB, 'app'), ['.css', '.tsx', '.ts']),
    ...sources(join(WEB, 'src'), ['.css', '.tsx', '.ts']),
    ...sources(UI_STYLES, ['.css']),
  ];

  it('defines every --pa-* custom property that any file references', () => {
    const unknown: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const name of namesIn(REFERENCED, text)) {
        if (!defined.has(name)) unknown.push(`${file.replace(WEB, 'apps/web/')} → ${name}`);
      }
    }
    expect([...new Set(unknown)].sort()).toEqual([]);
  });

  it('reads the real generated token file, so the check cannot pass on an empty set', () => {
    // Guards the check itself: if the path above ever stops resolving, `defined` would be empty
    // and every reference would fail — but if the SCAN broke instead, nothing would fail at all.
    expect(defined.size).toBeGreaterThan(70);
    expect(defined.has('--pa-heading')).toBe(true);
    expect(files.length).toBeGreaterThan(20);
  });

  it('keeps the email shell on the same palette, since an email cannot read a token', () => {
    // Outlook drops `var()`, so `modules/comms` has to write the hex out. That made the email
    // shell a silent third palette: before this check it carried `#f6f4ef` paper, `#d9d4c7`
    // borders and a `#1d3557` button, none of which was ever a token in either direction. Every
    // colour it writes must now be a value `tokens.css` defines, in either mood.
    const render = readFileSync(
      fileURLToPath(new URL('../../../modules/comms/src/domain/render.ts', import.meta.url)),
      'utf8',
    );
    const css = /const css = `([\s\S]*?)`;/.exec(render)?.[1];
    expect(css, 'the email stylesheet template literal').toBeTruthy();
    const tokenValues = new Set(
      [...readFileSync(TOKENS_CSS, 'utf8').matchAll(/--pa-[a-z0-9-]+:\s*(#[0-9a-f]{6})/g)].map(
        (m) => (m[1] as string).toLowerCase(),
      ),
    );
    const used = [...(css as string).matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) =>
      m[0].toLowerCase(),
    );
    expect(used.length).toBeGreaterThan(10);
    expect([...new Set(used)].filter((hex) => !tokenValues.has(hex)).sort()).toEqual([]);
  });

  it('leaves no hardcoded colour in the app stylesheets', () => {
    // A var() fallback is how the wrong names hid; a stylesheet with no hex cannot hide one.
    // The one exemption is a declaration marked `theme-independent`, for a colour that must NOT
    // follow the mood — today just the QR quiet zone, which has to stay white to be scannable.
    // The marker has to sit in the declaration's own block, so the exemption is always argued.
    const offenders: string[] = [];
    for (const file of sources(join(WEB, 'app'), ['.css'])) {
      for (const block of readFileSync(file, 'utf8').split('}')) {
        if (block.includes('theme-independent')) continue;
        // Comments are stripped: a rule may not carry a literal colour, but a comment may quote
        // the Walden declaration a token came from, and nothing paints a comment.
        const hex = block.replace(/\/\*[\s\S]*?\*\//g, '').match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
        if (hex.length > 0) offenders.push(`${file.replace(WEB, 'apps/web/')}: ${hex.join(' ')}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
