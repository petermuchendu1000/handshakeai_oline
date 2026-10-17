import type { Metadata } from 'next';
import { GetReviewRecord } from '@pantheons/contracts/quality';
import { Card, EmptyState, Gate, Link, PageHeader, StatusChip, Table, Td, Th, formatBps, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { Unavailable, bandLabel } from '../../../../_quality/parts';
import { challengeTone } from '../../../../_quality/tones';
import { t } from '../../../../_quality/messages';

/**
 * E-26 Review record, `/record/reviews` (16 §5.2 `quality.GetReviewRecord`). The record shows how the
 * practitioner's work has been judged as a whole and item by item, with the basis of each figure (reviews,
 * briefs, review rate) rather than a two-decimal score, and with a band withheld until there are enough
 * reviews to state one. The challenge summary is shown next to the record because challenging is normal (C10),
 * and the Good Standing line below it is gated: a record below the target is never on its own a reason to end
 * an engagement, and this page only claims that once C4 is live.
 */
export const pageId = 'E-26';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-26.header.title') };

export default async function Page() {
  const path = '/record/reviews';
  const { actor } = await requireActor(path);
  const result = await runQuery(GetReviewRecord, actor, {});
  const title = t('E-26.header.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok) {
    return (
      <AppSurfaceShell title={title} currentHref="/record">
        <PageHeader title={title} />
        <Unavailable title={t('E-26.unavailable')} retryHref={path} supportHref="/help" />
      </AppSurfaceShell>
    );
  }

  const record = result.value;
  const bands = ['exceeds', 'meets', 'approaching', 'below'] as const;

  return (
    <AppSurfaceShell title={title} currentHref="/record">
      <PageHeader title={title} lede={t('E-26.header.lede')} />

      <div className="pa-q-stack">
        {/* Band for the period with its basis; no band at all until the minimum number of reviews exists. */}
        <Card title={t('E-26.band')} headingLevel={2}>
          <p className="pa-q-tile__value">{bandLabel(record.band, record.minReviewsForBand)}</p>
          <p className="pa-q-meta">
            {t('E-26.basis', { reviews: record.basis.reviews, briefs: record.basis.briefs })}
            {record.basis.reviewRateBps === null
              ? ''
              : ` · ${t('E-26.reviewRate', { rate: formatBps(record.basis.reviewRateBps) })}`}
          </p>
          <Table caption={t('E-26.band')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('E-26.band')}</Th>
                <Th>{t('E-26.band.col.count')}</Th>
              </tr>
            </thead>
            <tbody>
              {bands.map((b) => (
                <tr key={b}>
                  <Td>{bandLabel(b, record.minReviewsForBand)}</Td>
                  <Td>{record.bandDistribution[b] ?? 0}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>

        {/* Weekly trend as a table, so there is no chart-only information (A11y). */}
        <Card title={t('E-26.weekly.title')} headingLevel={2}>
          {record.weekly.length === 0 ? (
            <EmptyState title={t('E-26.empty')} headingLevel={3} />
          ) : (
            <Table caption={t('E-26.weekly.title')} captionHidden density="compact">
              <thead>
                <tr>
                  <Th>{t('E-26.weekly.col.week')}</Th>
                  <Th>{t('E-26.weekly.col.n')}</Th>
                  <Th>{t('E-26.band')}</Th>
                </tr>
              </thead>
              <tbody>
                {record.weekly.map((w) => (
                  <tr key={w.week}>
                    <Td>{w.week}</Td>
                    <Td>{w.n}</Td>
                    <Td>{bandLabel(w.band, record.minReviewsForBand)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        {/* The clauses Referees cited most: feedback turned into something to study. */}
        <Card title={t('E-26.clauses.title')} headingLevel={2}>
          {record.clausesMostCited.length === 0 ? (
            <EmptyState title={t('E-26.empty')} headingLevel={3} />
          ) : (
            <ul className="pa-q-list">
              {record.clausesMostCited.map((c) => (
                <li key={c.clauseId}>
                  <code className="pa-mono">{c.clauseId}</code> · {t('E-26.clauses.count', { count: c.count })}
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* The reviews themselves; every row opens its evidence (E-27) and its challenge route (E-28). */}
        <Card title={t('E-26.reviews.title')} headingLevel={2}>
          {record.reviews.length === 0 ? (
            <EmptyState title={t('E-26.empty')} headingLevel={3} />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={t('E-26.reviews.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('E-26.reviews.decidedAt')}</Th>
                    <Th>{t('E-26.reviews.item')}</Th>
                    <Th>{t('E-26.reviews.outcome')}</Th>
                    <Th>{t('E-26.band')}</Th>
                    <Th>{t('E-28.header.title')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {record.reviews.map((r) => (
                    <tr key={r.reviewId}>
                      <Td>
                        <time dateTime={r.decidedAt}>{when(r.decidedAt)}</time>
                      </Td>
                      <Td>
                        <Link href={`/record/reviews/${r.reviewId}`}>
                          <code className="pa-mono">{r.itemId.slice(0, 8)}</code>
                        </Link>
                      </Td>
                      <Td>{r.outcomeType === null ? '–' : r.outcomeType.replace(/_/g, ' ')}</Td>
                      <Td>{r.band === null ? '–' : bandLabel(r.band, record.minReviewsForBand)}</Td>
                      <Td>
                        {r.challengeStatus === null ? (
                          <Link href={`/record/reviews/${r.reviewId}/challenge`}>{t('E-26.reviews.challenge')}</Link>
                        ) : (
                          <StatusChip tone={challengeTone(r.challengeStatus)}>
                            {t(
                              r.challengeStatus === 'decided'
                                ? 'E-28.status.decided'
                                : r.challengeStatus === 'assigned'
                                  ? 'E-28.status.assigned'
                                  : r.challengeStatus === 'submitted'
                                    ? 'E-28.status.submitted'
                                    : 'E-28.status.draft',
                            )}
                          </StatusChip>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('E-26.challenges.title')} headingLevel={2}>
          <p>
            {t('E-26.challenges.summary', {
              submitted: record.challenges.submitted,
              decided: record.challenges.decided,
              revised: record.challenges.revised,
              overturned: record.challenges.overturned,
            })}
          </p>
        </Card>

        {/* C4 is gated: the live sentence appears only once the Commitment Register marks it claimable. */}
        <Card title={t('E-26.belowTarget.title')} headingLevel={2}>
          <Gate
            commitment="C4"
            as="div"
            live={<p>{t('E-26.belowTarget.gate')}</p>}
            prelive={<p>{t('E-26.belowTarget.gatePre')}</p>}
          />
        </Card>
      </div>
    </AppSurfaceShell>
  );
}
