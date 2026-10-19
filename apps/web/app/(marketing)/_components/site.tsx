/**
 * Public-site chrome (M §0.1): @pantheons/ui MarketingShell + MarketingFooter with the
 * audience fork, one CTA verb per audience, and the full footer. Every link points at a page
 * that exists; v1 pages (Ledger report, press, careers, status) are left out rather than
 * linked to a 404.
 */
import {
  MarketingFooter,
  MarketingShell,
  type FooterColumn,
  type NavItem,
} from '@pantheons/ui';
import type { ReactNode } from 'react';
import { t } from '@/i18n/messages';
import { visitorAudience } from '../_lib/audience';
import { SIGN_IN_PATH, appOrigin } from '../_lib/origin';
import { CopyGate } from './text';

export type { Audience } from '@/server/surface';
import type { Audience } from '@/server/surface';

/**
 * A page that belongs to neither side asks for `shared`: the Ledger, the legal documents everyone signs, the
 * status page, the 404. It then takes the audience of whoever is reading, which the middleware recorded when
 * they chose a front door, so a lab checking our terms keeps the lab's chrome instead of being handed the
 * practitioner's footer halfway through reading.
 */
export type PageAudience = Audience | 'shared';

/**
 * Two links, not six. A nav that lists everything makes the reader choose before they know what
 * they are choosing between, and six links wrapped to two lines on a laptop.
 *
 * Pay was the third, and it is the one the rest of the site already answers: the rate is on every
 * brief card, the brief itself says what the unit pays and what the cap is, the home page's first
 * question is whether that rate is the rate, and the Ledger publishes what people actually earned.
 * A nav link to the pay sheet on top of all that is a fourth telling of the same thing. It stays in
 * the footer, which is where a reader who wants the method goes looking.
 */
const practitionerNav: readonly NavItem[] = [
  { href: '/how-it-works', label: t('component.mshell.nav.how') },
  { href: '/ledger', label: t('component.mshell.nav.ledger') },
];

/** The same cut on the lab side: what we do, how it is measured, how your data is handled. */
const labNav: readonly NavItem[] = [
  { href: '/labs/evaluations', label: t('component.mshell.nav.evaluations') },
  { href: '/labs/quality', label: t('component.mshell.nav.quality') },
  { href: '/trust', label: t('component.mshell.nav.trust') },
];

/**
 * The footer is the audience's, not the site's.
 *
 * It used to carry both columns on every page, so a practitioner reading the pay sheet was offered client terms,
 * a data processing agreement and a subprocessor list, and a lab reading the trust centre was offered the work
 * log policy. Each audience now gets its own column, its own legal row, and one quiet link across for the person
 * who came in on the wrong side.
 *
 * The Ledger and the company stay on both, because they are the two things both audiences are meant to read.
 */
const practitionerColumn: FooterColumn = {
  title: t('component.mfooter.col.practitioners'),
  links: [
    { href: '/briefs', label: t('component.mfooter.link.briefs') },
    { href: '/how-it-works', label: t('component.mfooter.link.how') },
    { href: '/good-standing', label: t('component.mfooter.link.standing') },
    { href: '/pay', label: t('component.mfooter.link.pay') },
    { href: '/work-log-policy', label: t('component.mfooter.link.workLog') },
    { href: '/agreement', label: t('component.mfooter.link.agreement') },
    { href: '/eligibility', label: t('component.mfooter.link.eligibility') },
    { href: '/help/practitioners', label: t('component.mfooter.link.help') },
  ],
};

const labColumn: FooterColumn = {
  title: t('component.mfooter.col.labs'),
  links: [
    { href: '/labs', label: t('component.mfooter.link.labs') },
    { href: '/labs/evaluations', label: t('component.mfooter.link.evaluations') },
    { href: '/labs/expert-data', label: t('component.mfooter.link.expertData') },
    // M-36 is in the footer but not the lab nav: the service is not open, and the primary navigation is for
    // what a client team can actually ask for today.
    { href: '/labs/environments', label: t('component.mfooter.link.environments') },
    { href: '/labs/quality', label: t('component.mfooter.link.quality') },
    { href: '/trust', label: t('component.mfooter.link.trust') },
    { href: '/labs/network', label: t('component.mfooter.link.network') },
    { href: '/labs/independence', label: t('component.mfooter.link.independence') },
    { href: '/labs/scope', label: t('component.mfooter.link.scope') },
  ],
};

const ledgerColumn: FooterColumn = {
  title: t('component.mfooter.col.ledger'),
  links: [{ href: '/ledger', label: t('component.mfooter.link.ledger') }],
};

const companyColumn: FooterColumn = {
  title: t('component.mfooter.col.company'),
  links: [
    { href: '/about', label: t('component.mfooter.link.about') },
    { href: '/security/disclosure', label: t('component.mfooter.link.disclosure') },
    { href: '/legal/terms', label: t('component.mfooter.link.legal') },
    // Most of the brief photographs are CC BY, so the credit has to be somewhere a reader can reach from
    // any page. It is here rather than under each card.
    { href: '/credits', label: t('component.mfooter.link.credits') },
  ],
};

