import type { Metadata } from 'next';
import { Button, Field, Input } from '@pantheons/ui';
import { definePage, type ContentSection, type FaqEntry, type Text } from '../../../../content/schema';
import json from '../../../../content/pages/m-16-faq.json';
import { FaqList, Hero, firstParam, type SearchParams } from '../../_components/sections';
import { MarketingSite } from '../../_components/site';
import { plainText, resolveStrings } from '../../_components/text';

/**
 * M-16 FAQ (practitioners), `/help/practitioners`. Grouped, server-rendered answers; search is a
 * GET form filtered on the server over the rendered (pre-live) text, so it works without JS.
 * The query text is never logged or sent anywhere (`34` §7.4).
 */
export const pageId = 'M-16';

const page = definePage(json);
const s = resolveStrings(page.strings);
function str(key: string): string {
  return plainText(s[key] ?? '');
}

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

function textOf(values: readonly Text[]): string {
  return values.map(plainText).join(' ');
}

function matches(entry: FaqEntry, words: readonly string[]): boolean {
  const hay = `${entry.q} ${textOf(entry.a)}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

function sectionTitle(section: ContentSection): string {
  return plainText(section.title);
}

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const q = (firstParam((await searchParams).q) ?? '').trim().slice(0, 100);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = page.sections
    .map((section) => ({ section, faq: words.length ? section.faq.filter((e) => matches(e, words)) : section.faq }))
    .filter((g) => g.faq.length > 0);
  const total = groups.reduce((n, g) => n + g.faq.length, 0);
  return (
    <MarketingSite audience="practitioners" currentHref="/help/practitioners">
      <div className="mk-page" data-page-id={pageId}>
        <Hero hero={page.hero} />
        <form method="get" action="/help/practitioners" className="mk-search" role="search">
          <Field label={str('search.label')}>
            <Input name="q" type="search" defaultValue={q} />
          </Field>
          <div className="mk-form__actions">
            <Button type="submit" variant="secondary">
              {str('search.submit')}
            </Button>
            {q ? (
              <a href="/help/practitioners" className="pa-link">
                {str('search.clear')}
              </a>
            ) : null}
          </div>
        </form>
        {q ? (
          <p className="mk-meta" role="status">
            {total > 0 ? str('search.results').replace('{q}', q) : str('search.zero').replace('{q}', q)}
          </p>
        ) : null}
        <div className="mk-faqpage">
          <nav aria-label={str('toc.label')} className="mk-legal-nav mk-faqpage__toc">
            <p className="mk-legal-nav__title">{str('toc.label')}</p>
            <ul>
              {groups.map((g) => (
                <li key={g.section.id}>
                  <a href={`#${g.section.id}`} className="mk-legal-nav__link">
                    {sectionTitle(g.section)} ({g.faq.length})
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="mk-faqpage__body">
            {groups.map((g) => (
              <section key={g.section.id} id={g.section.id} className="mk-faqgroup" aria-labelledby={`${g.section.id}-title`}>
                <h2 className="mk-clause__title" id={`${g.section.id}-title`}>
                  {sectionTitle(g.section)}
                </h2>
                <FaqList faq={g.faq} openFirst={words.length > 0} />
              </section>
            ))}
            <aside className="mk-panel" aria-labelledby="unsure-title">
              <h2 className="mk-panel__title" id="unsure-title">
                {str('unsure.title')}
              </h2>
              <p className="mk-p">{str('unsure.body')}</p>
              <a href={`mailto:${str('unsure.email')}`} className="pa-link">
                {str('unsure.email')}
              </a>
            </aside>
          </div>
        </div>
      </div>
    </MarketingSite>
  );
}
