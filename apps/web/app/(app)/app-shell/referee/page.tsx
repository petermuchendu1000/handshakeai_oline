import type { Metadata } from 'next';
import { GetRefereeQueue } from '@pantheons/contracts/quality';
import { Card, EmptyState, Gate, Link, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { Unavailable } from '../../../_quality/parts';
import { challengeTone } from '../../../_quality/tones';
import { t } from '../../../_quality/messages';

/**
 * E-45 Referee queue, `/referee` (16 §5.2 `quality.GetRefereeQueue`). A calm queue home for Referees: what is
 * waiting in the fields they are qualified in, the challenge assignments where they are the second Referee,
 * and their own refereeing record. Queues for fields the Referee is not qualified in do not appear at all.
 *
 * The refereeing record (reviews decided, challenges, reversal rate with its interval) is framed as what it
 * is: an input to calibration and support. The sentence that any action on it goes through notice, reasons and
 * a human review is gated on C4, so the page never states a commitment as live before it is.
 */
export const pageId = 'E-45';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-45.header.title') };

export default async function Page() {
  const path = '/referee';
  const { actor } = await requireActor(path);
  const result = await runQuery(GetRefereeQueue, actor, {});
  const title = t('E-45.header.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok) {
    return (
      <AppSurfaceShell title={title} currentHref="/briefs">
        <PageHeader title={title} />
        <Unavailable title={t('E-45.unavailable')} retryHref={path} supportHref="/help" />
      </AppSurfaceShell>
    );
  }

  const queue = result.value;
  const rate = queue.record.reversalRate;

  return (
    <AppSurfaceShell title={title} currentHref="/briefs">
      <PageHeader title={title} lede={t('E-45.header.lede')} />

      <div className="pa-q-stack">
        <Card title={t('E-45.queues.title')} headingLevel={2}>
          {queue.queues.length === 0 ? (
            <EmptyState title={t('E-45.empty')} icon="check" headingLevel={3} />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={t('E-45.queues.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('E-45.queues.field')}</Th>
                    <Th>{t('E-45.col.standard')}</Th>
                    <Th>{t('E-45.col.waiting')}</Th>
                    <Th>{t('E-45.col.oldest')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {queue.queues.map((q) => (
                    <tr key={`${q.fieldId}-${q.standardVersionId}`}>
                      <Td>
                        <code className="pa-mono">{q.fieldId}</code>
                      </Td>
                      <Td>
                        <code className="pa-mono">{q.standardVersionId.slice(0, 8)}</code>
                      </Td>
                      <Td>{t('E-45.queues.waiting', { n: q.waiting })}</Td>
                      <Td>
                        <time dateTime={q.oldestAt}>{when(q.oldestAt)}</time>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('E-45.open.title')} headingLevel={2}>
          {queue.openReviews.length === 0 ? (
            <EmptyState title={t('E-45.empty')} headingLevel={3} icon="check" />
          ) : (
            <ul className="pa-q-list">
              {queue.openReviews.map((r) => (
                <li key={r.reviewId}>
                  <p>
                    <code className="pa-mono">{r.reviewId.slice(0, 8)}</code> · {r.reviewKind.replace(/_/g, ' ')}
                  </p>
                  <p className="pa-q-meta">
                    {t('E-45.open.started', { at: when(r.startedAt) })}
                    {r.reservedUntil === null ? '' : ` · ${t('E-45.open.reserved', { at: when(r.reservedUntil) })}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Challenge assignments as the second Referee, with their decision dates. */}
        <Card title={t('E-45.challenges.title')} headingLevel={2}>
          {queue.challengeAssignments.length === 0 ? (
            <EmptyState title={t('E-45.empty')} headingLevel={3} icon="check" />
          ) : (
            <ul className="pa-q-list">
              {queue.challengeAssignments.map((c) => (
                <li key={c.challengeId}>
                  <p>
                    <code className="pa-mono">{c.ref}</code>{' '}
                    <StatusChip tone={challengeTone(c.status)}>{c.status.replace(/_/g, ' ')}</StatusChip>
                  </p>
                  {c.dueAt === null ? null : (
                    <p className="pa-q-meta">{t('E-45.challenges.due', { at: when(c.dueAt) })}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t('E-45.qualifications.title')} headingLevel={2}>
          {queue.qualifications.length === 0 ? (
            <EmptyState title={t('E-45.empty')} headingLevel={3} />
          ) : (
            <ul className="pa-q-list">
              {queue.qualifications.map((q) => (
                <li key={q.qualificationId}>
                  <p>
                    <code className="pa-mono">{q.fieldId}</code> · {q.status.replace(/_/g, ' ')}
                  </p>
                  <p className="pa-q-meta">
                    {q.lastCalibratedAt === null ? '–' : t('E-45.qualifications.calibrated', { at: when(q.lastCalibratedAt) })}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t('E-45.record.title')} headingLevel={2}>
          <ul className="pa-q-list">
            <li>{t('E-45.record.decided', { n: queue.record.decided90d })}</li>
            <li>{t('E-45.record.reversed', { n: queue.record.reversed90d })}</li>
            <li>
              {t('E-45.record.reversalRate')}:{' '}
              {rate === null
                ? t('L-11.figure.insufficient')
                : `${(rate.value * 100).toFixed(1)}% · ${t('L-11.figure.ci', {
                    low: (rate.low * 100).toFixed(1),
                    high: (rate.high * 100).toFixed(1),
                  })} · ${t('L-11.figure.n', { n: queue.record.challenges90d })}`}
            </li>
            <li>{t('E-45.reviewsToday', { n: queue.reviewsLast24h })}</li>
          </ul>
          <Gate
            commitment="C4"
            as="div"
            live={<p>{t('E-45.record.gate')}</p>}
            prelive={<p>{t('E-45.record.gatePre')}</p>}
          />
        </Card>

        <Card title={t('E-45.calibration.title')} headingLevel={2}>
          {queue.upcomingCalibration.length === 0 ? (
            <EmptyState title={t('E-22.empty')} headingLevel={3} />
          ) : (
            <ul className="pa-q-list">
              {queue.upcomingCalibration.map((c) => (
                <li key={c.roundId}>
                  {c.purpose.replace(/_/g, ' ')} · {c.status.replace(/_/g, ' ')}
                </li>
              ))}
            </ul>
          )}
          <p className="pa-q-actions">
            <Link href="/record/reviews" arrow>
              {t('E-26.header.title')}
            </Link>
          </p>
        </Card>
      </div>
    </AppSurfaceShell>
  );
}
