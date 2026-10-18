/**
 * Page building blocks shared by the M-pages (M §0.2): hero, section header (eyebrow → H2 →
 * lede), card grids, step lists, FAQ blocks and the closing CTA band. Everything is
 * server-rendered and readable with JavaScript off (M §0.4, P7): FAQ answers use <details>.
 */
import { Button } from '@pantheons/ui';
import type { ReactNode } from 'react';
import type {
  ContentCard,
  ContentHero,
  ContentPage,
  ContentSection,
  ContentStep,
  FaqEntry,
} from '../../../content/schema';
import { t } from '@/i18n/messages';
import { Blocks, T } from './text';

/**
 * `children` render inside the text column, after the lede. M-01 passes its audience fork there so
 * the action sits in the fold beside the aside, rather than below the hero where it left the text
 * column short against a tall aside.
 */
export function Hero({ hero, aside, children }: { hero: ContentHero; aside?: ReactNode; children?: ReactNode }) {
  return (
    <header className={aside ? 'mk-hero mk-hero--split' : 'mk-hero'}>
      <div className="mk-hero__text">
        {hero.eyebrow ? <p className="pa-eyebrow">{hero.eyebrow}</p> : null}
        <h1 className="mk-hero__title">
          <T value={hero.title} />
        </h1>
        {hero.status ? (
          <p className="mk-status-line">
            <T value={hero.status} />
          </p>
        ) : null}
        {hero.lede.map((l, i) => (
          <p key={i} className="mk-hero__lede">
            <T value={l} />
          </p>
        ))}
        {hero.primary || hero.secondary ? (
          <div className="mk-actions">
            {hero.primary ? <Button href={hero.primary.href}>{hero.primary.label}</Button> : null}
            {hero.secondary ? (
              <a href={hero.secondary.href} className="pa-link pa-link--arrow">
                {hero.secondary.label} <span aria-hidden="true">→</span>
              </a>
            ) : null}
          </div>
        ) : null}
        {hero.microline ? (
          <p className="mk-microline">
            <T value={hero.microline} />
          </p>
        ) : null}
        {children}
      </div>
      {aside ? <div className="mk-hero__aside">{aside}</div> : null}
    </header>
  );
}

