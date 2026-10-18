import { Button } from '@pantheons/ui';
import type { Metadata } from 'next';
import {
  PanelRatesSchema,
  definePage,
  type ContentSection,
  type PanelRate,
  type PanelRates,
} from '../../content/schema';
import json from '../../content/pages/m-01-home.json';
import panelRates from '../../content/panel-rates.json';
import { FaqList, Hero, firstParam, type SearchParams } from './_components/sections';
import { MarketingSite } from './_components/site';
import { T, resolveStrings } from './_components/text';
import { ledgerBand, type LedgerBand } from './_lib/ledger-band';

/**
 * M-01 Home, `/` on the marketing host.
 *
 * M-01 is being rebuilt one section at a time. Everything that stood under the old hero was cut
 * (the audience fork, the proof card, the practitioner terms, the lab gates, the "open now" empty
 * state, the research band, the commitments and the Open Ledger list) rather than left standing:
 * the pre-live Ledger figures appeared twice on one page, and the fork switched between two blocks
 * of content that are no longer here.
 *
 * Section 1 is the hero, the agreed mock to the word. Section 2 is the logo carousel. Section 3 is `Work`,
 * section 4 is `Briefs`.
 */
export const pageId = 'M-01';

const page = definePage(json);
const s = resolveStrings(page.strings);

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

/**
 * Section 4: trending opportunities.
 *
 * Handshake's opportunity card, measured off `joinhandshake.com/ai/opportunities` (336x190, 1px
 * hairline, 16px radius, 24px padding) and rebuilt in the Walden theme. Their four slots in their
 * order: title, one line about money, then a footer row carrying the middot requirements on the
 * left and the outlined action on the right. Theirs reads "Up to $80/hr", a ceiling with no
 * denominator; ours names the role and gives both ends of the band.
 *
 * Eleven roles from eleven fields, out of the 127 in `content/panel-rates.json`, then Handshake's
 * last tile: "View all opportunities", which completes the twelfth cell and carries the visitor to
 * the whole board. Each role card goes to that role's brief (M-05).
 */
const rates = PanelRatesSchema.parse(panelRates);
const TRENDING = rates.roles.filter((r) => r.trending);

/** "$120 to $150 an hour". Both ends, always: a ceiling on its own tells a specialist nothing. */
const SYMBOL: Record<PanelRates['currency'], string> = { USD: '$', GBP: '£', EUR: '€' };
function band(role: PanelRate): string {
  const unit = SYMBOL[rates.currency];
  return `${unit}${role.low} to ${unit}${role.high} an hour`;
}

function Briefs() {
  return (
    <section className="mk-briefs" aria-labelledby="briefs-title">
      <h2 className="mk-briefs__title" id="briefs-title">
        {s['briefs.title']}
      </h2>
      <ul className="mk-briefs__grid">
        {TRENDING.map((role) => (
          <li key={role.slug} className="mk-brief">
            <h3 className="mk-brief__title">{role.name}</h3>
            <p className="mk-brief__rate">{band(role)}</p>
            <div className="mk-brief__foot">
              <p className="mk-brief__who">{role.bar}</p>
              <a href={`/briefs/${role.slug}`} className="mk-brief__action">
                <span className="pa-visually-hidden">{role.name}: </span>
                {s['briefs.action']}
              </a>
            </div>
          </li>
        ))}
        <li className="mk-brief mk-brief--all">
          <a href="/briefs" className="mk-brief__all">
            {s['briefs.all']}
            <span aria-hidden="true">→</span>
          </a>
        </li>
      </ul>
    </section>
  );
}

/**
 * Section 5: the Open Ledger.
 *
 * What the four boards put here is a headcount: Handshake "750k+", Alignerr "100,000+", Outlier
 * "900K experts", each with testimonials under it. We have no headcount and will not invent one,
 * and a quote from somebody who has not worked for us is the first thing the playbook forbids.
 *
 * Mercor is the one that does something else: it publishes artefacts, its own named benchmarks,
 * and lets a reader check them. This is that move with the artefact we actually have. Nobody on
 * that list publishes what their people earned; Outlier publishes no rate at all.
 *
 * Six figures, one line each. No number is shown, because none has been measured: what is being
 * committed to here is what will be counted, which is the part that makes a figure checkable when
 * it arrives. The definitions in full are on the Ledger itself; six of them stacked on a phone is
 * a wall of text, and the phone is where practitioners read.
 */
const LEDGER = ['1', '2', '3', '4', '5', '6'] as const;

function Ledger({ band }: { band: LedgerBand }) {
  const { figures } = band;
  return (
    <section className="mk-ledger" aria-labelledby="ledger-title">
      <div className="mk-ledger__head">
        <p className="mk-ledger__eyebrow">{s['ledger.eyebrow']}</p>
        <h2 className="mk-ledger__title" id="ledger-title">
          {s['ledger.title']}
        </h2>
        <p className="mk-ledger__lede">{s['ledger.lede']}</p>
      </div>
      <ul className={figures ? 'mk-ledger__grid mk-ledger__grid--figures' : 'mk-ledger__grid'}>
        {LEDGER.map((n) => {
          const figure = figures?.[n];
          return (
            <li key={n} className="mk-ledger__item">
              {figure ? (
                <>
                  <p className="mk-ledger__figure">{figure.value}</p>
                  <p className="mk-ledger__label">{s[`ledger.${n}.name`]}</p>
                  <p className="mk-ledger__meta">{figure.sample}</p>
                </>
              ) : (
                s[`ledger.${n}.name`]
              )}
            </li>
          );
        })}
      </ul>
      <p className="mk-ledger__foot">
        {band.period ? `${band.period}. ` : `${s['ledger.foot']} `}
        <a href="/ledger" className="mk-ledger__link">
          {s['ledger.link']} <span aria-hidden="true">&#8594;</span>
        </a>
      </p>
    </section>
  );
}

