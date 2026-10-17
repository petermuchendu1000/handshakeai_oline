import type { Metadata } from 'next';
import { definePage } from '../../content/schema';
import json from '../../content/pages/m-01-home.json';
import { Hero } from './_components/sections';
import { MarketingSite } from './_components/site';

/**
 * M-01 Home, `/` on the marketing host.
 *
 * The page is being rebuilt one section at a time, and today it is the hero alone. Everything that
 * stood below it (the audience fork, the proof card, the practitioner terms, the lab gates, the
 * "open now" empty state, the research band, the commitments and the Open Ledger list) was cut
 * rather than left standing, because none of it had been written to the standard the hero now sets:
 * the pre-live Ledger figures appeared twice on one page, and the fork switched between two blocks
 * of content that are no longer here. The next section replaces them on its own terms.
 */
export const pageId = 'M-01';

const page = definePage(json);
const s = page.strings;

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

/**
 * The hero's second element: one piece of the actual work, in place of the stat bar every
 * competitor puts here ("$112/hr", "$80/hr average", "1K+ hired weekly").
 *
 * It earns the position for three reasons. It makes the headline literal, since the reader is
 * watching a model be answered to. It shows the standard as machinery rather than as an adjective.
 * And the flagged error is a reasoning failure rather than a number, so a litigator or a security
 * engineer recognises the same shape in their own field without the example being in it.
 *
 * Marked as illustrative on the face of the card: it is a sample, not a published verdict, and it
 * is not clinical guidance.
 *
 * One string here breaks the house style on purpose. `item.answer.*` is the MODEL talking, so it
 * hedges ("largely supportive") the way a model does. It is a quotation, not our voice, and
 * tightening it would make the card stop looking like the thing it is showing.
 */
function SampleItem() {
  return (
    <figure className="mk-item" aria-labelledby="item-caption">
      <figcaption className="mk-item__head">
        <span id="item-caption">{s['item.caption']}</span>
        <span className="mk-item__field">{s['item.field']}</span>
      </figcaption>
      <div className="mk-item__q">
        <span className="mk-item__label">{s['item.question.label']}</span>
        {s['item.question']}
      </div>
      <div className="mk-item__a">
        <span className="mk-item__label">{s['item.answer.label']}</span>
        {s['item.answer.before']}
        <mark>{s['item.answer.flagged']}</mark>
        {s['item.answer.after']}
      </div>
      <div className="mk-item__verdict">
        <span className="mk-item__pill">{s['item.verdict']}</span>
        <p>{s['item.reason']}</p>
      </div>
      <p className="mk-item__clause">{s['item.clause']}</p>
      <footer className="mk-item__foot">
        <span>{s['item.reviewer']}</span>
        <span aria-hidden="true">·</span>
        <span>{s['item.agreement']}</span>
        <span aria-hidden="true">·</span>
        <span className="pa-tabular">{s['item.minutes']}</span>
      </footer>
      <p className="mk-item__caveat">{s['item.caveat']}</p>
    </figure>
  );
}

export default function Page() {
  return (
    <MarketingSite audience="practitioners" currentHref="/">
      <div className="mk-page" data-page-id={pageId}>
        <Hero hero={page.hero} aside={<SampleItem />} />
      </div>
    </MarketingSite>
  );
}