function columnsFor(audience: Audience): FooterColumn[] {
  return [audience === 'labs' ? labColumn : practitionerColumn, ledgerColumn, companyColumn];
}

/** Everyone's documents, then the ones only this audience signs. */
function legalRowFor(audience: Audience) {
  const everyone = [
    { href: '/legal/terms', label: t('component.mfooter.legal.terms') },
    { href: '/legal/privacy', label: t('component.mfooter.legal.privacy') },
    { href: '/legal/cookies', label: t('component.mfooter.legal.cookies') },
  ];
  return audience === 'labs'
    ? [
        ...everyone,
        { href: '/legal/client-terms', label: t('component.mfooter.legal.clientTerms') },
        { href: '/legal/dpa', label: t('component.mfooter.legal.dpa') },
        { href: '/legal/subprocessors', label: t('component.mfooter.legal.subprocessors') },
      ]
    : [...everyone, { href: '/legal/practitioner-agreement', label: t('component.mfooter.legal.agreement') }];
}

/** Footer Ledger strip, pre-live until the first quarterly publication (C6). */
function LedgerStrip() {
  return (
    <div className="mk-ledger-strip">
      <p className="mk-ledger-strip__title">{t('component.mfooter.ledgerTitle')}</p>
      <p className="mk-ledger-strip__body">
        <CopyGate
          value={{
            gate: ['C6'],
            key: 'M-01.footer.ledger-strip',
            live: t('component.mfooter.ledger.live'),
            prelive: t('component.mfooter.ledger.prelive'),
          }}
        />{' '}
        <a href="/ledger" className="pa-link pa-link--arrow">
          {t('component.mfooter.ledgerLink')} <span aria-hidden="true">→</span>
        </a>
      </p>
    </div>
  );
}

/**
 * The one link across. A footer that belongs to one audience still has to let the other one out, so each side
 * carries a single quiet line pointing at the other's front door. It is one line, at the bottom, and it is the
 * only place on a page where the other audience is addressed at all.
 */
function CrossLink({ audience }: { audience: Audience }) {
  const labs = audience === 'labs';
  return (
    <p className="mk-deflection">
      {t(labs ? 'component.mshell.deflection' : 'component.mshell.crossToLabs')}{' '}
      <a href={labs ? '/practitioners' : '/labs'} className="pa-link pa-link--arrow">
        {t(labs ? 'component.mshell.deflectionLink' : 'component.mshell.crossToLabsLink')}{' '}
        <span aria-hidden="true">→</span>
      </a>
    </p>
  );
}

function withCurrent(items: readonly NavItem[], currentHref: string | undefined): NavItem[] {
  return items.map((item) => (item.href === currentHref ? { ...item, current: true } : item));
}

export type MarketingSiteProps = {
  audience: PageAudience;
  /** Dark "lab" mood (M §0.3: lab-side pages except forms). */
  mood?: 'paper' | 'lab';
  /** `legal`: no header CTA on legal routes (S §0.1 document shell). */
  variant?: 'default' | 'legal';
  currentHref?: string;
  /** Overrides the header CTA (M-05 "Apply"). Ignored on legal routes. */
  cta?: { href: string; label: string };
  children: ReactNode;
};

export async function MarketingSite({
  audience,
  mood = 'paper',
  variant = 'default',
  currentHref,
  cta,
  children,
}: MarketingSiteProps) {
  const app = await appOrigin();
  const who = audience === 'shared' ? await visitorAudience() : audience;
  const nav = withCurrent(who === 'labs' ? labNav : practitionerNav, currentHref);
  const defaultCta =
    who === 'labs'
      ? { href: '/labs/scope', label: t('component.mshell.cta.labs') }
      : { href: '/briefs', label: t('component.mshell.cta.practitioners') };
  const headerCta = variant === 'legal' ? undefined : (cta ?? defaultCta);
  return (
    <MarketingShell
      className={`mk-site mk-site--${variant} mk-site--${mood}`}
      audience={who}
      audienceHrefs={{ practitioners: '/practitioners', labs: '/labs' }}
      nav={nav}
      {...(headerCta ? { cta: headerCta } : {})}
      signIn={{ href: `${app}${SIGN_IN_PATH}`, label: t('component.mshell.signIn') }}
      // Only the lab mood pins a theme. Paper pages leave the attribute off and inherit
      // `data-theme="system"` from <html>, so the reader's own light or dark setting decides.
      {...(mood === 'lab' ? ({ theme: 'dark' } as const) : {})}
      footer={
        <MarketingFooter
          ledgerStrip={
            <>
              <CrossLink audience={who} />
              <LedgerStrip />
            </>
          }
          columns={columnsFor(who)}
          legal={legalRowFor(who)}
          entityLine={t('component.mfooter.entity', { year: new Date().getUTCFullYear() })}
          sectionsLabel={t('component.mfooter.sections')}
        />
      }
    >
      {children}
    </MarketingShell>
  );
}
