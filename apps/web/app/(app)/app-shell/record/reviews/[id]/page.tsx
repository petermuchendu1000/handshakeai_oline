import type { Metadata } from 'next';
import { GetReviewDetail } from '@pantheons/contracts/quality';
import { Banner, Button, Card, EmptyState, Gate, Link, PageHeader, StatusChip, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { Issues, MetaList, Unavailable, bandLabel } from '../../../../../_quality/parts';
import { challengeTone } from '../../../../../_quality/tones';
import { t } from '../../../../../_quality/messages';

/**
 * E-27 Review detail and evidence, `/record/reviews/:id` (16 §5.2 `quality.GetReviewDetail`). The evidence is
 * the page: the Referee's reason, the clause applied, the Standard version in force when the work was
 * submitted (C3), and each issue with its severity and thread (P2 — every verdict carries its evidence).
 * The Referee appears as a field-qualified label, never a personal name.
 *
 * The challenge route (C10) is given the same weight as reading the review: while the window is open,
 * "Challenge this review" is a primary action with the plain explanation of who decides it, and the copy never
 * discourages it. When the window has closed, the page says so with a date and still offers a human route.
 */
export const pageId = 'E-27';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-27.header.title') };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const path = `/record/reviews/${id}`;
  const { actor } = await requireActor(path);
  const result = await runQuery(GetReviewDetail, actor, { reviewId: id });
  const title = t('E-27.header.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok) {
    return (
      <AppSurfaceShell title={title} currentHref="/record">
        <PageHeader title={title} />
        {result.error.code === 'QUALITY.NOT_FOUND' ? (
          <EmptyState title={t('E-27.notFound')} action={<Button href="/record/reviews">{t('E-28.back')}</Button>} />
        ) : (
          <Unavailable title={t('E-27.unavailable')} retryHref={path} supportHref="/help" />
        )}
      </AppSurfaceShell>
    );
  }

  const review = result.value;
  const challengeHref = `${path}/challenge`;

  return (
    <AppSurfaceShell title={title} currentHref="/record">
      <PageHeader
        title={title}
        lede={t('E-27.evidence.referee', { label: review.refereeLabel })}
        {...(review.challengeWindowOpen
          ? { action: <Button href={challengeHref}>{t('E-27.challenge.start')}</Button> }
          : {})}
      />

      {/* The window is stated as an absolute date, never a countdown (P5). */}
      {review.challengeWindowOpen && review.challengeWindowClosesAt !== null ? (
        <Banner tone="review" live="polite">
          {t('E-27.challengeWindow.open', { closesAt: when(review.challengeWindowClosesAt) })}
        </Banner>
      ) : null}
      {!review.challengeWindowOpen && review.challenge === null ? (
        <Banner tone="notice" live="polite">
          {t('E-27.challengeWindow.closed')}
        </Banner>
      ) : null}

      <div className="pa-q-stack">
        <Card title={t('E-27.evidence.title')} headingLevel={2}>
          <MetaList
            label={t('E-27.evidence.title')}
            rows={[
              [t('E-27.outcome'), review.outcomeType === null ? review.decision.replace(/_/g, ' ') : review.outcomeType.replace(/_/g, ' ')],
              [t('E-26.band'), review.band === null ? '—' : bandLabel(review.band, 0)],
              [t('E-27.evidence.decidedBy'), t('E-27.evidence.referee', { label: review.refereeLabel })],
              [t('E-27.evidence.field'), <code className="pa-mono" key="field">{review.fieldId}</code>],
              [t('E-27.evidence.version'), <code className="pa-mono" key="std">{review.standardVersionId}</code>],
              [t('E-26.reviews.decidedAt'), <time dateTime={review.decidedAt} key="at">{when(review.decidedAt)}</time>],
            ]}
          />
          {review.coverMessage === null ? null : (
            <>
              <p className="pa-q-tile__label">{t('E-27.coverMessage')}</p>
              <p>{review.coverMessage}</p>
            </>
          )}
          {review.isAdjacentField ? <p className="pa-q-meta">{t('E-27.evidence.adjacentField')}</p> : null}
        </Card>

        <Card title={t('E-27.issues.title')} headingLevel={2}>
          <Issues issues={review.issues} timeZone={actor.timeZone} emptyTitle={t('E-27.issues.title')} />
        </Card>

        <Card title={t('E-27.timeline.title')} headingLevel={2}>
          {review.timeline.length === 0 ? (
            <EmptyState title={t('E-27.timeline.title')} headingLevel={3} icon="clock" />
          ) : (
            <ol className="pa-q-steps">
              {review.timeline.map((e, i) => (
                <li key={`${e.kind}-${i}`}>
                  {e.kind.replace(/_/g, ' ')} · <time dateTime={e.at}>{when(e.at)}</time>
                </li>
              ))}
            </ol>
          )}
        </Card>

        {/* C10: the challenge surface, stated plainly and never as a last resort. */}
        <Card title={t('E-28.header.title')} headingLevel={2}>
          <p>{t('E-28.header.lede')}</p>
          <p>{t('E-27.challenge.how')}</p>
          <Gate
            commitment="C10"
            as="div"
            live={<p>{t('E-28.noPenalty.gate')}</p>}
            prelive={<p>{t('E-28.noPenalty.gatePre')}</p>}
          />
          <p className="pa-q-actions">
            {review.challenge === null ? (
              <Button href={challengeHref} variant={review.challengeWindowOpen ? 'primary' : 'secondary'}>
                {review.challengeWindowOpen ? t('E-27.challenge.start') : t('E-28.header.title')}
              </Button>
            ) : (
              <>
                <code className="pa-mono">{review.challenge.ref}</code>
                <StatusChip tone={challengeTone(review.challenge.status)}>{review.challenge.status.replace(/_/g, ' ')}</StatusChip>
                <Link href={challengeHref} arrow>
                  {t('E-27.challenge.open')}
                </Link>
              </>
            )}
          </p>
        </Card>
      </div>
    </AppSurfaceShell>
  );
}