function Cards({ cards, level }: { cards: readonly ContentCard[]; level: 3 | 4 }) {
  const H = level === 3 ? 'h3' : 'h4';
  return (
    <ul className="mk-cards">
      {cards.map((card, i) => (
        <li key={card.id ?? i} id={card.id} className="mk-card">
          {card.eyebrow ? <p className="pa-eyebrow">{card.eyebrow}</p> : null}
          <H className="mk-card__title">
            <T value={card.title} />
          </H>
          {card.status ? (
            <p className="mk-card__status">
              <span className="pa-chip pa-chip--notice pa-chip--sm"><T value={card.status} /></span>
            </p>
          ) : null}
          {card.body.map((b, bi) => (
            <p key={bi} className="mk-card__body">
              <T value={b} />
            </p>
          ))}
          {card.link ? (
            <a href={card.link.href} className="pa-link pa-link--arrow mk-card__link">
              {card.link.label} <span aria-hidden="true">→</span>
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function Steps({ steps }: { steps: readonly ContentStep[] }) {
  return (
    <ol className="mk-steps">
      {steps.map((step, i) => (
        <li key={step.id} id={step.id} className="mk-step">
          <p className="mk-step__index" aria-hidden="true">
            {i + 1}
          </p>
          <div className="mk-step__content">
            <h3 className="mk-step__title">{step.title}</h3>
            {step.conditional ? <p className="mk-step__conditional">{step.conditional}</p> : null}
            {step.body.map((b, bi) => (
              <p key={bi} className="mk-p">
                <T value={b} />
              </p>
            ))}
            {step.facts.length > 0 ? (
              <dl className="mk-dl mk-dl--compact">
                {step.facts.map((f) => (
                  <div key={f.term} className="mk-dl__row">
                    <dt>{f.term}</dt>
                    <dd>
                      <T value={f.def} />
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function FaqList({ faq, openFirst = true }: { faq: readonly FaqEntry[]; openFirst?: boolean }) {
  return (
    <div className="mk-faq">
      {faq.map((entry, i) => (
        <details key={entry.id} id={entry.id} className="mk-faq__item" open={openFirst && i === 0}>
          <summary className="mk-faq__q">{entry.q}</summary>
          <div className="mk-faq__a">
            {entry.a.map((a, ai) => (
              <p key={ai} className="mk-p">
                <T value={a} />
              </p>
            ))}
            {entry.governedBy ? (
              <p className="mk-faq__governed">
                {t('component.faq.governedBy')}:{' '}
                <a href={entry.governedBy.href} className="pa-link">
                  {entry.governedBy.label}
                </a>
              </p>
            ) : null}
          </div>
        </details>
      ))}
    </div>
  );
}

export function SectionHeader({ section }: { section: Pick<ContentSection, 'eyebrow' | 'title' | 'lede' | 'id'> }) {
  return (
    <div className="mk-section__header">
      {section.eyebrow ? <p className="pa-eyebrow">{section.eyebrow}</p> : null}
      <h2 className="mk-section__title" id={`${section.id}-title`}>
        <T value={section.title} />
      </h2>
      {section.lede ? (
        <p className="mk-section__lede">
          <T value={section.lede} />
        </p>
      ) : null}
    </div>
  );
}

export function Section({ section, children }: { section: ContentSection; children?: ReactNode }) {
  const body = (
    <>
      <SectionHeader section={section} />
      <div className={`mk-section__body mk-section__body--${section.layout}`}>
        {section.blocks.length > 0 ? (
          <div className="mk-prose">
            <Blocks blocks={section.blocks} />
          </div>
        ) : null}
        {section.cards.length > 0 ? <Cards cards={section.cards} level={3} /> : null}
        {section.steps.length > 0 ? <Steps steps={section.steps} /> : null}
        {section.faq.length > 0 ? <FaqList faq={section.faq} /> : null}
        {children}
        {section.links.length > 0 ? (
          <ul className="mk-linklist">
            {section.links.map((l) => (
              <li key={l.href}>
                <a href={l.href} className="pa-link pa-link--arrow">
                  {l.label} <span aria-hidden="true">→</span>
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </>
  );
  return (
    <section
      id={section.id}
      aria-labelledby={`${section.id}-title`}
      className={`mk-section mk-section--${section.tone}`}
      data-theme={section.tone === 'lab' ? 'dark' : undefined}
    >
      {body}
    </section>
  );
}

export function Closing({ closing }: { closing: NonNullable<ContentPage['closing']> }) {
  return (
    <section className="mk-closing" aria-labelledby="closing-title">
      <h2 className="mk-closing__title" id="closing-title">
        <T value={closing.title} />
      </h2>
      {closing.body ? (
        <p className="mk-closing__body">
          <T value={closing.body} />
        </p>
      ) : null}
      <div className="mk-actions">
        <Button href={closing.primary.href}>{closing.primary.label}</Button>
        {closing.secondary ? (
          <a href={closing.secondary.href} className="pa-link pa-link--arrow">
            {closing.secondary.label} <span aria-hidden="true">→</span>
          </a>
        ) : null}
      </div>
    </section>
  );
}

/**
 * A standard M-page: hero, sections in catalogue order, closing band. `slots` inserts bespoke
 * blocks (forms, empty states) inside the section with the matching id; `heroAside` fills the
 * hero's right column.
 */
export function StandardPage({
  page,
  heroAside,
  slots = {},
  before,
}: {
  page: ContentPage;
  heroAside?: ReactNode;
  slots?: Readonly<Record<string, ReactNode>>;
  before?: ReactNode;
}) {
  return (
    <div className="mk-page" data-page-id={page.pageId}>
      {before}
      <Hero hero={page.hero} aside={heroAside} />
      {page.sections.map((section) => (
        <Section key={section.id} section={section}>
          {slots[section.id]}
        </Section>
      ))}
      {page.closing ? <Closing closing={page.closing} /> : null}
    </div>
  );
}

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
