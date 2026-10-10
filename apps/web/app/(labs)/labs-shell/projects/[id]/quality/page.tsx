import type { Metadata } from 'next';
import { GetQualityDashboard } from '@pantheons/contracts/quality';
import { Card, EmptyState, PageHeader, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { CountTile, Figure, Unavailable, one, type Search } from '../../../../../_quality/parts';
import { t } from '../../../../../_quality/messages';

/**
 * L-11 Quality dashboard, `/projects/:id/quality` (16 §5.2 `quality.GetQualityDashboard`). The portal rule
 * (06 §1) applies in full: no quality number without its method. Every figure goes through `<LedgerFigure>`,
 * so it carries its definition, n, as-of date and a link to the method note, and the query's `labMinCellN` is
 * passed as the figure's k, so a cell below the minimum renders "fewer than k" instead of a value.
 *
 * Review activity and authenticity are counts and rates with their n and interval. Nothing here names a
 * practitioner or shows per-person time (C9, C20); the drill-down goes to items (L-13), never to people.
 */
export const pageId = 'L-11';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-11.header.title') };

const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const path = `/projects/${id}/quality`;
  const { actor } = await requireActor(path);
  const batchId = one(sp, 'batch');

  const result = await runQuery(GetQualityDashboard, actor, {
    projectId: id,
    ...(batchId !== null ? { batchId } : {}),
  });
  const title = t('L-11.header.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/">
        <PageHeader title={title} />
        <Unavailable title={t('L-11.unavailable')} retryHref={path} supportHref="/support" />
      </LabSurfaceShell>
    );
  }

  const d = result.value;
  const k = d.labMinCellN;
  const samplesHref = `/projects/${id}/samples`;
  const hasHeadline = d.headline.agreement !== null || d.headline.accuracy !== null || d.headline.expertCeiling !== null;

  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader
        title={title}
        lede={t('L-11.header.lede')}
        {...(d.asOf !== null ? { eyebrow: when(d.asOf) } : {})}
      />

      <div className="pa-q-stack">
        <p className="pa-q-meta">
          {t('L-11.suppressed', { n: k })} {t('L-11.privacy')}
        </p>

        {!hasHeadline && d.trend.length === 0 && d.breakdowns.length === 0 ? (
          <EmptyState title={t('L-11.empty')} icon="inbox" />
        ) : null}

        {hasHeadline ? (
          <div className="pa-q-grid pa-q-grid--three">
            {d.headline.agreement === null ? null : (
              <Figure
                figure={d.headline.agreement}
                label={t('L-11.headline.agreement')}
                href={path}
                minCellN={k}
                size="display"
                inspectHref={samplesHref}
              />
            )}
            {d.headline.accuracy === null ? null : (
              <Figure
                figure={d.headline.accuracy}
                label={t('L-11.headline.accuracy')}
                href={path}
                minCellN={k}
                size="display"
                inspectHref={samplesHref}
              />
            )}
            {d.headline.expertCeiling === null ? null : (
              <Figure figure={d.headline.expertCeiling} label={t('L-11.headline.ceiling')} href={path} minCellN={k} size="display" />
            )}
          </div>
        ) : null}

        <Card title={t('L-11.trend.title')} headingLevel={2}>
          {d.trend.length === 0 ? (
            <EmptyState title={t('L-11.trend.empty')} headingLevel={3} />
          ) : (
            <div className="pa-q-grid pa-q-grid--two">
              {d.trend.map((f) => (
                <Figure key={f.snapshotId} figure={f} label={t('L-11.headline.agreement')} href={path} minCellN={k} size="table" />
              ))}
            </div>
          )}
        </Card>

        <Card title={t('L-11.breakdowns.title')} headingLevel={2}>
          {d.breakdowns.length === 0 ? (
            <EmptyState title={t('L-11.breakdowns.empty')} headingLevel={3} />
          ) : (
            <div className="pa-q-grid pa-q-grid--two">
              {d.breakdowns.map((f) => (
                <Figure
                  key={f.snapshotId}
                  figure={f}
                  label={f.unitKey ?? t('L-11.headline.agreement')}
                  href={path}
                  minCellN={k}
                  inspectHref={samplesHref}
                />
              ))}
            </div>
          )}
        </Card>

        <Card title={t('L-11.review.title')} headingLevel={2}>
          <div className="pa-q-grid pa-q-grid--two">
            <CountTile label={t('L-11.review.reviewed')} value={d.reviewActivity.reviewed} />
            <CountTile label={t('L-11.review.submitted')} value={d.reviewActivity.submitted} />
          </div>
          <Table caption={t('L-11.review.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('L-11.review.col.metric')}</Th>
                <Th>{t('L-11.review.col.value')}</Th>
                <Th>{t('L-11.review.col.n')}</Th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <Td>{t('L-11.review.reworkRate')}</Td>
                <Td>
                  {d.reviewActivity.reworkRate === null
                    ? t('L-11.figure.insufficient')
                    : `${pct(d.reviewActivity.reworkRate.value)} · ${t('L-11.figure.ci', {
                        low: pct(d.reviewActivity.reworkRate.low),
                        high: pct(d.reviewActivity.reworkRate.high),
                      })}`}
                </Td>
                <Td>{d.reviewActivity.reworkRate === null ? '—' : Math.round(d.reviewActivity.reworkRate.nEff)}</Td>
              </tr>
              <tr>
                <Td>{t('L-11.review.challengeRate')}</Td>
                <Td>
                  {d.reviewActivity.challengeRate === null
                    ? t('L-11.figure.insufficient')
                    : `${pct(d.reviewActivity.challengeRate.value)} · ${t('L-11.figure.ci', {
                        low: pct(d.reviewActivity.challengeRate.low),
                        high: pct(d.reviewActivity.challengeRate.high),
                      })}`}
                </Td>
                <Td>{d.reviewActivity.challengeRate === null ? '—' : d.reviewActivity.challengeRate.n}</Td>
              </tr>
              <tr>
                <Td>{t('L-11.review.reversalRate')}</Td>
                <Td>
                  {d.reviewActivity.reversalRate === null
                    ? t('L-11.figure.insufficient')
                    : `${pct(d.reviewActivity.reversalRate.value)} · ${t('L-11.figure.ci', {
                        low: pct(d.reviewActivity.reversalRate.low),
                        high: pct(d.reviewActivity.reversalRate.high),
                      })}`}
                </Td>
                <Td>{d.reviewActivity.reversalRate === null ? '—' : d.reviewActivity.reversalRate.n}</Td>
              </tr>
            </tbody>
          </Table>
        </Card>

        <Card title={t('L-11.authenticity.title')} headingLevel={2}>
          <div className="pa-q-grid pa-q-grid--four">
            <CountTile label={t('A-11.tiles.openSignals')} value={d.authenticity.signals} />
            <CountTile label={t('A-15.investigations.title')} value={d.authenticity.investigations} />
            <CountTile label={t('A-15.outcome.restriction_proposed')} value={d.authenticity.findingsRestrictionProposed} />
            <CountTile label={t('A-15.outcome.cleared')} value={d.authenticity.cleared} />
          </div>
        </Card>

        <Card title={t('L-11.alerts.title')} headingLevel={2}>
          {d.alerts.length === 0 ? (
            <EmptyState title={t('L-11.alerts.empty')} headingLevel={3} icon="check" />
          ) : (
            <ul className="pa-q-list">
              {d.alerts.map((a, i) => (
                <li key={`${a.metricKind}-${i}`}>
                  {a.metricKind} · {t('L-11.alerts.below', { days: a.consecutiveDays })} ·{' '}
                  <time dateTime={a.raisedAt}>{when(a.raisedAt)}</time>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t('L-11.method.title')} headingLevel={2}>
          {d.method === null ? (
            <EmptyState title={t('L-11.method.empty')} headingLevel={3} />
          ) : (
            <>
              <p>{d.method.plainSummary}</p>
              <p className="pa-q-meta">
                {t('component.qualityFigure.method', { version: `${d.method.methodKey} v${d.method.versionNo}` })}
              </p>
            </>
          )}
        </Card>
      </div>
    </LabSurfaceShell>
  );
}
