/**
 * The `ContentSourcePort` behind `GetLegalDocumentText` and `GetLegalDocumentDiff` (23 §4.4, §5.2, §8).
 *
 * The last block runs against the REAL published legal catalogue (`apps/web/content/legal/*.json`), so this is a
 * check that the port works on the documents the release actually ships, not on a fixture shaped to pass.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { catalogueContentSource, legalSourceSha256 } from '../../src/infra/content-source';
import { diffLegalDocuments } from '../../src/domain/legal-diff';
import { canonicalLegalText, renderLegalHtml, type LegalSource } from '../../src/domain/legal-render';

const base = (over: Partial<LegalSource> = {}): LegalSource => ({
  key: 'terms',
  title: 'Terms of service',
  versionLabel: 'v1.0',
  plainSummary: ['We keep this short.'],
  changeSummary: 'First version.',
  sections: [
    { id: 's1-scope', title: 'Scope', blocks: [{ p: 'These terms cover every project.' }] },
    { id: 's2-pay', title: 'Pay', plain: 'In plain words: we pay for the time you work.', blocks: [{ p: 'We pay for accepted work.' }] },
  ],
  contact: { role: 'Legal', email: 'legal@pantheonsai.com' },
  ...over,
});

describe('content.legal_text_hash_is_stable (C19, C3)', () => {
  test('the same document always hashes the same', async () => {
    expect(await legalSourceSha256(base())).toBe(await legalSourceSha256(base()));
  });

  test('reflowing whitespace is not a change of terms', async () => {
    const reflowed = base({ sections: [
      { id: 's1-scope', title: 'Scope', blocks: [{ p: 'These terms   cover\n  every project.' }] },
      { id: 's2-pay', title: 'Pay', plain: 'In plain words: we pay for the time you work.', blocks: [{ p: 'We pay for accepted work.' }] },
    ] });
    expect(await legalSourceSha256(reflowed)).toBe(await legalSourceSha256(base()));
  });

  test('changing a word, an anchor or the version label changes the hash', async () => {
    const unchanged = await legalSourceSha256(base());
    const reworded = base({ sections: [{ id: 's1-scope', title: 'Scope', blocks: [{ p: 'These terms cover some projects.' }] }] });
    const reanchored = base({ sections: [{ id: 's9-scope', title: 'Scope', blocks: [{ p: 'These terms cover every project.' }] }] });
    expect(await legalSourceSha256(reworded)).not.toBe(unchanged);
    expect(await legalSourceSha256(reanchored)).not.toBe(unchanged);
    expect(await legalSourceSha256(base({ versionLabel: 'v1.1' }))).not.toBe(unchanged);
  });

  test('a claimability flip never moves the hash: gated copy hashes its pre-live variant', async () => {
    const gated = base({ plainSummary: [{ gate: ['C16'], key: 'S-13.summary.x', live: 'Your data is segregated.', prelive: 'Planned: your data segregated.' }] });
    expect(canonicalLegalText(gated)).toContain('Planned: your data segregated.');
    expect(canonicalLegalText(gated)).not.toContain('Your data is segregated.');
  });
});

describe('content.legal_text_matched_by_hash', () => {
  const catalogue = { documents: [{ source: base(), sourcePath: 'content/legal/terms.json' }] };

  test('the body comes back when the release carries the published version', async () => {
    const sha256 = await legalSourceSha256(base());
    const entry = await catalogueContentSource(catalogue).legalText({ documentKey: 'terms', versionLabel: 'v1.0', sourceSha256: sha256 });
    expect(entry?.sha256).toBe(sha256);
    expect(entry?.html).toContain('<h1>Terms of service</h1>');
    expect(entry?.sourcePath).toBe('content/legal/terms.json');
  });

  test('a release whose text no longer matches the published hash answers nothing, never a different body', async () => {
    const entry = await catalogueContentSource(catalogue).legalText({ documentKey: 'terms', versionLabel: 'v1.0', sourceSha256: 'a'.repeat(64) });
    expect(entry).toBeNull();
  });

  test('an unknown document or version answers nothing', async () => {
    const source = catalogueContentSource(catalogue);
    expect(await source.legalText({ documentKey: 'dpa', versionLabel: 'v1.0', sourceSha256: 'a'.repeat(64) })).toBeNull();
    expect(await source.legalText({ documentKey: 'terms', versionLabel: 'v9.9', sourceSha256: 'a'.repeat(64) })).toBeNull();
  });

  test('the rendered body escapes markup rather than letting it through', () => {
    const html = renderLegalHtml(base({ sections: [{ id: 's1-scope', title: 'Scope', blocks: [{ p: '<script>alert(1)</script>' }] }] }));
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
  });

  test('section anchors survive rendering, so ?v= deep links still resolve', () => {
    expect(renderLegalHtml(base())).toContain('<section id="s2-pay">');
  });
});

describe('content.legal_diff_by_anchor (S §0.3)', () => {
  test('an untouched section is unchanged and an edited one is changed', () => {
    const to = base({ versionLabel: 'v1.1', sections: [
      { id: 's1-scope', title: 'Scope', blocks: [{ p: 'These terms cover every project.' }] },
      { id: 's2-pay', title: 'Pay', plain: 'In plain words: we pay for the time you work.', blocks: [{ p: 'We pay for accepted work within the published window.' }] },
    ] });
    const diff = diffLegalDocuments(base(), to);
    expect(diff.sections).toEqual([
      { anchor: 's1-scope', title: 'Scope', change: 'unchanged' },
      { anchor: 's2-pay', title: 'Pay', change: 'changed' },
    ]);
    expect(diff.isIdentical).toBe(false);
  });

  test('a new section is added and a dropped one is removed', () => {
    const to = base({ versionLabel: 'v2.0', sections: [
      { id: 's1-scope', title: 'Scope', blocks: [{ p: 'These terms cover every project.' }] },
      { id: 's3-notice', title: 'Notice', blocks: [{ p: 'We give notice before a change.' }] },
    ] });
    const diff = diffLegalDocuments(base(), to);
    expect(diff.sections).toContainEqual({ anchor: 's3-notice', title: 'Notice', change: 'added' });
    expect(diff.sections).toContainEqual({ anchor: 's2-pay', title: 'Pay', change: 'removed' });
  });

  test('moving a section is not a change to its terms', () => {
    const moved = base({ versionLabel: 'v1.1', sections: [base().sections[1] as never, base().sections[0] as never] });
    expect(diffLegalDocuments(base(), moved).sections.every((s) => s.change === 'unchanged')).toBe(true);
  });

  test('a diff against itself is identical, so the page can say nothing changed', () => {
    expect(diffLegalDocuments(base(), base()).isIdentical).toBe(true);
  });

  test('a changed plain summary counts even when every section is untouched', () => {
    const to = base({ versionLabel: 'v1.1', plainSummary: ['We rewrote the summary.'] });
    const diff = diffLegalDocuments(base(), to);
    expect(diff.sections.every((s) => s.change === 'unchanged')).toBe(true);
    expect(diff.isIdentical).toBe(false);
  });
});

describe('content.legal_source_renders_the_published_catalogue', () => {
  // The real set the release ships. If a document stops rendering or hashing, this fails before a deploy does.
  const dir = new URL('../../../../apps/web/content/legal/', import.meta.url).pathname;
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

  test('the published legal set is not empty', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  test.each(files)('%s renders, hashes and round-trips through the port', async (file) => {
    const source = JSON.parse(readFileSync(`${dir}${file}`, 'utf8')) as LegalSource;
    const sha256 = await legalSourceSha256(source);
    expect(sha256).toMatch(/^[0-9a-f]{64}$/);

    const html = renderLegalHtml(source);
    expect(html).toContain(`<h1>`);
    // Every section anchor the live page links to is present in the rendered body.
    for (const section of source.sections) expect(html).toContain(`id="${section.id}"`);

    const port = catalogueContentSource({ documents: [{ source, sourcePath: `content/legal/${file}` }] });
    const entry = await port.legalText({ documentKey: source.key, versionLabel: source.versionLabel, sourceSha256: sha256 });
    expect(entry?.html).toBe(html);
  });

  test('two different published documents never share a hash', async () => {
    const hashes = await Promise.all(files.map(async (f) => legalSourceSha256(JSON.parse(readFileSync(`${dir}${f}`, 'utf8')) as LegalSource)));
    expect(new Set(hashes).size).toBe(hashes.length);
  });
});
