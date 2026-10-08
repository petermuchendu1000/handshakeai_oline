/**
 * The legal document template (S §0.3), one template for S-13 to S-21 and M-11/M-12's
 * legal views: legal-hub nav, doc header with meta row, draft notice, "In plain words" box,
 * What changed, On this page TOC, numbered sections with stable anchors and plain-language
 * asides, contact block with the entity details, previous versions line.
 * Static, server-rendered, readable with JavaScript off. The header CTA is hidden (S §0.1).
 */
import { Banner } from '@pantheons/ui';
import type { ReactNode } from 'react';
import type { LegalDocument } from '../../../content/schema';
import { mt } from '../_lib/messages';
import { MarketingSite } from './site';
import { Blocks, T } from './text';

type HubLink = { href: string; label: string };

const HUB: readonly { title: string; links: readonly HubLink[] }[] = [
  {
    title: mt('component.legal.hub.everyone'),
    links: [
      { href: '/legal/terms', label: mt('component.legal.hub.terms') },
      { href: '/legal/privacy', label: mt('component.legal.hub.privacy') },
      { href: '/legal/cookies', label: mt('component.legal.hub.cookies') },
    ],
  },
  {
    title: mt('component.legal.hub.practitioners'),
    links: [
      { href: '/legal/practitioner-agreement', label: mt('component.legal.hub.agreement') },
      { href: '/legal/privacy/practitioners', label: mt('component.legal.hub.privacyPractitioners') },
      { href: '/work-log-policy', label: mt('component.legal.hub.workLog') },
    ],
  },
  {
    title: mt('component.legal.hub.labs'),
    links: [
      { href: '/legal/client-terms', label: mt('component.legal.hub.clientTerms') },
      { href: '/legal/dpa', label: mt('component.legal.hub.dpa') },
      { href: '/legal/subprocessors', label: mt('component.legal.hub.subprocessors') },
    ],
  },
  {
    title: mt('component.legal.hub.security'),
    links: [
      { href: '/security/disclosure', label: mt('component.legal.hub.disclosure') },
      { href: '/trust', label: mt('component.legal.hub.trust') },
    ],
  },
];

