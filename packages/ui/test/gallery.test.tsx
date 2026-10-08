// @vitest-environment node
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { lintBannedWords } from '@pantheons/lexicon';
import { defaultMessages } from '../src/messages';
import { Gallery, ShellPreview, gallerySections, shellNames } from '../src/gallery';

const text = (html: string) =>
  html
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/g, ' ');

describe('gallery (server render, no DOM: what JS-off visitors get)', () => {
  const pages = (['light', 'dark'] as const).map((theme) =>
    renderToString(
      <Gallery
        theme={theme}
        themeHrefs={{ light: '?theme=light', dark: '?theme=dark' }}
        shellHref={(n) => `/shell/${n}`}
      />,
    ),
  );
  const shells = shellNames.map((n) => renderToString(<ShellPreview name={n} galleryHref="/g" />));

  it('renders every section in both themes', () => {
    for (const html of pages)
      for (const s of gallerySections) expect(html).toContain(`id="${s.id}"`);
    expect(pages[0]).toContain('data-theme="light"');
    expect(pages[1]).toContain('data-theme="dark"');
  });

  it('emits no inline style attributes (the app CSP has no style-src unsafe-inline, 30 §3.5)', () => {
    for (const html of [...pages, ...shells]) expect(html).not.toMatch(/\sstyle="/);
  });

  it('shows every Ledger figure state', () => {
    for (const state of [
      'published',
      'live',
      'pre_live',
      'suppressed',
      'not_applicable',
      'restated',
      'unavailable',
    ]) {
      expect(pages[0]).toContain(`data-state="${state}"`);
    }
    expect(pages[0]).toContain('Older than one quarter');
  });

  it('uses no banned lexicon in any rendered copy or default message', () => {
    const corpus =
      [...pages, ...shells].map(text).join('\n') + Object.values(defaultMessages).join('\n');
    // @pantheons/lexicon is the single banned-word source (22 LINT-BANNED, 23 CNT-BANNED).
    const hits = lintBannedWords(corpus, { audience: 'public', standing: true }).map(
      (f) => `${f.termId}: ${f.match}`,
    );
    expect(hits).toEqual([]);
  });

  it('labels every Ledger figure in the gallery as a sample (no invented statistics)', () => {
    const figures = (pages[0]!.match(/class="pa-lf pa-lf--[^"]*"/g) ?? []).filter(
      (c) => !/inline|loading/.test(c),
    );
    const tags = pages[0]!.match(/pa-lf__tag">Sample</g) ?? [];
    expect(figures.length).toBeGreaterThan(0);
    expect(tags.length).toBe(figures.length);
  });
});
