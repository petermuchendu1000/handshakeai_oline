import type { Metadata } from 'next';
import { definePage } from '../../content/schema';
import json from '../../content/pages/m-01-home.json';
import { Hero, firstParam, type SearchParams } from './_components/sections';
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
 * Section 1 is the hero, the agreed mock to the word. Section 2 is the logo carousel. Section 3 is
 * `Work` below.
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

/**
 * Section 3: what a brief can ask for.
 *
 * Outlier's shape, in our words and our theme: eyebrow, plain headline, a lede ending in a colon,
 * three tabs, then Why and How inside the open panel with a checklist beside it.
 *
 * The tabs are three links carrying `?do=`, not a script, so the panel is chosen on the server and
 * the section works with JavaScript off (01 §3.5 AP8), exactly as the old audience fork did.
 */
const TASKS = ['question', 'rubric', 'rate'] as const;
type Task = (typeof TASKS)[number];

function Work({ task }: { task: Task }) {
  return (
    <section className="mk-work" aria-labelledby="work-title">
      <div className="mk-work__head">
        <p className="pa-eyebrow">{s['work.eyebrow']}</p>
        <h2 className="mk-work__title" id="work-title">
          {s['work.title']}
        </h2>
        <p className="mk-work__lede">{s['work.lede']}</p>
      </div>
      <nav className="mk-work__tabs" aria-label={s['work.tabs.label']}>
        {TASKS.map((t) => (
          <a
            key={t}
            href={`/?do=${t}#work-title`}
            className="mk-work__tab"
            aria-current={t === task ? 'true' : undefined}
          >
            {s[`work.${t}.name`]}
          </a>
        ))}
      </nav>
      <div className="mk-work__panel">
        <div className="mk-work__body">
          <h3 className="mk-work__panel-title">{s[`work.${task}.name`]}</h3>
          <p className="mk-work__label">{s['work.why']}</p>
          <p className="mk-work__text">{s[`work.${task}.why`]}</p>
          <p className="mk-work__label">{s['work.how']}</p>
          <p className="mk-work__text">{s[`work.${task}.how`]}</p>
        </div>
        {task === 'question' ? (
          <aside className="mk-work__check" aria-labelledby="check-title">
            <p className="mk-work__check-title" id="check-title">
              {s['work.checklist.title']}
            </p>
            <ul>
              {[1, 2, 3].map((n) => (
                <li key={n}>{s[`work.checklist.${n}`]}</li>
              ))}
            </ul>
          </aside>
        ) : null}
      </div>
    </section>
  );
}

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const asked = firstParam((await searchParams).do);
  const task: Task = TASKS.find((t) => t === asked) ?? 'question';
  return (
    <MarketingSite audience="practitioners" currentHref="/">
      <div className="mk-page" data-page-id={pageId}>
        <Hero hero={page.hero} />
        <Logos />
        <Work task={task} />
      </div>
    </MarketingSite>
  );
}
