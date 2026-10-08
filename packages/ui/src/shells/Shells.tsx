import type { ElementType, ReactNode } from 'react';
import { Icon, type IconName } from '../icons/Icon';
import { cx } from '../internal/cx';
import { msg } from '../messages';
import { Breadcrumbs, type Crumb } from '../components/Breadcrumbs';
import { StandingBadge, type StandingStatus } from '../product/StandingBadge';

export type NavItem = {
  href: string;
  label: string;
  icon?: IconName;
  current?: boolean;
  /** Small count (queue sizes in ops). */
  count?: number;
  /** Breach count shown in `restricted` when > 0 (ops). */
  breaches?: number;
  /** Standing status dot (the practitioner rail's Standing item). */
  standing?: StandingStatus;
};

export type NavGroup = { label?: string; items: readonly NavItem[] };

type ThemeProp = { theme?: 'light' | 'dark' };

function SkipLink({ label }: { label?: string }) {
  return (
    <a className="pa-skip-link" href="#main">
      {label ?? msg('component.shell.skip')}
    </a>
  );
}

function NavLink({
  item,
  A,
  variant,
}: {
  item: NavItem;
  A: ElementType;
  variant: 'rail' | 'list' | 'tab' | 'top';
}) {
  return (
    <A
      href={item.href}
      className={cx('pa-nav-link', `pa-nav-link--${variant}`)}
      aria-current={item.current ? 'page' : undefined}
    >
      {item.icon ? (
        <span className="pa-nav-link__icon">
          <Icon name={item.icon} size={variant === 'list' || variant === 'top' ? 20 : 24} />
          {item.standing ? (
            <StandingBadge status={item.standing} variant="dot" className="pa-nav-link__dot" />
          ) : null}
        </span>
      ) : null}
      <span className="pa-nav-link__label">{item.label}</span>
      {item.count !== undefined ? <span className="pa-nav-link__count">{item.count}</span> : null}
      {item.breaches ? (
        <span className="pa-nav-link__breach">
          {item.breaches}
          <span className="pa-visually-hidden"> breached</span>
        </span>
      ) : null}
    </A>
  );
}

function Wordmark({ href, children, A }: { href: string; children?: ReactNode; A: ElementType }) {
  return (
    <A href={href} className="pa-wordmark">
      {children ?? 'Pantheons AI'}
    </A>
  );
}

/* Marketing -------------------------------------------------------------------------------- */

export type MarketingShellProps = ThemeProp & {
  audience: 'practitioners' | 'labs';
  audienceHrefs: { practitioners: string; labs: string };
  nav: readonly NavItem[];
  /** The one solid action for this audience ("Join a panel", "Scope a project", "Apply"). */
  cta: { href: string; label: string };
  signIn: { href: string; label: string };
  homeHref?: string;
  wordmark?: ReactNode;
  /** Environment banner and similar strips above the header. */
  banner?: ReactNode;
  footer?: ReactNode;
  linkAs?: ElementType;
  children: ReactNode;
};

/** Public site chrome (M §0.1): 64px solid header, audience fork, one CTA, full footer. */
export function MarketingShell({
  audience,
  audienceHrefs,
  nav,
  cta,
  signIn,
  homeHref = '/',
  wordmark,
  banner,
  footer,
  linkAs,
  theme,
  children,
}: MarketingShellProps) {
  const A: ElementType = linkAs ?? 'a';
  const fork = (
    <nav aria-label="Audience" className="pa-fork">
      <A
        href={audienceHrefs.practitioners}
        className="pa-fork__seg"
        aria-current={audience === 'practitioners' ? 'true' : undefined}
      >
        Practitioners
      </A>
      <A
        href={audienceHrefs.labs}
        className="pa-fork__seg"
        aria-current={audience === 'labs' ? 'true' : undefined}
      >
        AI labs
      </A>
    </nav>
  );
  return (
    <div className="pa-shell pa-mshell" data-theme={theme}>
      <SkipLink />
      {banner}
      <header className="pa-mshell__header">
        <div className="pa-mshell__bar">
          <Wordmark href={homeHref} A={A}>
            {wordmark}
          </Wordmark>
          <div className="pa-mshell__fork">{fork}</div>
          <nav aria-label="Main" className="pa-mshell__nav">
            <ul>
              {nav.map((item) => (
                <li key={`${item.href}-${item.label}`}>
                  <NavLink item={item} A={A} variant="top" />
                </li>
              ))}
            </ul>
          </nav>
          <div className="pa-mshell__actions">
            <A href={signIn.href} className="pa-link pa-link--quiet pa-mshell__signin">
              {signIn.label}
            </A>
            <A href={cta.href} className="pa-button pa-button--primary pa-button--md">
              <span className="pa-button__label">{cta.label}</span>
            </A>
          </div>
          <details className="pa-mshell__menu">
            <summary className="pa-mshell__menu-button">
              <Icon name="menu" size={24} />
              <span>{msg('component.shell.menu')}</span>
            </summary>
            <div className="pa-mshell__sheet">
              {fork}
              <ul>
                {nav.map((item) => (
                  <li key={`${item.href}-${item.label}`}>
                    <NavLink item={item} A={A} variant="list" />
                  </li>
                ))}
              </ul>
              <A href={signIn.href} className="pa-link">
                {signIn.label}
              </A>
            </div>
          </details>
        </div>
      </header>
      <main id="main" className="pa-mshell__main">
        {children}
      </main>
      {footer}
    </div>
  );
}

