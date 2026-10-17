import type { Metadata } from 'next';
import { definePage } from '../../content/schema';
import json from '../../content/pages/m-01-home.json';
import { Hero } from './_components/sections';
import { MarketingSite } from './_components/site';

/**
 * M-01 Home, `/` on the marketing host.
 *
 * The page is the hero and nothing else while M-01 is rebuilt one section at a time. What stood
 * below it (the audience fork, the proof card, the practitioner terms, the lab gates, the "open
 * now" empty state, the research band, the commitments and the Open Ledger list) was cut rather
 * than left standing: the pre-live Ledger figures appeared twice on one page, and the fork
 * switched between two blocks of content that are no longer here.
 *
 * The hero is the agreed mock, to the word. Its two actions are the fork now: one for the
 * practitioner, one for the lab.
 */
export const pageId = 'M-01';

const page = definePage(json);

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default function Page() {
  return (
    <MarketingSite audience="practitioners" currentHref="/">
      <div className="mk-page" data-page-id={pageId}>
        <Hero hero={page.hero} />
      </div>
    </MarketingSite>
  );
}
