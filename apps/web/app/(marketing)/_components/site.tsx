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
import { mt } from '../_lib/messages';
import { SIGN_IN_PATH, appOrigin } from '../_lib/origin';
import { CopyGate } from './text';

export type Audience = 'practitioners' | 'labs';

const practitionerNav: readonly NavItem[] = [
  { href: '/briefs', label: mt('component.mshell.nav.briefs') },
  { href: '/how-it-works', label: mt('component.mshell.nav.how') },
  { href: '/good-standing', label: mt('component.mshell.nav.standing') },
  { href: '/pay', label: mt('component.mshell.nav.pay') },
  { href: '/#open-ledger', label: mt('component.mshell.nav.ledger') },
  { href: '/help/practitioners', label: mt('component.mshell.nav.help') },
];

const labNav: readonly NavItem[] = [
  { href: '/labs/evaluations', label: mt('component.mshell.nav.evaluations') },
  { href: '/labs/expert-data', label: mt('component.mshell.nav.expertData') },
  { href: '/labs/quality', label: mt('component.mshell.nav.quality') },
  { href: '/trust', label: mt('component.mshell.nav.trust') },
  { href: '/labs/network', label: mt('component.mshell.nav.network') },
  { href: '/labs/independence', label: mt('component.mshell.nav.independence') },
];

const footerColumns: readonly FooterColumn[] = [
  {
    title: mt('component.mfooter.col.practitioners'),
    links: [
      { href: '/briefs', label: mt('component.mfooter.link.briefs') },
      { href: '/how-it-works', label: mt('component.mfooter.link.how') },
      { href: '/good-standing', label: mt('component.mfooter.link.standing') },
      { href: '/pay', label: mt('component.mfooter.link.pay') },
      { href: '/work-log-policy', label: mt('component.mfooter.link.workLog') },
      { href: '/agreement', label: mt('component.mfooter.link.agreement') },
      { href: '/eligibility', label: mt('component.mfooter.link.eligibility') },
      { href: '/help/practitioners', label: mt('component.mfooter.link.help') },
    ],
  },
  {
    title: mt('component.mfooter.col.labs'),
    links: [
      { href: '/labs', label: mt('component.mfooter.link.labs') },
      { href: '/labs/evaluations', label: mt('component.mfooter.link.evaluations') },
      { href: '/labs/expert-data', label: mt('component.mfooter.link.expertData') },
      { href: '/labs/quality', label: mt('component.mfooter.link.quality') },
      { href: '/trust', label: mt('component.mfooter.link.trust') },
      { href: '/labs/network', label: mt('component.mfooter.link.network') },
      { href: '/labs/independence', label: mt('component.mfooter.link.independence') },
      { href: '/labs/scope', label: mt('component.mfooter.link.scope') },
    ],
  },
  {
    title: mt('component.mfooter.col.ledger'),
    links: [{ href: '/#open-ledger', label: mt('component.mfooter.link.ledger') }],
  },
  {
    title: mt('component.mfooter.col.company'),
    links: [
      { href: '/about', label: mt('component.mfooter.link.about') },
      { href: '/security/disclosure', label: mt('component.mfooter.link.disclosure') },
      { href: '/legal/terms', label: mt('component.mfooter.link.legal') },
    ],
  },
];

const legalRow = [
  { href: '/legal/terms', label: mt('component.mfooter.legal.terms') },
  { href: '/legal/privacy', label: mt('component.mfooter.legal.privacy') },
  { href: '/legal/practitioner-agreement', label: mt('component.mfooter.legal.agreement') },
  { href: '/legal/client-terms', label: mt('component.mfooter.legal.clientTerms') },
  { href: '/legal/cookies', label: mt('component.mfooter.legal.cookies') },
  { href: '/legal/subprocessors', label: mt('component.mfooter.legal.subprocessors') },
] as const;

/** Footer Ledger strip, pre-live until the first quarterly publication (C6). */
function LedgerStrip() {
  return (
    <div className="mk-ledger-strip">
      <p className="mk-ledger-strip__title">{mt('component.mfooter.ledgerTitle')}</p>
      <p className="mk-ledger-strip__body">
        <CopyGate
          value={{
            gate: ['C6'],
            key: 'M-01.footer.ledger-strip',
            live: mt('component.mfooter.ledger.live'),
            prelive: mt('component.mfooter.ledger.prelive'),
          }}
        />{' '}
        <a href="/#open-ledger" className="pa-link pa-link--arrow">
          {mt('component.mfooter.ledgerLink')} <span aria-hidden="true">→</span>
        </a>
      </p>
    </div>
  );
}

function Deflection() {
  return (
    <p className="mk-deflection">
      {mt('component.mshell.deflection')}{' '}
      <a href="/practitioners" className="pa-link pa-link--arrow">
        {mt('component.mshell.deflectionLink')} <span aria-hidden="true">→</span>
      </a>
    </p>
  );
}

function withCurrent(items: readonly NavItem[], currentHref: string | undefined): NavItem[] {
  return items.map((item) => (item.href === currentHref ? { ...item, current: true } : item));
}

export type MarketingSiteProps = {
  audience: Audience;
  /** Dark "lab" mood (M §0.3: lab-side pages except forms). */
  mood?: 'paper' | 'lab';
  /** `legal`: the header CTA is hidden on legal routes (S §0.1 document shell). */
  variant?: 'default' | 'legal';
  currentHref?: string;
  /** Overrides the header CTA (M-05 "Apply"). */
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
  const nav = withCurrent(audience === 'labs' ? labNav : practitionerNav, currentHref);
  const defaultCta =
    audience === 'labs'
      ? { href: '/labs/scope', label: mt('component.mshell.cta.labs') }
      : { href: '/briefs', label: mt('component.mshell.cta.practitioners') };
  return (
    <div className={`mk-site mk-site--${variant} mk-site--${mood}`}>
      <MarketingShell
        audience={audience}
        audienceHrefs={{ practitioners: '/practitioners', labs: '/labs' }}
        nav={nav}
        cta={cta ?? defaultCta}
        signIn={{ href: `${app}${SIGN_IN_PATH}`, label: mt('component.mshell.signIn') }}
        theme={mood === 'lab' ? 'dark' : 'light'}
        footer={
          <MarketingFooter
            ledgerStrip={
              <>
                {audience === 'labs' ? <Deflection /> : null}
                <LedgerStrip />
              </>
            }
            columns={footerColumns}
            legal={legalRow}
            entityLine={mt('component.mfooter.entity', { year: new Date().getUTCFullYear() })}
          />
        }
      >
        {children}
      </MarketingShell>
    </div>
  );
}