export type FooterColumn = { title: string; links: readonly { href: string; label: string }[] };

/** Marketing footer: Ledger strip slot, four columns, single legal row. No oversized wordmark. */
export function MarketingFooter({
  columns,
  ledgerStrip,
  legal,
  entityLine,
  linkAs,
}: {
  columns: readonly FooterColumn[];
  ledgerStrip?: ReactNode;
  legal: readonly { href: string; label: string }[];
  /** "© 2026 · registered entity name": one name everywhere. */
  entityLine: ReactNode;
  linkAs?: ElementType;
}) {
  const A: ElementType = linkAs ?? 'a';
  return (
    <footer className="pa-mfooter">
      {ledgerStrip ? <div className="pa-mfooter__ledger">{ledgerStrip}</div> : null}
      <div className="pa-mfooter__columns">
        {columns.map((c) => (
          <nav key={c.title} aria-label={c.title} className="pa-mfooter__col">
            <p className="pa-mfooter__title">{c.title}</p>
            <ul>
              {c.links.map((l) => (
                <li key={l.href}>
                  <A href={l.href} className="pa-link pa-link--quiet">
                    {l.label}
                  </A>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="pa-mfooter__legal">
        <ul>
          {legal.map((l) => (
            <li key={l.href}>
              <A href={l.href} className="pa-link pa-link--quiet">
                {l.label}
              </A>
            </li>
          ))}
        </ul>
        <p>{entityLine}</p>
      </div>
    </footer>
  );
}

/* Practitioner app ------------------------------------------------------------------------- */

export type PractitionerShellProps = ThemeProp & {
  /** Rail: Home · Briefs · Engagements · Pay · Record · Standing. */
  nav: readonly NavItem[];
  /** Pinned to the rail bottom: Help · Notifications · account. */
  railFooter: readonly NavItem[];
  /** Mobile 5-tab bar. */
  mobileTabs: readonly NavItem[];
  /** Mobile top bar: page title and the Standing pill (never more than one tap away). */
  mobileTitle: string;
  standing?: StandingStatus;
  homeHref?: string;
  banner?: ReactNode;
  linkAs?: ElementType;
  children: ReactNode;
};

/** Practitioner app shell (E §0.1): 72px left rail on desktop, top bar + 5-tab bar on mobile. */
export function PractitionerShell({
  nav,
  railFooter,
  mobileTabs,
  mobileTitle,
  standing,
  homeHref = '/',
  banner,
  linkAs,
  theme,
  children,
}: PractitionerShellProps) {
  const A: ElementType = linkAs ?? 'a';
  return (
    <div className="pa-shell pa-pshell" data-theme={theme}>
      <SkipLink />
      {banner}
      <div className="pa-pshell__frame">
        <nav aria-label="App" className="pa-pshell__rail">
          <A href={homeHref} className="pa-pshell__logo" aria-label="Pantheons AI home">
            <span aria-hidden="true">P</span>
          </A>
          <ul className="pa-pshell__rail-main">
            {nav.map((item) => (
              <li key={`${item.href}-${item.label}`}>
                <NavLink item={item} A={A} variant="rail" />
              </li>
            ))}
          </ul>
          <ul className="pa-pshell__rail-foot">
            {railFooter.map((item) => (
              <li key={`${item.href}-${item.label}`}>
                <NavLink item={item} A={A} variant="rail" />
              </li>
            ))}
          </ul>
        </nav>
        <header className="pa-pshell__topbar">
          <A
            href={homeHref}
            className="pa-pshell__logo pa-pshell__logo--small"
            aria-label="Pantheons AI home"
          >
            <span aria-hidden="true">P</span>
          </A>
          <p className="pa-pshell__title">{mobileTitle}</p>
          {standing ? <StandingBadge status={standing} /> : null}
        </header>
        <main id="main" className="pa-pshell__main">
          {children}
        </main>
      </div>
      <nav aria-label="App tabs" className="pa-pshell__tabs">
        <ul>
          {mobileTabs.map((item) => (
            <li key={`${item.href}-${item.label}`}>
              <NavLink item={item} A={A} variant="tab" />
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

/** App page header: breadcrumb → serif H1 (30) → one-line lede, with one right-aligned primary action. */
export function PageHeader({
  title,
  lede,
  breadcrumbs,
  action,
  eyebrow,
  linkAs,
}: {
  title: ReactNode;
  lede?: ReactNode;
  breadcrumbs?: readonly Crumb[];
  action?: ReactNode;
  eyebrow?: ReactNode;
  linkAs?: ElementType;
}) {
  return (
    <div className="pa-page-header">
      {breadcrumbs ? <Breadcrumbs items={breadcrumbs} {...(linkAs ? { linkAs } : {})} /> : null}
      <div className="pa-page-header__row">
        <div>
          {eyebrow ? <p className="pa-eyebrow">{eyebrow}</p> : null}
          <h1 className="pa-h1">{title}</h1>
          {lede ? <p className="pa-page-header__lede">{lede}</p> : null}
        </div>
        {action ? <div className="pa-page-header__action">{action}</div> : null}
      </div>
    </div>
  );
}

/* Workspace -------------------------------------------------------------------------------- */

export type WorkspaceShellProps = ThemeProp & {
  back: { href: string; label: string };
  /** Engagement name. */
  title: ReactNode;
  /** Brief ID in mono, e.g. BR-48213. */
  briefRef: string;
  /** "Brief 14 · about 26 left this week": omit when unknown, never a fake count. */
  position?: ReactNode;
  /** Brief type, Standard version and rate/estimate chips. */
  chips?: ReactNode;
  workLog?: ReactNode;
  autosave?: ReactNode;
  /** Shortcuts, Report a problem, Skip brief, Submit. */
  actions?: ReactNode;
  /** Optional band above the header (disclosed client proctoring, W §0.4). */
  band?: ReactNode;
  verdictRail: ReactNode;
  standards?: ReactNode;
  banner?: ReactNode;
  linkAs?: ElementType;
  children: ReactNode;
};

/** Brief workspace (W §0.2): focus mode, header bar, verdict rail · content · Standards panel. */
export function WorkspaceShell({
  back,
  title,
  briefRef,
  position,
  chips,
  workLog,
  autosave,
  actions,
  band,
  verdictRail,
  standards,
  banner,
  linkAs,
  theme,
  children,
}: WorkspaceShellProps) {
  const A: ElementType = linkAs ?? 'a';
  return (
    <div className="pa-shell pa-wshell" data-theme={theme}>
      <SkipLink />
      {banner}
      {band}
      <header className="pa-wshell__header">
        <A href={back.href} className="pa-wshell__back">
          <Icon name="arrow-left" size={20} />
          <span className="pa-visually-hidden">{back.label}</span>
        </A>
        <div className="pa-wshell__identity">
          <p className="pa-wshell__title">{title}</p>
          <p className="pa-wshell__sub">
            <code className="pa-mono">{briefRef}</code>
            {position ? <span> · {position}</span> : null}
          </p>
        </div>
        {chips ? <div className="pa-wshell__chips">{chips}</div> : null}
        {workLog ? <div className="pa-wshell__worklog">{workLog}</div> : null}
        {autosave ? (
          <p className="pa-wshell__autosave" aria-live="polite">
            {autosave}
          </p>
        ) : null}
        {actions ? <div className="pa-wshell__actions">{actions}</div> : null}
      </header>
      <div className={cx('pa-wshell__grid', !standards && 'pa-wshell__grid--no-standards')}>
        <nav aria-label="Questions" className="pa-wshell__rail">
          {verdictRail}
        </nav>
        <main id="main" className="pa-wshell__content">
          {children}
        </main>
        {standards ? (
          <aside aria-label="Standard" className="pa-wshell__standards">
            {standards}
          </aside>
        ) : null}
      </div>
    </div>
  );
}

/* Lab portal ------------------------------------------------------------------------------- */

export type LabShellProps = ThemeProp & {
  org: ReactNode;
  nav: readonly NavGroup[];
  breadcrumbs: readonly Crumb[];
  headerActions?: ReactNode;
  /** Ambient P6 line (gated by C16 in the app). */
  footerLine?: ReactNode;
  homeHref?: string;
  banner?: ReactNode;
  linkAs?: ElementType;
  children: ReactNode;
};

/** Lab portal (L §0.2): dark "lab" mood by default, 240px left nav, 56px global header. */
export function LabShell({
  org,
  nav,
  breadcrumbs,
  headerActions,
  footerLine,
  banner,
  linkAs,
  theme = 'dark',
  children,
}: LabShellProps) {
  const A: ElementType = linkAs ?? 'a';
  return (
    <div className="pa-shell pa-sideshell pa-lshell" data-theme={theme}>
      <SkipLink />
      {banner}
      <div className="pa-sideshell__frame">
        <nav aria-label="Portal" className="pa-sideshell__nav">
          <div className="pa-sideshell__org">{org}</div>
          {nav.map((group, gi) => (
            <div key={gi} className="pa-sideshell__group">
              {group.label ? <p className="pa-sideshell__group-label">{group.label}</p> : null}
              <ul>
                {group.items.map((item) => (
                  <li key={`${item.href}-${item.label}`}>
                    <NavLink item={item} A={A} variant="list" />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="pa-sideshell__body">
          <header className="pa-sideshell__header">
            <Breadcrumbs items={breadcrumbs} {...(linkAs ? { linkAs } : {})} />
            {headerActions ? (
              <div className="pa-sideshell__header-actions">{headerActions}</div>
            ) : null}
          </header>
          <main id="main" className="pa-sideshell__main">
            {children}
          </main>
          {footerLine ? <footer className="pa-sideshell__footer">{footerLine}</footer> : null}
        </div>
      </div>
    </div>
  );
}

/* Ops console ------------------------------------------------------------------------------ */

export type OpsShellProps = ThemeProp & {
  nav: readonly NavGroup[];
  /** "Acting as: Vetting reviewer · Medicine". */
  roleChip: ReactNode;
  environment: 'production' | 'staging' | 'preview' | 'local';
  search?: ReactNode;
  headerActions?: ReactNode;
  banner?: ReactNode;
  linkAs?: ElementType;
  children: ReactNode;
};

const envLabel: Record<OpsShellProps['environment'], string> = {
  production: 'Production',
  staging: 'Staging',
  preview: 'Preview',
  local: 'Local',
};

/** Ops console (A §0.1): paper mood, compact density, queue-first nav with counts and breaches. */
export function OpsShell({
  nav,
  roleChip,
  environment,
  search,
  headerActions,
  banner,
  linkAs,
  theme,
  children,
}: OpsShellProps) {
  const A: ElementType = linkAs ?? 'a';
  return (
    <div className="pa-shell pa-sideshell pa-oshell pa-density-compact" data-theme={theme}>
      <SkipLink />
      {banner}
      <div className="pa-sideshell__frame">
        <nav aria-label="Console" className="pa-sideshell__nav">
          <div className="pa-sideshell__org">
            <span className="pa-wordmark">Pantheons AI</span> <span className="pa-meta">Ops</span>
          </div>
          {nav.map((group, gi) => (
            <div key={gi} className="pa-sideshell__group">
              {group.label ? <p className="pa-sideshell__group-label">{group.label}</p> : null}
              <ul>
                {group.items.map((item) => (
                  <li key={`${item.href}-${item.label}`}>
                    <NavLink item={item} A={A} variant="list" />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="pa-sideshell__body">
          <header className="pa-sideshell__header">
            {search ? <div className="pa-oshell__search">{search}</div> : null}
            <span className="pa-chip pa-chip--neutral">{roleChip}</span>
            <span
              className={cx(
                'pa-chip',
                environment === 'production' ? 'pa-chip--restricted' : 'pa-chip--notice',
              )}
            >
              <Icon name="flag" size={16} />
              {envLabel[environment]}
            </span>
            {headerActions ? (
              <div className="pa-sideshell__header-actions">{headerActions}</div>
            ) : null}
          </header>
          <main id="main" className="pa-sideshell__main">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
