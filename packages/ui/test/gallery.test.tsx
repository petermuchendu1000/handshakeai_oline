// @vitest-environment node
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { defaultMessages } from '../src/messages';
import { Gallery, ShellPreview, gallerySections, shellNames } from '../src/gallery';

/** Practitioner-copy banned words: 22 LINT-BANNED and playbook §5.2 (until @pantheons/lexicon exists). */
const banned = [
  /\bcontributors?\b/i,
  /\btaskers?\b/i,
  /\blabell?ers?\b/i,
  /\bannotators?\b/i,
  /\bfellows?(hip)?\b/i,
  /\belite\b/i,
  /\bup to [$£€]/i,
  /\boffboard/i,
  /\bdeactivat/i,
  /decision is final/i,
  /\bno appeal\b/i,
  /\btransparent\b/i,
  /irregular activity/i,
  /\bpayouts?\b/i,
  /\bgigs?\b/i,
  /side hustle/i,
  /\bhiring\b/i,
  /\bdismissal\b/i,
  /\bseverance\b/i,
  /\bour team\b/i,
  /empty queue/i,
  /waiting list/i,
  /millions of experts/i,
  /best-in-class/i,
  /\bworkforce\b/i,
  /data factory/i,
];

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
    const hits = banned.filter((re) => re.test(corpus)).map(String);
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
