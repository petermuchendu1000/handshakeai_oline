import type { Metadata } from 'next';
import { Button, EmptyState, Field, Input, Select } from '@pantheons/ui';
import { PanelRatesSchema, definePage } from '../../../content/schema';
import { band } from '../../../content/rates';
import json from '../../../content/pages/m-04-briefs.json';
import panelRates from '../../../content/panel-rates.json';
import { Closing, Hero, Section, firstParam, type SearchParams } from '../_components/sections';
import { MarketingSite } from '../_components/site';

/** M-04 Open briefs board (public), `/briefs`. No briefs are published, so the board is empty. */
export const pageId = 'M-04';

const page = definePage(json);
const s = page.strings;

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

/**
 * The panels, from the one catalogue that holds them (`content/panel-rates.json`), so the board's
 * field filter and M-01's panel cards can never drift apart. Before this the board paired three
 * slugs against the notify cards by array index, which broke the moment either list changed.
 */
const CATALOGUE = PanelRatesSchema.parse(panelRates);
const FIELDS = CATALOGUE.fields.map((f) => f.slug);

function str(key: string): string {
  return s[key] ?? '';
}

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const q = firstParam(params.q) ?? '';
  const field = firstParam(params.field) ?? '';
  const commitment = firstParam(params.commitment) ?? '';
  const basis = firstParam(params.basis) ?? '';
  const sort = firstParam(params.sort) ?? 'newest';
  const filtered = Boolean(q || field || commitment || basis);
  const fieldValid = FIELDS.includes(field);
  /**
   * No brief is published yet, so what the board lists is the roles we are opening panels for,
   * each with the band it will pay and its own page. The search matches the role and its field.
   * The empty state is kept for a filter that matches nothing.
   */
  const needle = q.trim().toLowerCase();
  const shown = CATALOGUE.roles.filter((r) => {
    if (fieldValid && r.field !== field) return false;
    if (!needle) return true;
    const home = CATALOGUE.fields.find((f) => f.slug === r.field);
    return `${r.name} ${r.bar} ${home?.name ?? ''}`.toLowerCase().includes(needle);
  });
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
          <Field label={str('filters.commitment')}>
            <Select
              name="commitment"
              defaultValue={commitment}
              options={[
                { value: '', label: str('filters.commitmentAny') },
                { value: 'low', label: str('filters.commitmentLow') },
                { value: 'mid', label: str('filters.commitmentMid') },
                { value: 'high', label: str('filters.commitmentHigh') },
              ]}
            />
          </Field>
          <Field label={str('filters.basis')}>
            <Select
              name="basis"
              defaultValue={basis}
              options={[
                { value: '', label: str('filters.basisAny') },
                { value: 'hourly', label: str('filters.basisHourly') },
                { value: 'brief', label: str('filters.basisBrief') },
              ]}
            />
          </Field>
          <Field label={str('filters.sort')}>
            <Select
              name="sort"
              defaultValue={sort}
              options={[
                { value: 'newest', label: str('filters.sortNewest') },
                { value: 'closing', label: str('filters.sortClosing') },
                { value: 'rate', label: str('filters.sortRate') },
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
              {shown.length > 0
                ? `${str('results.openCount')} ${shown.length}`
                : str('results.count')}
            </p>
          </div>
          {shown.length > 0 ? (
            <ul className="mk-briefs__grid mk-board__grid">
              {shown.map((r) => (
                <li key={r.slug} className="mk-brief">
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
        </section>
        {notifySection ? <Section section={notifySection} /> : null}
        {page.closing ? <Closing closing={page.closing} /> : null}
      </div>
    </MarketingSite>
  );
}
