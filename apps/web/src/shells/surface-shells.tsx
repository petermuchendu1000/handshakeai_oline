/**
 * Surface shells for the app, workspace, lab and ops route groups, wrapping @pantheons/ui.
 *
 * Navigation lists only items whose blueprint page has a route (00_README.md page index);
 * items without an index route yet (practitioner "Engagements", lab "Projects" and "Network")
 * are left out rather than pointed at a guessed URL. No counts, Standing dots or org names are shown: none
 * exist until the modules behind them are wired. The ops header chip is wired: it reads the roles the
 * session actually holds (see `opsRoleChip`).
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
import { GetRolesMatrix } from '@pantheons/contracts/iam';
import { t } from '@/i18n/messages';
import { currentActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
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
      { href: '/settings/api', label: t('component.nav.apiKeys'), icon: 'lock' },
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
  {
    label: t('component.nav.support'),
    items: [
      { href: '/support', label: t('component.nav.cases'), icon: 'help' },
      { href: '/privacy-requests', label: t('component.nav.privacyRequests'), icon: 'lock' },
    ],
  },
  {
    label: t('component.nav.governance'),
    items: [
      { href: '/commitments', label: t('component.nav.commitments'), icon: 'seal' },
      { href: '/admin/templates', label: t('component.nav.templates'), icon: 'inbox' },
    ],
  },
];

const OPS_ENVIRONMENT: Record<Environment, OpsShellProps['environment']> = {
  local: 'local',
  ci: 'local',
  preview: 'preview',
  staging: 'staging',
  production: 'production',
};

/**
 * The header chip, from the session's own roles (10 §4.3, §5.2). It used to be the constant
 * "No role selected", which was wrong twice over: there is no role picker to select from, and a staff member
 * working a queue they are authorised for was being told they held nothing. On a console where every
 * consequential action is recorded against a named human, that is exactly the wrong thing to be unsure of.
 *
 * So the chip states what the session actually carries, and says when the roles cannot be exercised yet:
 * staff permissions never apply below aal2 (I-10-05), so roles plus `aal1` reads as "two-step sign-in
 * needed" rather than as working access. Display names come from the seeded role catalogue, never from
 * hand-written labels, and an unknown code falls back to the code itself instead of to a guess.
 */
async function opsRoleChip(): Promise<string> {
  const resolved = await currentActor();
  if (resolved.status !== 'active') return t('component.shell.notSignedIn');
  const { view } = resolved;
  if (view.kind !== 'staff' || view.staffRoles.length === 0) return t('component.shell.noRoleHeld');
  const matrix = await runQuery(GetRolesMatrix, resolved.actor, { actorKind: 'staff' });
  const nameOf = (code: string) => (matrix.ok ? (matrix.value.roles.find((r) => r.roleCode === code)?.roleName ?? code) : code);
  const roles = view.staffRoles.map(nameOf).join(' · ');
  return view.aal === 'aal2' ? t('component.shell.actingAs', { roles }) : t('component.shell.actingAsNeedsMfa', { roles });
}

/** Ops console (A §0.1). */
export async function OpsSurfaceShell({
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
      roleChip={await opsRoleChip()}
      environment={OPS_ENVIRONMENT[environment]}
    >
      {children}
    </OpsShell>
  );
}
