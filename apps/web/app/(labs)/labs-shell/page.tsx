import type { Metadata } from 'next';
import Link from 'next/link';
import { Button, Card, EmptyState, PageHeader, Table, Td, Th, formatDate } from '@pantheons/ui';
import { GetOrgHome } from '@pantheons/contracts/labs';
import { runQuery } from '@/server/composition';
import { requireLabActor, stepUpHref } from './_labs/server';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { Figure, Figures, Money, Outcome, PhaseTrack, Status, Unavailable, phaseLabel, type Search } from './_labs/parts';
import { t, tDynamic } from './_labs/messages';

/**
 * L-01 Organisation home, `/` on the labs host (13 §5.2 `labs.GetOrgHome`). Decisions the lab owes the process
 * come first; the projects table and spend follow. Spend is shown only when the query says the member may read
 * billing (D-82). No quality or throughput figures are invented here: the ones 20 has not published yet render
 * their honest "not available yet" state.
 */
export const pageId = 'L-01';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-01.header.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const { actor, view } = await requireLabActor('/');
  const result = await runQuery(GetOrgHome, actor, {});
  const title = t('L-01.header.title');

  if (!result.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/">
        <PageHeader title={title} />
        <Unavailable
          stepUp={stepUpHref(view, '/')}
          title={t('L-01.unavailable.title')}
          primary={<Button href="/">{t('component.unavailable.retry')}</Button>}
          secondary={<Link href="/support">{t('component.unavailable.support')}</Link>}
        />
      </LabSurfaceShell>
    );
  }

  const home = result.value;
  const scopeAction = (
    <Button href="/projects/new" variant={home.decisions.length > 0 ? 'secondary' : 'primary'}>
      {t('L-01.header.scope')}
    </Button>
  );

  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader title={title} eyebrow={home.orgName} lede={t('L-01.header.deck')} action={scopeAction} />
      <Outcome sp={sp} />

      <div className="pa-labs-layout pa-labs-layout--rail">
        <div className="pa-labs-main">
          <Card title={t('L-01.decisions.title')} headingLevel={2}>
            {home.decisions.length === 0 ? (
              <EmptyState title={t('L-01.decisions.empty')} next={t('L-01.decisions.emptyBody')} icon="check" />
            ) : (
              <ul className="pa-labs-timeline">
                {home.decisions.map((d) => (
                  <li key={`${d.kind}-${d.objectId}`} className="pa-labs-timeline__item">
                    <p>
                      <strong>{tDynamic(`L-01.decisions.kind.${d.kind}`, 'L-01.decisions.kind.other')}</strong> · {d.projectName}
                    </p>
                    <p>{d.label}</p>
                    <p className="pa-labs-meta">
                      {d.dueAt ? t('L-01.decisions.due', { date: formatDate(d.dueAt) }) : t('L-01.decisions.noDue')}
                    </p>
                    <Link href={d.kind === 'sow_signature' ? `/projects/${d.projectId}/sow` : d.kind === 'standard_approval' ? `/projects/${d.projectId}/standards` : `/projects/${d.projectId}/scope`}>
                      {t('L-01.decisions.review')}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title={t('L-01.projects.title')} headingLevel={2}>
            {home.projects.length === 0 ? (
              <EmptyState
                title={t('L-01.projects.empty')}
                next={t('L-01.projects.emptyBody')}
                action={<Button href="/projects/new" variant="primary">{t('L-01.header.scope')}</Button>}
                icon="folder"
              />
            ) : (
              <Table caption={t('L-01.projects.title')} captionHidden>
                <thead>
                  <tr>
                    <Th>{t('L-01.projects.name')}</Th>
                    <Th>{t('L-01.projects.phase')}</Th>
                    <Th>{t('L-01.projects.standard')}</Th>
                    <Th>{t('L-01.projects.engagements')}</Th>
                    <Th>{t('L-01.projects.scope')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {home.projects.map((p) => (
                    <tr key={p.projectId}>
                      <Td>
                        <Link href={`/projects/${p.projectId}`}>{p.name}</Link>
                        {p.isPaused ? <> · {t('L-01.projects.paused')}</> : null}
                      </Td>
                      <Td>{phaseLabel(p.phase)}</Td>
                      <Td>{p.standardVersionLabel ?? t('L-01.projects.noStandard')}</Td>
                      <Td>{p.engagementsOpen}</Td>
                      <Td>{p.scopeStatus ? <Status value={p.scopeStatus} /> : '—'}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card title={t('L-01.activity.title')} headingLevel={2}>
            {home.recentActivity.length === 0 ? (
              <p className="pa-labs-meta">{t('L-01.activity.empty')}</p>
            ) : (
              <ul className="pa-labs-timeline">
                {home.recentActivity.map((a, i) => (
                  <li key={`${a.at}-${i}`} className="pa-labs-timeline__item">
                    <p>
                      <time dateTime={a.at}>{formatDate(a.at)}</time> ·{' '}
                      {tDynamic(`L-01.activity.kind.${a.kind}`, 'L-01.activity.kind.other')}
                    </p>
                    <p className="pa-labs-meta">
                      {a.from && a.to ? t('L-01.activity.change', { from: phaseLabel(a.from), to: phaseLabel(a.to) }) : ''}{' '}
                      {tDynamic(`component.actorKind.${a.actorKind}`, 'component.actorKind.other')}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="pa-labs-side">
          <Card title={t('L-01.health.title')} headingLevel={2}>
            <Figures>
              <Figure label={t('L-01.health.projects')} value={String(home.projects.length)} meta={t('L-01.health.projectsMeta')} />
              <Figure label={t('L-01.health.openEngagements')} value={String(home.projects.reduce((n, p) => n + p.engagementsOpen, 0))} meta={t('L-01.health.openEngagementsMeta')} />
            </Figures>
            <p className="pa-labs-meta">{t('L-01.health.pending')}</p>
          </Card>

          {home.showSpend ? (
            <Card title={t('L-01.spend.title')} headingLevel={2}>
              {home.spend === null ? (
                <p className="pa-labs-meta">{t('L-01.spend.empty')}</p>
              ) : (
                <dl className="pa-labs-notice">
                  <div>
                    <dt className="pa-labs-meta">{t('L-01.spend.thisMonth')}</dt>
                    <dd>
                      <Money minor={home.spend.thisMonthMinor} currency={home.spend.currency} />
                    </dd>
                  </div>
                  <div>
                    <dt className="pa-labs-meta">{t('L-01.spend.committed')}</dt>
                    <dd>
                      <Money minor={home.spend.committedMinor} currency={home.spend.currency} />
                    </dd>
                  </div>
                </dl>
              )}
              <Button href="/billing" variant="tertiary">
                {t('L-01.spend.link')}
              </Button>
            </Card>
          ) : null}

          <Card title={t('L-01.org.title')} headingLevel={2}>
            <dl className="pa-labs-notice">
              <div>
                <dt className="pa-labs-meta">{t('L-01.org.status')}</dt>
                <dd>
                  <Status value={home.orgStatus} />
                </dd>
              </div>
              <div>
                <dt className="pa-labs-meta">{t('L-01.org.sector')}</dt>
                <dd>{tDynamic(`component.sector.${home.sectorLabel}`, 'component.sector.other')}</dd>
              </div>
            </dl>
            <p className="pa-labs-meta">{t('L-01.org.pseudonymous')}</p>
          </Card>
        </div>
      </div>

      {home.projects.length > 0 ? (
        <Card title={t('L-01.phases.title')} headingLevel={2}>
          <PhaseTrack current={home.projects[0]?.phase ?? 'scoping'} label={t('L-01.phases.title')} />
          <p className="pa-labs-meta">{t('L-01.phases.note', { project: home.projects[0]?.name ?? '' })}</p>
        </Card>
      ) : null}
    </LabSurfaceShell>
  );
}