/**
 * Section 6: Good Standing.
 *
 * The one thing none of the four boards says anything about. Handshake, Outlier and Alignerr
 * describe how work starts and go quiet on how it ends, which is the complaint that fills their
 * forums: deactivated with no notice, no reason and no one to ask.
 *
 * The blueprint's four-stop track (Notice, Reasons, Review, Paid in full), one line each, gated on
 * C2, C4 and C5 so a build that has not claimed them states none of them as live. Vertical on a
 * phone with the rule down the left, four columns from 768px with the rule across the top.
 */
function Standing({ section }: { section: ContentSection }) {
  return (
    <section className="mk-standing" aria-labelledby="standing-title">
      <div className="mk-standing__head">
        <p className="pa-eyebrow">{section.eyebrow}</p>
        <h2 className="mk-standing__title" id="standing-title">
          <T value={section.title} />
        </h2>
        <p className="mk-standing__lede">
          <T value={section.lede} />
        </p>
      </div>
      <ol className="mk-standing__track">
        {section.steps.map((step, i) => (
          <li key={step.id} className="mk-standing__stop">
            <p className="mk-standing__stop-title">
              <span className="mk-standing__n" aria-hidden="true">
                {i + 1}
              </span>
              {step.title}
            </p>
            <p className="mk-standing__stop-body">
              <T value={step.body[0]} />
            </p>
          </li>
        ))}
      </ol>
      {section.links[0] ? (
        <p className="mk-standing__foot">
          <a href={section.links[0].href} className="pa-link pa-link--arrow">
            {section.links[0].label} <span aria-hidden="true">&#8594;</span>
          </a>
        </p>
      ) : null}
    </section>
  );
}

/**
 * Section 7: the questions.
 *
 * Walden's FAQ band, measured off its own: a serif heading, then rows of one question each with a
 * hairline under it and a thin plus on the right. Theirs is navy; ours sits on the pale band so the
 * navy stays the closing strip's alone, and so six answers are read on paper rather than reversed.
 *
 * Six questions, from the 102 the four boards publish between them (`research_notes/
 * 2026-10_competitor_faqs.md`). Each one is either answered badly by all of them, or not asked by
 * any of them, and each answer is a commitment, which is what makes it checkable.
 *
 * `<details>` and `<summary>`, so a row opens with JavaScript off (01 §3.5 AP8). Every row starts
 * closed: six answers open at once is the wall of text the phone cannot carry.
 */
function Faq({ section }: { section: ContentSection }) {
  return (
    <section className="mk-questions" aria-labelledby="faq-title">
      <h2 className="mk-questions__title" id="faq-title">
        <T value={section.title} />
      </h2>
      {/* The site's own accordion, the one M-02 and the policy pages already use. Every row starts
          closed: six answers open at once is the wall of text the phone cannot carry. */}
      <FaqList faq={section.faq} openFirst={false} />
      {section.links[0] ? (
        <p className="mk-questions__foot">
          <a href={section.links[0].href} className="pa-link pa-link--arrow">
            {section.links[0].label} <span aria-hidden="true">&#8594;</span>
          </a>
        </p>
      ) : null}
    </section>
  );
}

/**
 * Section 8: the closing band.
 *
 * Walden's narrow navy strip, the one it drops between big blocks: a teal flag chip with a notch
 * cut out of its trailing edge, one serif line, one line of detail, and the gold pill on the
 * right. It is the only navy on the page, which is what makes it land after the teal Ledger band
 * and the paper above it.
 */
function Strip() {
  return (
    <section className="mk-strip" aria-labelledby="strip-title">
      <div className="mk-strip__text">
        <p className="mk-flag">{s['strip.flag']}</p>
        <h2 className="mk-strip__title" id="strip-title">
          {s['strip.title']}
        </h2>
        <p className="mk-strip__body">{s['strip.body']}</p>
      </div>
      <Button href="/briefs">{s['strip.action']}</Button>
    </section>
  );
}

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const asked = firstParam((await searchParams).do);
  const band = await ledgerBand();
  const task: Task = TASKS.find((t) => t === asked) ?? 'question';
  return (
    <MarketingSite audience="practitioners" currentHref="/">
      <div className="mk-page" data-page-id={pageId}>
        <Hero hero={page.hero} />
        <Logos />
        <Work task={task} />
        <Briefs />
        <Ledger band={band} />
        {page.sections[0] ? <Standing section={page.sections[0]} /> : null}
        {page.sections[1] ? <Faq section={page.sections[1]} /> : null}
        <Strip />
      </div>
    </MarketingSite>
  );
}
