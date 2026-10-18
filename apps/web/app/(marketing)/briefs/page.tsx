import type { Metadata } from 'next';
import { plainText, resolveStrings } from '../_components/text';
import { Button, EmptyState, Field, Input, Select } from '@pantheons/ui';
import { PanelRatesSchema, definePage } from '../../../content/schema';
import { band, money, selectRoles } from '../../../content/rates';
import json from '../../../content/pages/m-04-briefs.json';
import panelRates from '../../../content/panel-rates.json';
import { Closing, Hero, Section, firstParam, type SearchParams } from '../_components/sections';
import { MarketingSite } from '../_components/site';

/** M-04 Open briefs board (public), `/briefs`. No briefs are published, so the board is empty. */
export const pageId = 'M-04';

const page = definePage(json);
const s = resolveStrings(page.strings);

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

/**
 * The fields, from the one catalogue that holds them (`content/panel-rates.json`), so the board's
 * filter and M-01's cards can never drift apart. Before this the board paired three hardcoded
 * slugs against its notify cards by array index, which broke the moment either list changed.
 * The filtering itself is `selectRoles`, which lives in the catalogue module so it can be tested.
 */
const CATALOGUE = PanelRatesSchema.parse(panelRates);

function str(key: string): string {
  return plainText(s[key] ?? '');
}

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const q = firstParam(params.q) ?? '';
  const selection = selectRoles({
    q,
    field: firstParam(params.field),
    rate: firstParam(params.rate),
    sort: firstParam(params.sort),
    page: firstParam(params.page),
  });
  const { roles: shown, total, pages, current, field, floor, sort, filtered } = selection;
  const fieldValid = field !== '';
  /** The filter, minus `page`, so a page link keeps the filter and nothing else. */
  const queryFor = (n: number): string => {
    const next = new URLSearchParams();
    if (q) next.set('q', q);
    if (fieldValid) next.set('field', field);
    if (floor) next.set('rate', String(floor));
    if (sort !== 'rate') next.set('sort', sort);
    if (n > 1) next.set('page', String(n));
    const query = next.toString();
    return query ? `/briefs?${query}` : '/briefs';
  };
  const notifySection = page.sections.find((x) => x.id === 'notify');
  return (
    <MarketingSite audience="practitioners" currentHref="/briefs">
      <div className="mk-page" data-page-id={pageId}>
        <Hero hero={page.hero} />
        <form
          method="get"
          action="/briefs"
          className="mk-form mk-filters"
          aria-label={str('filters.legend')}
        >
          <Field label={str('filters.search')}>
            <Input name="q" type="search" defaultValue={q} />
          </Field>
          <Field label={str('filters.field')}>
            <Select
              name="field"
              defaultValue={field}
              options={[
                { value: '', label: str('filters.fieldAll') },
                ...CATALOGUE.fields.map((f) => ({ value: f.slug, label: f.name })),
              ]}
            />
          </Field>
          <Field label={str('filters.rate')}>
            <Select
              name="rate"
              defaultValue={floor ? String(floor) : ''}
              options={[
                { value: '', label: str('filters.rateAny') },
                // The figure is formatted from the catalogue's currency, never typed into copy.
                ...[50, 80, 100].map((floorValue) => ({
                  value: String(floorValue),
                  label: `${money(floorValue)} ${str('filters.rateFrom')}`,
                })),
              ]}
            />
          </Field>
          <Field label={str('filters.sort')}>
            <Select
              name="sort"
              defaultValue={sort}
              options={[
                { value: 'rate', label: str('filters.sortRate') },
                { value: 'rateLow', label: str('filters.sortRateLow') },
                { value: 'name', label: str('filters.sortName') },
                { value: 'field', label: str('filters.sortField') },
              ]}
            />
          </Field>
          <div className="mk-form__actions">
            <Button type="submit">{str('filters.apply')}</Button>
            {filtered ? (
              <a href="/briefs" className="pa-link">
                {str('filters.clear')}
              </a>
            ) : null}
          </div>
        </form>
        <section className="mk-section" aria-labelledby="results-title">
          <div className="mk-section__header">
            <h2 className="mk-section__title" id="results-title">
              {str('results.title')}
            </h2>
            <p className="mk-meta" role="status">
              {total > 0
                ? [
                    `${total} ${total === 1 ? str('results.role') : str('results.roles')}.`,
                    pages > 1
                      ? `${str('results.page')} ${current} ${str('results.of')} ${pages}.`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' ')
                : str('results.count')}
            </p>
          </div>
          {shown.length > 0 ? (
            <ul className="mk-briefs__grid mk-board__grid">
              {shown.map((r) => (
                <li key={r.slug} className="mk-brief">
                  <p className="mk-brief__field">
                    {CATALOGUE.fields.find((f) => f.slug === r.field)?.name}
                  </p>
                  <h3 className="mk-brief__title">{r.name}</h3>
                  <p className="mk-brief__rate">{band(r)}</p>
                  <div className="mk-brief__foot">
                    <p className="mk-brief__who">{r.bar}</p>
                    <a href={`/briefs/${r.slug}`} className="mk-brief__action">
                      <span className="pa-visually-hidden">{r.name}: </span>
                      {str('results.see')}
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title={filtered ? str('results.emptyFiltered') : str('results.empty')}
              next={str('results.next')}
              headingLevel={3}
              action={
                <Button
                  href={fieldValid ? `/panels/${field}/notify` : '#notify'}
                  variant="secondary"
                >
                  {str('results.action')}
                </Button>
              }
            />
          )}
          {pages > 1 ? (
            <nav className="mk-pager" aria-label={str('results.pagerLabel')}>
              <a
                href={queryFor(current - 1)}
                className="mk-pager__step"
                {...(current === 1 ? { 'aria-disabled': true, tabIndex: -1 } : {})}
              >
                {str('results.previous')}
              </a>
              <ol className="mk-pager__list">
                {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
                  <li key={n}>
                    <a
                      href={queryFor(n)}
                      className="mk-pager__page"
                      aria-current={n === current ? 'page' : undefined}
                    >
                      <span className="pa-visually-hidden">{str('results.pageWord')} </span>
                      {n}
                    </a>
                  </li>
                ))}
              </ol>
              <a
                href={queryFor(current + 1)}
                className="mk-pager__step"
                {...(current === pages ? { 'aria-disabled': true, tabIndex: -1 } : {})}
              >
                {str('results.pagerNext')}
              </a>
            </nav>
          ) : null}
        </section>
        {notifySection ? <Section section={notifySection} /> : null}
        {page.closing ? <Closing closing={page.closing} /> : null}
      </div>
    </MarketingSite>
  );
}
