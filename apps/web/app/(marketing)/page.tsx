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
 * Section 1 is the hero, the agreed mock to the word. Section 2 is `WhoWeWant` below.
 */
export const pageId = 'M-01';

const page = definePage(json);
const s = page.strings;

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

const FIELDS = ['medicine', 'law', 'software'] as const;
const SCHOOLS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

/**
 * Section 2: who the work is for.
 *
 * Every rival fills this slot with proof of liquidity. Mercor stacks "$112/hr average contracted
 * rate, 536k roles, $4M+ daily payouts" over a live roles ticker; Handshake lists seven open roles
 * with pay ceilings; Alignerr runs a university logo wall. We have no roles and no figures, and
 * inventing either is out (CLAUDE.md principle 5), so this band answers the same question from the
 * other end: not how much work there is, but who the work is for.
 *
 * The institutions are the one borrowed thing on the page, and the caveat is what makes them
 * honest. A logo wall normally means "these places vouch for us". This one says the opposite in
 * plain words: nobody is asked anything, nobody has endorsed us, and a reader who trained
 * elsewhere is not being told they are the wrong kind of person. They are set in our own serif as
 * names rather than shipped as logo files: we hold no licence to the marks, and names carry the
 * same signal without claiming a relationship we do not have.
 */
function WhoWeWant() {
  return (
    <section className="mk-who" aria-labelledby="who-title">
      <div className="mk-who__head">
        <p className="pa-eyebrow">{s['who.eyebrow']}</p>
        <h2 className="mk-who__title" id="who-title">
          {s['who.title']}
        </h2>
        <p className="mk-who__lede">{s['who.lede']}</p>
      </div>
      <ul className="mk-who__fields">
        {FIELDS.map((f) => (
          <li key={f} className="mk-who__field">
            <h3 className="mk-who__field-name">{s[`who.field.${f}`]}</h3>
            <p>{s[`who.field.${f}.body`]}</p>
          </li>
        ))}
      </ul>
      <div className="mk-who__schools">
        <p className="mk-who__schools-label" id="schools-label">
          {s['who.schools.label']}
        </p>
        <ul className="mk-who__school-row" aria-labelledby="schools-label">
          {SCHOOLS.map((n) => (
            <li key={n}>{s[`who.school.${n}`]}</li>
          ))}
        </ul>
        <p className="mk-who__schools-caveat">{s['who.schools.caveat']}</p>
      </div>
    </section>
  );
}

export default function Page() {
  return (
    <MarketingSite audience="practitioners" currentHref="/">
      <div className="mk-page" data-page-id={pageId}>
        <Hero hero={page.hero} />
        <WhoWeWant />
      </div>
    </MarketingSite>
  );
}
