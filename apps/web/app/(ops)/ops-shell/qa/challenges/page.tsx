import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GetChallenge, GetChallengeQueue } from '@pantheons/contracts/quality';
import { Card, EmptyState, Link, PageHeader, StatusChip, TabNav, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { CountTile, MetaList, Unavailable, one, type Search } from '../../../../_quality/parts';
import { challengeTone, slaTone } from '../../../../_quality/tones';
import { t } from '../../../../_quality/messages';

/**
 * A-14 Review challenges queue, `/qa/challenges` (16 §5.2 `quality.GetChallengeQueue` + `quality.GetChallenge`).
 * Every challenge with its SLA clock, the assignment rule that picked the second Referee and how many
 * Referees the conflict check excluded, so an unassignable challenge is visible rather than silently late.
 *
 * The filter and the selected challenge are URL state, so every view deep-links and works with JavaScript
 * off. Both Referees appear as labels; neither the challenger nor the original Referee is ever named.
 */
export const pageId = 'A-14';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-14.header.title') };

const FILTERS = ['open', 'decided', 'all'] as const;
type Filter = (typeof FILTERS)[number];

const FILTER_LABEL = { open: 'A-14.filter.open', decided: 'A-14.filter.decided', all: 'A-14.filter.all' } as const;

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const path = '/qa/challenges';
  const { actor, view } = await requireActor(path);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(path)}`);

  const requested = one(sp, 'status');
  const status: Filter = (FILTERS as readonly string[]).includes(requested ?? '') ? (requested as Filter) : 'open';
  const selectedId = one(sp, 'challenge');

  const [queue, detail] = await Promise.all([
    runQuery(GetChallengeQueue, actor, { status }),
    selectedId === null ? Promise.resolve(null) : runQuery(GetChallenge, actor, { challengeId: selectedId }),
  ]);
  const title = t('A-14.header.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!queue.ok) {
    return (
      <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/qa">
        <PageHeader title={title} />
        <Unavailable title={t('A-14.unavailable')} retryHref={path} supportHref="/qa" />
      </OpsSurfaceShell>
    );
  }

  const { rows, counts } = queue.value;
  const challenge = detail !== null && detail.ok ? detail.value : null;

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/qa">
      <PageHeader title={title} lede={t('A-14.header.lede')} />

      <div className="pa-q-stack">
        <div className="pa-q-grid pa-q-grid--three">
          <CountTile label={t('A-14.filter.open')} value={counts.submitted + counts.assigned} />
          <CountTile label={t('A-11.tiles.challengesAtRisk')} value={counts.atRisk} />
          <CountTile label={t('A-11.tiles.challengesBreached')} value={counts.breached} />
        </div>
        <p className="pa-q-meta">
          {t('A-14.counts.submitted', { n: counts.submitted })} · {t('A-14.counts.assigned', { n: counts.assigned })} ·{' '}
          {t('A-14.counts.decided', { n: counts.decided30d })}
        </p>

        <TabNav
          label={t('A-14.header.title')}
          items={FILTERS.map((f) => ({ href: `${path}?status=${f}`, label: t(FILTER_LABEL[f]), current: f === status }))}
        />

        <Card title={title} headingLevel={2}>
          {rows.length === 0 ? (
            <EmptyState title={t('A-14.empty')} headingLevel={3} />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={title} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('A-14.col.ref')}</Th>
                    <Th>{t('A-14.col.field')}</Th>
                    <Th>{t('A-14.col.status')}</Th>
                    <Th>{t('A-14.col.due')}</Th>
                    <Th>{t('A-14.col.secondReferee')}</Th>
                    <Th>{t('A-14.col.exclusions')}</Th>
                    <Th>{t('A-14.col.outcome')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.challengeId}>
                      <Td>
                        <Link href={`${path}?status=${status}&challenge=${r.challengeId}`}>{r.ref}</Link>
                      </Td>
                      <Td>
                        <code className="pa-mono">{r.fieldId.slice(0, 8)}</code>
                      </Td>
                      <Td>
                        <StatusChip tone={challengeTone(r.status)}>{r.status.replace(/_/g, ' ')}</StatusChip>
                        {r.slaStatus === null || r.slaStatus === 'on_track' ? null : (
                          <StatusChip tone={slaTone(r.slaStatus)}>{r.slaStatus.replace(/_/g, ' ')}</StatusChip>
                        )}
                      </Td>
                      <Td>{r.dueAt === null ? '–' : <time dateTime={r.dueAt}>{when(r.dueAt)}</time>}</Td>
                      <Td>{r.secondRefereeLabel ?? '–'}</Td>
                      <Td>{r.exclusionCount}</Td>
                      <Td>{r.outcome === null ? '–' : r.outcome.replace(/_/g, ' ')}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={challenge === null ? t('A-14.detail.header') : t('A-14.detail.title', { ref: challenge.ref })} headingLevel={2}>
          {challenge === null ? (
            <EmptyState title={t('A-14.detail.empty')} headingLevel={3} />
          ) : (
            <>
              <MetaList
                label={t('A-14.detail.title', { ref: challenge.ref })}
                rows={[
                  [t('A-14.col.status'), challenge.status.replace(/_/g, ' ')],
                  [t('E-28.label.assignmentRule'), challenge.assignmentRule ?? ''],
                  [t('E-28.label.secondReferee'), challenge.secondRefereeLabel ?? ''],
                  [t('E-28.label.due'), challenge.dueAt === null ? '' : <time dateTime={challenge.dueAt} key="d">{when(challenge.dueAt)}</time>],
                  [t('E-28.label.window'), <time dateTime={challenge.windowClosesAt} key="w">{when(challenge.windowClosesAt)}</time>],
                ]}
              />
              {challenge.statement === null ? null : (
                <>
                  <p className="pa-q-tile__label">{t('E-28.statement')}</p>
                  <p>{challenge.statement}</p>
                </>
              )}
              <ul className="pa-q-list">
                {challenge.points.map((p) => (
                  <li key={p.pointId}>
                    <p>{p.pointKind.replace(/_/g, ' ')}</p>
                    <p className="pa-q-meta">
                      {p.outcome === null
                        ? t('E-28.point.pending')
                        : t(
                            p.outcome === 'upheld'
                              ? 'E-28.point.upheld'
                              : p.outcome === 'revised'
                                ? 'E-28.point.revised'
                                : 'E-28.point.overturned',
                          )}
                    </p>
                    {p.outcomeReasoning === null ? null : <p>{p.outcomeReasoning}</p>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>
    </OpsSurfaceShell>
  );
}
