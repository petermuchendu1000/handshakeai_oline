import type { Metadata } from 'next';
import { GetCalibrationResults } from '@pantheons/contracts/quality';
import { Card, EmptyState, Heading, Link, PageHeader, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { MetaList, Unavailable, one, type Search } from '../../../../../_quality/parts';
import { calibrationOutcomeTone } from '../../../../../_quality/tones';
import { t } from '../../../../../_quality/messages';

/**
 * E-22 Calibration round results, `/engagements/:id/calibration` (16 §5.2 `quality.GetCalibrationResults`).
 * The page compares the practitioner's judgements with the agreed reference answers item by item, with the
 * deciding clause and the reference rationale, so differences are visible rather than hidden. The copy is
 * about alignment, not failure. A reference answer the practitioner believes is wrong goes to a challenge
 * (C10); a correction only ever raises a result, and items under reference review are excluded from the score
 * until they are resolved. References appear only for items already scored for this practitioner.
 */
export const pageId = 'E-22';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-22.header.title') };

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const path = `/engagements/${id}/calibration`;
  const { actor } = await requireActor(path);
  const roundId = one(sp, 'round');

  const result = await runQuery(GetCalibrationResults, actor, {
    engagementId: id,
    ...(roundId !== null ? { roundId } : {}),
  });
  const title = t('E-22.header.title');

  if (!result.ok) {
    return (
      <AppSurfaceShell title={title} currentHref="/record">
        <PageHeader title={title} />
        <Unavailable title={t('E-22.unavailable')} retryHref={path} supportHref="/help" />
      </AppSurfaceShell>
    );
  }

  const { rounds, selected } = result.value;
  const selectedRoundNo = rounds.find((r) => r.roundId === selected?.roundId)?.roundNo ?? null;

  return (
    <AppSurfaceShell title={title} currentHref="/record">
      <PageHeader title={title} lede={t('E-22.header.lede')} />

      {rounds.length === 0 ? (
        <EmptyState title={t('E-22.empty')} icon="inbox" />
      ) : (
        <div className="pa-q-stack">
          <Card title={t('E-22.rounds.title')} headingLevel={2}>
            <div className="pa-q-scroll">
              <Table caption={t('E-22.rounds.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('E-22.col.round')}</Th>
                    <Th>{t('E-22.col.matched')}</Th>
                    <Th>{t('E-22.col.threshold')}</Th>
                    <Th>{t('E-22.col.outcome')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {rounds.map((r) => (
                    <tr key={r.roundId}>
                      <Td>
                        <Link href={`${path}?round=${r.roundId}`}>{t('E-22.round', { no: r.roundNo })}</Link>
                      </Td>
                      <Td>
                        {r.matchedCount !== null && r.scoredCount !== null
                          ? t('E-22.matched', { matched: r.matchedCount, scored: r.scoredCount })
                          : '–'}
                      </Td>
                      <Td>{t('E-22.threshold', { count: r.thresholdCount })}</Td>
                      <Td>
                        {r.outcome === null ? (
                          r.status.replace(/_/g, ' ')
                        ) : (
                          <StatusChip tone={calibrationOutcomeTone(r.outcome)}>
                            {r.outcome === 'calibrated' ? t('E-22.outcome.calibrated') : t('E-22.outcome.below_threshold')}
                          </StatusChip>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </Card>

          {selected === null ? null : (
            <>
              <Card
                title={selectedRoundNo === null ? t('E-22.summary.title') : t('E-22.round', { no: selectedRoundNo })}
                headingLevel={2}
              >
                <MetaList
                  rows={[
                    [
                      t('E-22.col.matched'),
                      selected.matchedCount !== null && selected.scoredCount !== null
                        ? t('E-22.matched', { matched: selected.matchedCount, scored: selected.scoredCount })
                        : '–',
                    ],
                    [t('E-22.col.threshold'), t('E-22.threshold', { count: selected.thresholdCount })],
                    [
                      t('E-22.col.outcome'),
                      selected.outcome === null
                        ? selected.status.replace(/_/g, ' ')
                        : selected.outcome === 'calibrated'
                          ? t('E-22.outcome.calibrated')
                          : t('E-22.outcome.below_threshold'),
                    ],
                  ]}
                  label={t('E-22.summary.title')}
                />
                {selected.pendingDisputeCount > 0 ? (
                  <p className="pa-q-meta">{t('E-22.pendingDispute', { count: selected.pendingDisputeCount })}</p>
                ) : null}
                {selected.engagementFirstRoundMedian !== null ? (
                  <p className="pa-q-meta">
                    {t('E-22.median', {
                      value: selected.engagementFirstRoundMedian.value,
                      n: selected.engagementFirstRoundMedian.n,
                    })}
                  </p>
                ) : null}

                {/* Match / differ as text plus a glyph, never colour alone, with a per-item text equivalent. */}
                {selected.results.length > 0 ? (
                  <ul className="pa-q-dots" aria-label={t('E-22.items.title')}>
                    {selected.results.map((r, i) => (
                      <li key={r.resultId} className="pa-q-dots__item">
                        {i + 1}. {r.isMatch ? `● ${t('E-22.item.match')}` : `○ ${t('E-22.item.miss')}`}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </Card>

              <Card title={t('E-22.items.title')} headingLevel={2}>
                {selected.results.length === 0 ? (
                  <EmptyState title={t('E-22.empty')} headingLevel={3} />
                ) : (
                  <ul className="pa-q-list">
                    {selected.results.map((r, i) => (
                      <li key={r.resultId}>
                        <Heading level={3}>
                          {i + 1}. {r.isMatch ? t('E-22.item.match') : t('E-22.item.miss')}
                        </Heading>
                        <p className="pa-q-meta">
                          {t('E-22.item.clause')}: <code className="pa-mono">{r.decidingClauseId ?? '–'}</code>
                        </p>
                        {r.rationale === null ? null : (
                          <>
                            <Heading level={4}>{t('E-22.item.rationale')}</Heading>
                            <p>{r.rationale}</p>
                          </>
                        )}
                        {r.corrected ? <p className="pa-q-meta">{t('E-22.item.corrected')}</p> : null}
                        {r.status === 'scored' ? null : (
                          <p className="pa-q-meta">
                            {t('E-22.item.status')}: {r.status.replace(/_/g, ' ')}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              {/* C10: the route to contest a reference answer is stated plainly and never discouraged. */}
              <Card title={t('E-22.disagree.title')} headingLevel={2}>
                <p>{t('E-22.disagree.body')}</p>
                <p className="pa-q-actions">
                  <Link href="/record/reviews" arrow>
                    {t('E-22.disagree.open')}
                  </Link>
                </p>
              </Card>
            </>
          )}
        </div>
      )}
    </AppSurfaceShell>
  );
}