function formatDay(iso: string): string {
  // One unambiguous format sitewide, "8 Oct 2026" (S §0.3).
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`));
}

export function LegalHubNav({ current }: { current: string }) {
  return (
    <nav aria-label={mt('component.legal.hubNav')} className="mk-legal-nav">
      {HUB.map((group) => (
        <div key={group.title} className="mk-legal-nav__group">
          <p className="mk-legal-nav__title">{group.title}</p>
          <ul>
            {group.links.map((l) => (
              <li key={l.href}>
                <a
                  href={l.href}
                  className="mk-legal-nav__link"
                  aria-current={l.href === current ? 'page' : undefined}
                >
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function DraftNotice() {
  return (
    <Banner tone="notice" title={mt('component.legal.draftTitle')} className="mk-draft">
      <p>{mt('component.legal.draftBody')}</p>
    </Banner>
  );
}

export function EntityDetails() {
  return (
    <dl className="mk-dl mk-dl--compact">
      <div className="mk-dl__row">
        <dt>{mt('component.legal.companyNumber')}</dt>
        <dd>{mt('component.legal.toBeAdded')}</dd>
      </div>
      <div className="mk-dl__row">
        <dt>{mt('component.legal.registeredOffice')}</dt>
        <dd>{mt('component.legal.toBeAdded')}</dd>
      </div>
    </dl>
  );
}

export function LegalDocumentView({
  doc,
  before,
  after,
  audience = 'practitioners',
  pageId,
  framing = 'legal',
}: {
  doc: LegalDocument;
  /** M-12 renders the S-15 source under its own page ID. */
  pageId?: string;
  /** `marketing` keeps the header CTA (M-12 is a marketing page, S §0.1 hides it on legal routes). */
  framing?: 'legal' | 'marketing';
  /** Above the sections (S-14 audience switch, S-12 return banner). */
  before?: ReactNode;
  /** After the sections (S-14 request form, S-21 report form). */
  after?: ReactNode;
  audience?: 'practitioners' | 'labs';
}) {
  return (
    <MarketingSite
      audience={audience}
      variant={framing === 'legal' ? 'legal' : 'default'}
      mood={doc.mood}
      currentHref={doc.route}
    >
      <div className="mk-legal" data-page-id={pageId ?? doc.pageId}>
        <LegalHubNav current={doc.route} />
        <article className="mk-doc" aria-labelledby="doc-title">
          <header className="mk-doc__header">
            <p className="pa-eyebrow">{mt('component.legal.eyebrow')}</p>
            <h1 className="mk-doc__title" id="doc-title">
              {doc.title}
            </h1>
            <dl className="mk-doc__meta">
              <div>
                <dt>{mt('component.legal.metaEffective')}</dt>
                <dd>{mt('component.legal.metaEffectiveDraft')}</dd>
              </div>
              <div>
                <dt>{mt('component.legal.metaUpdated')}</dt>
                <dd>
                  <time dateTime={doc.lastUpdated}>{formatDay(doc.lastUpdated)}</time>
                </dd>
              </div>
              <div>
                <dt>{mt('component.legal.metaVersion')}</dt>
                <dd>
                  {doc.versionLabel} · {mt('component.status.draft')}
                </dd>
              </div>
              <div>
                <dt>{mt('component.legal.metaAppliesTo')}</dt>
                <dd>{doc.appliesTo}</dd>
              </div>
            </dl>
          </header>
          <DraftNotice />
          <aside className="mk-plain" aria-labelledby="plain-title">
            <h2 className="mk-plain__title" id="plain-title">
              {mt('component.legal.plainTitle')}
            </h2>
            <ul className="mk-list">
              {doc.plainSummary.map((b, i) => (
                <li key={i}>
                  <T value={b} />
                </li>
              ))}
            </ul>
            <p className="mk-plain__note">{mt('component.legal.plainNote')}</p>
          </aside>
          <details className="mk-changes">
            <summary>{mt('component.legal.changesTitle')}</summary>
            <p>
              {doc.versionLabel} · <time dateTime={doc.lastUpdated}>{formatDay(doc.lastUpdated)}</time>{' '}
              · {doc.changeSummary}
            </p>
          </details>
          {before}
          <nav aria-label={mt('component.legal.contents')} className="mk-toc">
            <p className="mk-toc__title">{mt('component.legal.contents')}</p>
            <ol>
              {doc.sections.map((s, i) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="pa-link pa-link--quiet">
                    {i + 1}. {s.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
          <div className="mk-doc__body">
            {doc.sections.map((s, i) => (
              <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`} className="mk-clause">
                <h2 className="mk-clause__title" id={`${s.id}-title`}>
                  {i + 1}. {s.title}
                </h2>
                {s.plain ? (
                  <p className="mk-aside">
                    <span className="mk-aside__label">{mt('component.legal.plainAside')}: </span>
                    <T value={s.plain} />
                  </p>
                ) : null}
                <Blocks blocks={s.blocks} />
              </section>
            ))}
          </div>
          {after}
          <section className="mk-doc__contact" aria-labelledby="contact-title">
            <h2 className="mk-clause__title" id="contact-title">
              {mt('component.legal.contactTitle')}
            </h2>
            <p className="mk-p">{mt('component.legal.contactEntity')}</p>
            <EntityDetails />
            <p className="mk-p">
              {doc.contact.role}:{' '}
              <a href={`mailto:${doc.contact.email}`} className="pa-link">
                {doc.contact.email}
              </a>
            </p>
            <p className="mk-meta">{mt('component.legal.previousVersions')}</p>
          </section>
        </article>
      </div>
    </MarketingSite>
  );
}
