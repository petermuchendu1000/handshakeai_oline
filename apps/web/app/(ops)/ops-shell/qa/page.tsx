import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GetQaOverview } from '@pantheons/contracts/quality';
import { Card, EmptyState, Link, PageHeader, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { CountTile, Figure, Unavailable, one, type Search } from '../../../_quality/parts';
import { t } from '../../../_quality/messages';

/**
 * A-11 QA overview, `/qa` (16 §5.2 `quality.GetQaOverview`). Review load, agreement against the measured
 * expert ceiling, quality alerts and the computation runs behind them, across projects. Every agreement figure
 * renders through `<LedgerFigure>`, so it carries its definition, n, as-of date and the suppression rule; a
 * cell the method marks `insufficient_n` never shows a value.
 *
 * The cohort fairness panel states what it is for: a difference prompts a human look at a Referee or a
 * Standard clause, never an action on a practitioner.
 */
export const pageId = 'A-11';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-11.header.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const path = '/qa';
  const { actor, view } = await requireActor(path);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(path)}`);

  const projectId = one(sp, 'project');
  const result = await runQuery(GetQaOverview, actor, { ...(projectId !== null ? { projectId } : {}) });
  const title = t('A-11.header.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok) {
    return (
      <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/qa">
        <PageHeader title={title} />
        <Unavailable title={t('A-11.unavailable')} retryHref={path} supportHref="/" />
      </OpsSurfaceShell>
    );
  }

  const { tiles, matrix, alerts, fairness, lastRuns } = result.value;

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/qa">
      <PageHeader title={title} lede={t('A-11.header.lede')} />

      <div className="pa-q-stack">
        <div className="pa-q-grid pa-q-grid--four">
          <CountTile label={t('A-11.tiles.awaitingReview')} value={tiles.awaitingReview} />
          <CountTile label={t('A-11.tiles.inReview')} value={tiles.inReview} />
          <CountTile label={t('A-11.tiles.openChallenges')} value={tiles.openChallenges} />
          <CountTile label={t('A-11.tiles.challengesAtRisk')} value={tiles.challengesAtRisk} />
          <CountTile label={t('A-11.tiles.challengesBreached')} value={tiles.challengesBreached} />
          <CountTile label={t('A-11.tiles.activeReferees')} value={tiles.activeReferees} />
          <CountTile label={t('A-11.tiles.openFlags')} value={tiles.openFlags} />
          <CountTile label={t('A-11.tiles.openSignals')} value={tiles.openSignals} />
          <CountTile label={t('A-11.tiles.disputedGoldItems')} value={tiles.disputedGoldItems} />
        </div>

        <Card title={t('A-11.matrix.title')} headingLevel={2}>
          {matrix.length === 0 ? (
            <EmptyState title={t('A-11.matrix.empty')} headingLevel={3} />
          ) : (
            <div className="pa-q-grid pa-q-grid--two">
              {matrix.map((cell, i) => (
                <Figure
                  key={`${cell.projectId ?? 'all'}-${cell.fieldId ?? 'all'}-${i}`}
                  figure={cell.figure}
                  label={t('L-11.headline.agreement')}
                  href="/qa"
                />
              ))}
            </div>
          )}
        </Card>

        <Card title={t('A-11.alerts.title')} headingLevel={2}>
          {alerts.length === 0 ? (
            <EmptyState title={t('A-11.alerts.empty')} headingLevel={3} icon="check" />
          ) : (
            <ul className="pa-q-list">
              {alerts.map((a, i) => (
                <li key={`${a.projectId}-${a.metricKind}-${i}`}>
                  <code className="pa-mono">{a.projectId}</code> · {a.metricKind}
                  <p className="pa-q-meta">
                    {t('A-11.alerts.below', { days: a.consecutiveDays })} · <time dateTime={a.raisedAt}>{when(a.raisedAt)}</time>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t('A-11.fairness.title')} headingLevel={2}>
          <p>{t('A-11.fairness.note')}</p>
          {fairness.length === 0 ? (
            <EmptyState title={t('A-11.fairness.empty')} headingLevel={3} />
          ) : (
            <Table caption={t('A-11.fairness.title')} captionHidden density="compact">
              <thead>
                <tr>
                  <Th>{t('A-11.fairness.col.cohort')}</Th>
                  <Th>{t('A-11.fairness.col.value')}</Th>
                  <Th>{t('A-11.fairness.col.n')}</Th>
                  <Th>{t('A-11.fairness.col.asOf')}</Th>
                </tr>
              </thead>
              <tbody>
                {fairness.map((f) => (
                  <tr key={f.cohortKey}>
                    <Td>{f.cohortKey}</Td>
                    <Td>{f.value === null ? t('L-12.cellHidden') : f.value.toFixed(3)}</Td>
                    <Td>{f.n}</Td>
                    <Td>
                      <time dateTime={f.periodEnd}>{when(f.periodEnd)}</time>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card title={t('A-11.runs.title')} headingLevel={2}>
          {lastRuns.length === 0 ? (
            <EmptyState title={t('A-11.runs.empty')} headingLevel={3} />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={t('A-11.runs.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('A-11.runs.col.trigger')}</Th>
                    <Th>{t('A-11.runs.col.status')}</Th>
                    <Th>{t('A-11.runs.col.asOf')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {lastRuns.map((r) => (
                    <tr key={r.runId}>
                      <Td>{r.trigger.replace(/_/g, ' ')}</Td>
                      <Td>{r.status.replace(/_/g, ' ')}</Td>
                      <Td>
                        <time dateTime={r.asOf}>{when(r.asOf)}</time>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('A-11.links.title')} headingLevel={2}>
          <ul className="pa-q-list">
            <li>
              <Link href="/qa/referees">{t('A-11.links.referees')}</Link>
            </li>
            <li>
              <Link href="/qa/gold">{t('A-11.links.gold')}</Link>
            </li>
            <li>
              <Link href="/qa/challenges">{t('A-11.links.challenges')}</Link>
            </li>
            <li>
              <Link href="/qa/authenticity">{t('A-11.links.authenticity')}</Link>
            </li>
          </ul>
        </Card>
      </div>
    </OpsSurfaceShell>
  );
}
