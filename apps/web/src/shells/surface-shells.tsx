/**
 * Surface shells for the app, workspace, lab and ops route groups, wrapping @pantheons/ui.
 *
 * Navigation lists only items whose blueprint page has a route (00_README.md page index);
 * items without an index route yet (practitioner "Engagements", lab "Projects" and "Network")
 * are left out rather than pointed at a guessed URL. No counts, Standing dots, org names or
 * roles are shown: none exist until sign-in and the modules behind them are wired.
 * The environment banner is rendered once by the root layout, so no `banner` is passed here.
 */
import type { ReactNode } from 'react';
import {
  LabShell,
  OpsShell,
  PractitionerShell,
  WorkspaceShell,
  type NavGroup,
  type NavItem,
  type OpsShellProps,
} from '@pantheons/ui';
import { t } from '@/i18n/messages';
import type { Environment } from '@/server/surface';

function mark<T extends NavItem>(items: readonly T[], currentHref: string | undefined): T[] {
  return items.map((item) => (item.href === currentHref ? { ...item, current: true } : item));
}

const practitionerNav: readonly NavItem[] = [
  { href: '/home', label: t('component.nav.home'), icon: 'home' },
  { href: '/briefs', label: t('component.nav.briefs'), icon: 'brief' },
  { href: '/pay', label: t('component.nav.pay'), icon: 'pay' },
  { href: '/record', label: t('component.nav.record'), icon: 'record' },
  { href: '/standing', label: t('component.nav.standing'), icon: 'standing' },
];

const practitionerFooter: readonly NavItem[] = [
  { href: '/help', label: t('component.nav.help'), icon: 'help' },
  { href: '/notifications', label: t('component.nav.notifications'), icon: 'bell' },
  { href: '/settings/profile', label: t('component.nav.account'), icon: 'user' },
  { href: '/settings/protected', label: t('component.nav.protected'), icon: 'lock' },
];

/** Practitioner app (E §0.1). */
export function AppSurfaceShell({
  title,
  currentHref,
  children,
}: {
  title: string;
  currentHref?: string;
  children: ReactNode;
}) {
  const nav = mark(practitionerNav, currentHref);
  return (
    <PractitionerShell
      nav={nav}
      railFooter={mark(practitionerFooter, currentHref)}
      mobileTabs={nav}
      mobileTitle={title}
      homeHref="/home"
    >
      {children}
    </PractitionerShell>
  );
}

/** Brief workspace (W §0.2). */
export function WorkspaceSurfaceShell({
  title,
  briefRef,
  children,
}: {
  title: string;
  /** The brief's own reference. Omitted when the brief did not resolve: the route param is a UUID, not a ref. */
  briefRef?: string;
  children: ReactNode;
}) {
  return (
    <WorkspaceShell
      back={{ href: '/home', label: t('component.nav.backHome') }}
      title={title}
      {...(briefRef ? { briefRef } : {})}
      verdictRail={null}
    >
      {children}
    </WorkspaceShell>
  );
}

const labNav: readonly NavGroup[] = [
  { items: [{ href: '/', label: t('component.nav.home'), icon: 'home' }] },
  { items: [{ href: '/billing', label: t('component.nav.billing'), icon: 'pay' }] },
  {
    label: t('component.nav.trust'),
    items: [
      { href: '/security', label: t('component.nav.security'), icon: 'lock' },
      { href: '/audit', label: t('component.nav.auditLog'), icon: 'clock' },
    ],
  },
  {
    items: [
      { href: '/support', label: t('component.nav.support'), icon: 'help' },
      { href: '/settings/members', label: t('component.nav.settings'), icon: 'settings' },
    ],
  },
];

/** Lab portal (L §0.2). */
export function LabSurfaceShell({
  title,
  currentHref,
  children,
}: {
  title: string;
  currentHref?: string;
  children: ReactNode;
}) {
  return (
    <LabShell
      org={<span className="pa-wordmark">{t('component.surfaceChooser.labs')}</span>}
      nav={labNav.map((g) => ({ ...g, items: mark(g.items, currentHref) }))}
      breadcrumbs={[{ label: title }]}
    >
      {children}
    </LabShell>
  );
}

const opsNav: readonly NavGroup[] = [
  { label: t('component.nav.queues'), items: [{ href: '/', label: t('component.nav.overview'), icon: 'inbox' }] },
  { label: t('component.nav.vetting'), items: [{ href: '/vetting', label: t('component.nav.applications'), icon: 'user' }] },
  { label: t('component.nav.projects'), items: [{ href: '/projects', label: t('component.nav.projects'), icon: 'folder' }] },
  { label: t('component.nav.qa'), items: [{ href: '/qa', label: t('component.nav.qa'), icon: 'check' }] },
  { label: t('component.nav.pay'), items: [{ href: '/pay/runs', label: t('component.nav.payRuns'), icon: 'pay' }] },
  {
    label: t('component.nav.trustSafety'),
    items: [
      { href: '/trust-safety', label: t('component.nav.cases'), icon: 'alert' },
      { href: '/floor/moderation', label: t('component.nav.moderation'), icon: 'alert' },
      { href: '/welfare', label: t('component.nav.welfare'), icon: 'standing' },
    ],
  },
  { label: t('component.nav.appeals'), items: [{ href: '/appeals', label: t('component.nav.reviews'), icon: 'standing' }] },
  { label: t('component.nav.governance'), items: [{ href: '/commitments', label: t('component.nav.commitments'), icon: 'seal' }] },
];

const OPS_ENVIRONMENT: Record<Environment, OpsShellProps['environment']> = {
  local: 'local',
  ci: 'local',
  preview: 'preview',
  staging: 'staging',
  production: 'production',
};

/** Ops console (A §0.1). */
export function OpsSurfaceShell({
  environment,
  currentHref,
  children,
}: {
  environment: Environment;
  currentHref?: string;
  children: ReactNode;
}) {
  return (
    <OpsShell
      nav={opsNav.map((g) => ({ ...g, items: mark(g.items, currentHref) }))}
      roleChip={t('component.shell.noRole')}
      environment={OPS_ENVIRONMENT[environment]}
    >
      {children}
    </OpsShell>
  );
}
