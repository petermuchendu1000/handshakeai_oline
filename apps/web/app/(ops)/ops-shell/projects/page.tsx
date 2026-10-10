import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Card, EmptyState, StatusChip, PageHeader, TabNav, Table, Td, Th, formatDate } from '@pantheons/ui';
import { ListLeads, ListProjects } from '@pantheons/contracts/labs';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t, tDynamic } from '../../../(labs)/labs-shell/_labs/messages';
import { Outcome, Status, phaseLabel, type Search } from '../../../(labs)/labs-shell/_labs/parts';

/**
 * A-06 Projects list, `/projects` (ops) (13 §5.2 `labs.ListProjects`, `labs.ListLeads`). Saved-view tabs by phase
 * plus the Leads view. Projects are judged on whether practitioners are treated per their terms, so Standards in
 * grace is a first-class column; the client name is masked by RLS unless the reader is assigned (A-29).
 */
export const pageId = 'A-06';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-06.header.title') };

const VIEWS = ['live', 'scoping', 'winding_down', 'complete', 'leads'] as const;
type View = (typeof VIEWS)[number];
const PHASE_OF: Partial<Record<View, 'production' | 'scoping' | 'winding_down' | 'complete'>> = {
  live: 'production',
  scoping: 'scoping',
  winding_down: 'winding_down',
  complete: 'complete',
};

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const { actor, view: actorView } = await requireActor('/projects');
  if (actorView.aal !== 'aal2') redirect(`/auth/mfa${actorView.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent('/projects')}`);

  const requested = typeof sp['view'] === 'string' ? sp['view'] : 'live';
  const current: View = (VIEWS as readonly string[]).includes(requested) ? (requested as View) : 'live';
  const title = t('A-06.header.title');

  const projectsResult = current === 'leads' ? null : await runQuery(ListProjects, actor, { phase: PHASE_OF[current], limit: 200 });
  const leadsResult = current === 'leads' ? await runQuery(ListLeads, actor, {}) : null;

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/projects">
      <PageHeader title={title} lede={t('A-06.header.deck')} />
      <Outcome sp={sp} />

      <TabNav
        label={title}
        items={VIEWS.map((v) => ({ href: `/projects?view=${v}`, label: tDynamic(`A-06.views.${v}`, 'A-06.views.live'), current: v === current }))}
      />

      {current === 'leads' ? (
        <Card title={t('A-06.leads.title')} headingLevel={2}>
          {leadsResult === null || !leadsResult.ok ? (
            <p className="pa-labs-meta">{t('A-06.leads.unavailable')}</p>
          ) : leadsResult.value.leads.length === 0 ? (
            <EmptyState title={t('A-06.leads.empty')} next={t('A-06.leads.emptyNext')} icon="inbox" />
          ) : (
            <Table caption={t('A-06.leads.title')} captionHidden density="compact">
              <thead>
                <tr>
                  <Th>{t('A-06.leads.ref')}</Th>
                  <Th>{t('A-06.leads.organisation')}</Th>
                  <Th>{t('A-06.leads.type')}</Th>
                  <Th>{t('A-06.leads.needs')}</Th>
                  <Th>{t('A-06.leads.status')}</Th>
                  <Th>{t('A-06.leads.replyDue')}</Th>
                  <Th>{t('A-06.leads.open')}</Th>
                </tr>
              </thead>
              <tbody>
                {leadsResult.value.leads.map((l) => (
                  <tr key={l.leadId}>
                    <Td>
                      <code className="pa-mono">{l.ref}</code>
                    </Td>
                    <Td>{l.organisationName}</Td>
                    <Td>{tDynamic(`component.orgType.${l.organisationType}`, 'component.orgType.other')}</Td>
                    <Td>{l.needs.map((n) => tDynamic(`component.leadNeed.${n}`, 'component.leadNeed.other')).join(', ')}</Td>
                    <Td>
                      <Status value={l.status} />
                    </Td>
                    <Td>
                      {l.replyDueAt ? formatDate(l.replyDueAt) : '—'}
                      {l.clockStatus === 'breached' ? <StatusChip tone="restricted">{t('A-06.leads.overdue')}</StatusChip> : null}
                    </Td>
                    <Td>
                      <Link href={`/projects/leads/${l.leadId}`}>{t('A-06.leads.open')}</Link>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      ) : (
        <Card title={tDynamic(`A-06.views.${current}`, 'A-06.views.live')} headingLevel={2}>
          {projectsResult === null || !projectsResult.ok ? (
            <p className="pa-labs-meta">{t('A-06.projects.unavailable')}</p>
          ) : projectsResult.value.projects.length === 0 ? (
            <EmptyState title={t('A-06.projects.empty')} next={t('A-06.projects.emptyNext')} icon="folder" />
          ) : (
            <Table caption={t('A-06.projects.title')} captionHidden density="compact">
              <thead>
                <tr>
                  <Th>{t('A-06.projects.codeName')}</Th>
                  <Th>{t('A-06.projects.client')}</Th>
                  <Th>{t('A-06.projects.phase')}</Th>
                  <Th>{t('A-06.projects.engagements')}</Th>
                  <Th>{t('A-06.projects.grace')}</Th>
                  <Th>{t('A-06.projects.lead')}</Th>
                  <Th>{t('A-06.projects.flags')}</Th>
                </tr>
              </thead>
              <tbody>
                {projectsResult.value.projects.map((p) => (
                  <tr key={p.projectId}>
                    <Td>
                      <Link href={`/projects/${p.projectId}`}>{p.codeName}</Link>
                    </Td>
                    <Td>
                      {p.clientName ?? t('A-06.projects.masked')} ·{' '}
                      <span className="pa-labs-meta">{tDynamic(`component.sector.${p.sectorLabel}`, 'component.sector.other')}</span>
                    </Td>
                    <Td>{phaseLabel(p.phase)}</Td>
                    <Td>{p.engagementsOpen}</Td>
                    <Td>{p.standardsInGrace}</Td>
                    <Td>{p.deliveryLeadAssigned ? t('A-06.projects.leadAssigned') : t('A-06.projects.leadMissing')}</Td>
                    <Td>
                      {p.standardsInGrace > 0 ? <StatusChip tone="notice">{t('A-06.flags.ruleInGrace')}</StatusChip> : null}
                      {p.isPaused ? <StatusChip tone="notice">{t('A-06.flags.clientPaused')}</StatusChip> : null}
                      {!p.deliveryLeadAssigned ? <StatusChip tone="restricted">{t('A-06.flags.noLead')}</StatusChip> : null}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <p className="pa-labs-meta">{t('A-06.projects.note')}</p>
        </Card>
      )}
    </OpsSurfaceShell>
  );
}
