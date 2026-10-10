import type { Metadata } from 'next';
import { GetPilot } from '@pantheons/contracts/quality';
import { Card, EmptyState, Link, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { Figure, MetaList, Unavailable, one, type Search } from '../../../../../_quality/parts';
import { t } from '../../../../../_quality/messages';

/**
 * L-10 Pilot, `/projects/:id/pilot` (16 §5.2 `quality.GetPilot`). The pilot round against the exit criteria
 * in the lab's statement of work: each criterion with its target, what was observed (value, interval, n) and
 * whether it is met, not measurable, or not met — never a verdict without the numbers behind it.
 *
 * Every figure renders through `<LedgerFigure>` with its definition, n and as-of date, and the disagreement
 * map is a table with the n per cell, so a cell the method cannot report reads as such. Nothing on this page
 * identifies a practitioner or shows per-person time (C9, C20): the round shows counts of people, not people.
 */
export const pageId = 'L-10';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-10.header.title') };

const CRITERION_LABEL = {
  met: 'L-10.criterion.met',
  not_met: 'L-10.criterion.not_met',
  not_measurable: 'L-10.criterion.not_measurable',
} as const;

const DECISION_LABEL = { go: 'L-10.decision.go', revise: 'L-10.decision.revise', stop: 'L-10.decision.stop' } as const;

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const path = `/projects/${id}/pilot`;
  const { actor } = await requireActor(path);
  const roundParam = one(sp, 'round');
  const roundNo = roundParam === null ? null : Number.parseInt(roundParam, 10);

  const result = await runQuery(GetPilot, actor, {
    projectId: id,
    ...(roundNo !== null && Number.isInteger(roundNo) && roundNo > 0 ? { roundNo } : {}),
  });
  const title = t('L-10.header.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/">
        <PageHeader title={title} />
        <Unavailable title={t('L-10.unavailable')} retryHref={path} supportHref="/support" />
      </LabSurfaceShell>
    );
  }

  const { rounds, round } = result.value;

  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader title={title} lede={t('L-10.header.lede')} />

      {rounds.length === 0 ? (
        <EmptyState title={t('L-10.empty')} icon="inbox" />
      ) : (
        <div className="pa-q-stack">
          <Card title={title} headingLevel={2}>
            <ul className="pa-q-dots" aria-label={title}>
              {rounds.map((r) => (
                <li key={r.pilotRoundId} className="pa-q-dots__item">
                  <Link href={`${path}?round=${r.roundNo}`}>{t('L-10.round', { no: r.roundNo })}</Link> ·{' '}
                  {r.status.replace(/_/g, ' ')}
                </li>
              ))}
            </ul>
          </Card>

          {round === null ? null : (
            <>
              <Card title={t('L-10.round', { no: round.roundNo })} headingLevel={2}>
                <MetaList
                  label={t('L-10.round', { no: round.roundNo })}
                  rows={[
                    [t('A-14.col.status'), round.status.replace(/_/g, ' ')],
                    [
                      t('L-10.decision.label'),
                      round.decision === null ? '' : (
                        <StatusChip tone={round.decision === 'go' ? 'standing' : round.decision === 'stop' ? 'restricted' : 'notice'} key="d">
                          {t(DECISION_LABEL[round.decision])}
                        </StatusChip>
                      ),
                    ],
                    [
                      t('E-26.reviews.decidedAt'),
                      round.decidedAt === null ? '' : <time dateTime={round.decidedAt} key="at">{when(round.decidedAt)}</time>,
                    ],
                  ]}
                />
                <p className="pa-q-meta">
                  {t('L-10.planned', {
                    items: round.plannedItemCount,
                    practitioners: round.practitionerCount,
                    referees: round.refereeCount,
                  })}
                </p>
                {round.decisionNote === null ? null : (
                  <>
                    <p className="pa-q-tile__label">{t('L-10.decisionNote')}</p>
                    <p>{round.decisionNote}</p>
                  </>
                )}
              </Card>

              <Card title={t('L-10.criteria.title')} headingLevel={2}>
                {round.criteria.length === 0 ? (
                  <EmptyState title={t('L-10.criteria.empty')} headingLevel={3} />
                ) : (
                  <div className="pa-q-scroll">
                    <Table caption={t('L-10.criteria.title')} captionHidden density="compact">
                      <thead>
                        <tr>
                          <Th>{t('L-10.criteria.col.criterion')}</Th>
                          <Th>{t('L-10.criteria.col.target')}</Th>
                          <Th>{t('L-10.criteria.col.observed')}</Th>
                          <Th>{t('L-10.criteria.col.status')}</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {round.criteria.map((c) => (
                          <tr key={c.criterionKey}>
                            <Td>{c.criterionText}</Td>
                            <Td>
                              {c.target.op} {c.target.value}
                            </Td>
                            <Td>
                              {c.observed === null || c.observed.value === null
                                ? t('L-11.figure.insufficient')
                                : `${c.observed.value} · ${
                                    c.observed.ciLow === null || c.observed.ciHigh === null
                                      ? ''
                                      : t('L-11.figure.ci', { low: c.observed.ciLow, high: c.observed.ciHigh })
                                  } · ${t('L-11.figure.n', { n: c.observed.n })}`}
                            </Td>
                            <Td>
                              <StatusChip tone={c.status === 'met' ? 'standing' : c.status === 'not_met' ? 'restricted' : 'review'}>
                                {t(CRITERION_LABEL[c.status])}
                              </StatusChip>
                            </Td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                )}
              </Card>

              <Card title={t('L-10.figures.title')} headingLevel={2}>
                {round.figures.length === 0 ? (
                  <EmptyState title={t('L-10.figures.empty')} headingLevel={3} />
                ) : (
                  <div className="pa-q-grid pa-q-grid--two">
                    {round.figures.map((f) => (
                      <Figure
                        key={f.snapshotId}
                        figure={f}
                        label={t('L-11.headline.agreement')}
                        href={`/projects/${id}/quality`}
                      />
                    ))}
                  </div>
                )}
              </Card>

              <Card title={t('L-10.disagreement.title')} headingLevel={2}>
                {round.disagreementMap.length === 0 ? (
                  <EmptyState title={t('L-10.disagreement.empty')} headingLevel={3} />
                ) : (
                  <div className="pa-q-scroll">
                    <Table caption={t('L-10.disagreement.title')} captionHidden density="compact">
                      <thead>
                        <tr>
                          <Th>{t('L-10.disagreement.col.unit')}</Th>
                          <Th>{t('L-10.disagreement.col.disagreement')}</Th>
                          <Th>{t('L-10.disagreement.col.n')}</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {round.disagreementMap.map((d, i) => (
                          <tr key={`${d.clauseId ?? d.unitKey ?? 'cell'}-${i}`}>
                            <Td>
                              <code className="pa-mono">{d.unitKey ?? d.clauseId ?? '—'}</code>
                            </Td>
                            <Td>
                              {d.reportingState === 'reportable' && d.disagreement !== null
                                ? d.disagreement.toFixed(3)
                                : t('L-11.figure.insufficient')}
                            </Td>
                            <Td>{d.n}</Td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      )}
    </LabSurfaceShell>
  );
}
