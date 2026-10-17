import type { Metadata } from 'next';
import { definePage } from '../../content/schema';
import json from '../../content/pages/m-01-home.json';
import { Hero } from './_components/sections';
import { MarketingSite } from './_components/site';

/**
 * M-01 Home, `/` on the marketing host.
 *
 * M-01 is being rebuilt one section at a time. Everything that stood under the old hero was cut
 * (the audience fork, the proof card, the practitioner terms, the lab gates, the "open now" empty
 * state, the research band, the commitments and the Open Ledger list) rather than left standing:
 * the pre-live Ledger figures appeared twice on one page, and the fork switched between two blocks
 * of content that are no longer here.
 *
 * Section 1 is the hero, the agreed mock to the word. Section 2 is the logo carousel.
 */
export const pageId = 'M-01';

const page = definePage(json);
const s = page.strings;

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

const LOGOS = [
  'oxford',
  'cambridge',
  'edinburgh',
  'hopkins',
  'harvard',
  'mit',
  'stanford',
  'yale',
  'eth',
  'karolinska',
] as const;

/**
 * Section 2: the logo carousel. The track is rendered twice so the loop has no seam, and the
 * second copy is `aria-hidden` so a screen reader hears the list once. It pauses on hover, on
 * keyboard focus, and holds still for `prefers-reduced-motion`.
 */
function Logos() {
  return (
    <section className="mk-logos" aria-label="Universities our practitioners come from">
      <div className="mk-logos__viewport">
        {[false, true].map((duplicate) => (
          <ul
            key={String(duplicate)}
            className="mk-logos__track"
            {...(duplicate ? { 'aria-hidden': true } : {})}
          >
            {LOGOS.map((slug) => (
              <li key={slug}>
                {/* A plain <img>: these are static SVG marks, nothing for an optimiser to do. */}
                <img src={`/logos/${slug}.svg`} alt={duplicate ? '' : (s[`logos.${slug}`] ?? '')} />
              </li>
            ))}
          </ul>
        ))}
      </div>
    </section>
  );
}

export default function Page() {
  return (
    <MarketingSite audience="practitioners" currentHref="/">
      <div className="mk-page" data-page-id={pageId}>
        <Hero hero={page.hero} />
        <Logos />
      </div>
    </MarketingSite>
  );
}
