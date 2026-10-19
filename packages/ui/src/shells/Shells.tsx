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

type LinkSpec = { href: string; label: string };

type MarketingShellCommon = ThemeProp & {
  homeHref?: string;
  wordmark?: ReactNode;
  /** Skip link text; defaults to the shared "Skip to content". */
  skipLabel?: string;
  /** Environment banner and similar strips above the header. */
  banner?: ReactNode;
  /** Extra class names on the shell root (page-level layout hooks). */
  className?: string;
  linkAs?: ElementType;
  children: ReactNode;
};

export type MarketingShellDefaultProps = MarketingShellCommon & {
  variant?: 'default';
  audience: 'practitioners' | 'labs';
  audienceHrefs: { practitioners: string; labs: string };
  nav: readonly NavItem[];
  /**
   * The one solid action for this audience ("Join a panel", "Scope a project", "Apply").
   * Omit it to show no header action (legal document routes, S §0.1).
   */
  cta?: LinkSpec;
  signIn: LinkSpec;
  footer?: ReactNode;
};

/**
 * Focus mode (M §0.1, M-43 lead forms): wordmark and Back only, no navigation, fork, sign-in
 * or footer columns; a minimal legal row closes the page.
 */
export type MarketingShellFocusProps = MarketingShellCommon & {
  variant: 'focus';
  /** "Back" link beside the wordmark; omit for pages with no previous step (error states). */
  back?: LinkSpec;
  /** Minimal legal row; omit for none. */
  legal?: readonly LinkSpec[];
  /** "© 2026 · registered entity name", shown in the legal row. */
  entityLine?: ReactNode;
};

export type MarketingShellProps = MarketingShellDefaultProps | MarketingShellFocusProps;

/**
 * Public site chrome (M §0.1): 64px solid header, audience fork, at most one CTA, full footer.
 * `variant="focus"` is the reduced chrome for lead forms.
 */
export function MarketingShell(props: MarketingShellProps) {
  const { homeHref = '/', wordmark, skipLabel, banner, className, linkAs, theme, children } = props;
  const A: ElementType = linkAs ?? 'a';
  const root = cx(
    'pa-shell',
    'pa-mshell',
    props.variant === 'focus' && 'pa-mshell--focus',
    className,
  );

  if (props.variant === 'focus') {
    const { back, legal, entityLine } = props;
    return (
      <div className={root} data-theme={theme}>
        <SkipLink {...(skipLabel ? { label: skipLabel } : {})} />
        {banner}
        <header className="pa-mshell__header">
          <div className="pa-mshell__bar">
            <Wordmark href={homeHref} A={A}>
              {wordmark}
            </Wordmark>
            {back ? (
              <A href={back.href} className="pa-link pa-link--arrow pa-mshell__back">
                <Icon name="arrow-left" size={16} />
                <span>{back.label}</span>
              </A>
            ) : null}
          </div>
        </header>
        <main id="main" className="pa-mshell__main">
          {children}
        </main>
        {(legal && legal.length > 0) || entityLine ? (
          <footer className="pa-mshell__focus-legal">
            <div className="pa-mfooter__legal">
              {legal && legal.length > 0 ? (
                <ul>
                  {legal.map((l) => (
                    <li key={l.href}>
                      <A href={l.href} className="pa-link pa-link--quiet">
                        {l.label}
                      </A>
                    </li>
                  ))}
                </ul>
              ) : null}
              {entityLine ? <p>{entityLine}</p> : null}
            </div>
          </footer>
        ) : null}
      </div>
    );
  }

  const { audience, audienceHrefs, nav, cta, signIn, footer } = props;
  const fork = (
    <nav aria-label="Audience" className="pa-fork">
      <A
        href={audienceHrefs.practitioners}
        className="pa-fork__seg"
        data-fork="practitioners"
        aria-current={audience === 'practitioners' ? 'true' : undefined}
      >
        Practitioners
      </A>
      <A
        href={audienceHrefs.labs}
        className="pa-fork__seg"
        data-fork="labs"
        aria-current={audience === 'labs' ? 'true' : undefined}
      >
        AI labs
      </A>
    </nav>
  );
  return (
    <div className={root} data-theme={theme}>
      <SkipLink {...(skipLabel ? { label: skipLabel } : {})} />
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
            {cta ? (
              <A href={cta.href} className="pa-button pa-button--primary pa-button--md">
                <span className="pa-button__label">{cta.label}</span>
              </A>
            ) : null}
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

export type FooterColumn = { title: string; links: readonly LinkSpec[] };

function FooterLinks({ links, A }: { links: readonly LinkSpec[]; A: ElementType }) {
  return (
    <ul>
      {links.map((l) => (
        <li key={l.href}>
          <A href={l.href} className="pa-link pa-link--quiet">
            {l.label}
          </A>
        </li>
      ))}
    </ul>
  );
}

/**
 * Marketing footer: Ledger strip slot, columns, single legal row. No oversized wordmark.
 * Below 768px the columns become an accordion of native `<details>` (one per column, closed by
 * default), so it works without JavaScript; at 768px and up the columns show as navigation
 * landmarks. Only one of the two is displayed at a time, so assistive technology meets one.
 */
export function MarketingFooter({
  columns,
  ledgerStrip,
  legal,
  entityLine,
  sectionsLabel,
  linkAs,
}: {
  columns: readonly FooterColumn[];
  ledgerStrip?: ReactNode;
  legal: readonly LinkSpec[];
  /** "© 2026 · registered entity name": one name everywhere. */
  entityLine: ReactNode;
  /** Accessible name of the mobile accordion's navigation; defaults to "Site sections". */
  sectionsLabel?: string;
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
            <FooterLinks links={c.links} A={A} />
          </nav>
        ))}
      </div>
      <nav
        aria-label={sectionsLabel ?? msg('component.footer.sections')}
        className="pa-mfooter__accordion"
      >
        {columns.map((c) => (
          <details key={c.title} className="pa-mfooter__group">
            <summary className="pa-mfooter__summary">
              <span>{c.title}</span>
              <Icon name="chevron-down" size={20} />
            </summary>
            <FooterLinks links={c.links} A={A} />
          </details>
        ))}
      </nav>
      <div className="pa-mfooter__legal">
        <FooterLinks links={legal} A={A} />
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
  /** Brief ID in mono, e.g. BR-48213: omit when the brief did not resolve, never the raw route param. */
  briefRef?: string;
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
          {/* The page's one h1: the brief workspace had no heading at all, which axe reports as
              `page-has-heading-one` and which leaves a screen-reader user with no way to orient on the
              surface they do the work in. Styling is unchanged; `.pa-wshell__title` sets the size. */}
          <h1 className="pa-wshell__title">{title}</h1>
          <p className="pa-wshell__sub">
            {briefRef ? <code className="pa-mono">{briefRef}</code> : null}
            {position ? <span>{briefRef ? ' · ' : ''}{position}</span> : null}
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
