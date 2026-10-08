import type { Metadata } from 'next';
import { Button, Field, Input } from '@pantheons/ui';
import states from '../../content/messages/en/marketing-states.json';
import { MarketingSite } from './_components/site';

/**
 * S-06 404 (page not found) for the public site: shown when a marketing page calls notFound()
 * (an unknown field slug, for example). Unmatched URLs are handled by the root
 * `app/not-found.tsx`, owned by the web app; it can render `MarketingNotFound` on the
 * marketing host. Keeps the marketing chrome; search first; two or more exits.
 */
export const metadata: Metadata = { title: states['S-06.title'] };

export function MarketingNotFound() {
  const cards = [
    ['/briefs', 'S-06.cards.briefs'],
    ['/how-it-works', 'S-06.cards.how'],
    ['/help/practitioners', 'S-06.cards.help'],
    ['/labs', 'S-06.cards.labs'],
  ] as const;
  return (
    <MarketingSite audience="practitioners">
      <div className="mk-state" data-page-id="S-06">
        <p className="pa-eyebrow">{states['S-06.eyebrow']}</p>
        <h1 className="mk-doc__title">{states['S-06.title']}</h1>
        <p className="mk-p">{states['S-06.reason']}</p>
        <form method="get" action="/help/practitioners" role="search" className="mk-search">
          <Field label={states['S-06.searchLabel']}>
            <Input name="q" type="search" />
          </Field>
          <div className="mk-form__actions">
            <Button type="submit">{states['S-06.searchSubmit']}</Button>
          </div>
        </form>
        <ul className="mk-cards">
          {cards.map(([href, key]) => (
            <li key={href} className="mk-card">
              <h2 className="mk-card__title">
                <a href={href} className="pa-link">
                  {states[`${key}.title`]}
                </a>
              </h2>
              <p className="mk-card__body">{states[`${key}.body`]}</p>
            </li>
          ))}
        </ul>
        <p className="mk-meta">{states['S-06.report']}</p>
      </div>
    </MarketingSite>
  );
}

export default MarketingNotFound;
