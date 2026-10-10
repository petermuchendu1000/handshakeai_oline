import type { Metadata } from 'next';
import { GetChallenge } from '@pantheons/contracts/quality';
import { Banner, Button, Card, EmptyState, Gate, Link, PageHeader, StatusChip, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { MetaList, Unavailable } from '../../../../../../_quality/parts';
import { challengePointTone, challengeTone } from '../../../../../../_quality/tones';
import { t } from '../../../../../../_quality/messages';

/**
 * E-28 Challenge a review, `/record/reviews/:id/challenge` (16 §5.2 `quality.GetChallenge`). This is the C10
 * surface: a decisive review is contested in writing, and a second Referee qualified in the field who was not
 * involved decides it within a stated window and must address each point raised.
 *
 * The page is written so that the route to challenge is obvious and never discouraging: "How this works" comes
 * before anything the practitioner has to do, the no-penalty line is a gated commitment claim rather than
 * reassurance we have not earned, a missed decision date is stated as our failure (with the QA lead notified),
 * and the original Referee is never named to the challenger beyond the redacted label the query returns.
 */
export const pageId = 'E-28';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-28.header.title') };

const POINT_OUTCOME = {
  upheld: 'E-28.point.upheld',
  revised: 'E-28.point.revised',
  overturned: 'E-28.point.overturned',
} as const;

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const reviewPath = `/record/reviews/${id}`;
  const path = `${reviewPath}/challenge`;
  const { actor } = await requireActor(path);
  const result = await runQuery(GetChallenge, actor, { reviewId: id });
  const title = t('E-28.header.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok) {
    return (
      <AppSurfaceShell title={title} currentHref="/record">
        <PageHeader title={title} />
        <Unavailable title={t('E-28.unavailable')} retryHref={path} supportHref="/help" />
      </AppSurfaceShell>
    );
  }

  const challenge = result.value;

  /** How a challenge is decided, shown before the practitioner is asked to do anything. */
  const howItWorks = (
    <Card title={t('E-28.how.title')} headingLevel={2}>
      <ol className="pa-q-steps">
        <li>{t('E-28.how.step1')}</li>
        <li>{t('E-28.how.step2')}</li>
        <li>{t('E-28.how.step3')}</li>
        <li>{t('E-28.how.step4')}</li>
      </ol>
      <Gate
        commitment="C10"
        as="div"
        live={<p>{t('E-28.noPenalty.gate')}</p>}
        prelive={<p>{t('E-28.noPenalty.gatePre')}</p>}
      />
    </Card>
  );

  if (challenge === null) {
    return (
      <AppSurfaceShell title={title} currentHref="/record">
        <PageHeader title={title} lede={t('E-28.header.lede')} />
        <div className="pa-q-stack">
          {howItWorks}
          <Card title={t('E-28.none.title')} headingLevel={2}>
            <p>{t('E-28.none.body')}</p>
            <p className="pa-q-actions">
              <Link href={reviewPath} arrow>
                {t('E-28.back')}
              </Link>
            </p>
          </Card>
        </div>
      </AppSurfaceShell>
    );
  }

  const statusKey =
    challenge.status === 'decided'
      ? 'E-28.status.decided'
      : challenge.status === 'assigned'
        ? 'E-28.status.assigned'
        : challenge.status === 'submitted'
          ? 'E-28.status.submitted'
          : 'E-28.status.draft';

  return (
    <AppSurfaceShell title={title} currentHref="/record">
      <PageHeader
        title={title}
        eyebrow={challenge.ref}
        lede={t('E-28.header.lede')}
        action={<Button href={reviewPath} variant="secondary">{t('E-28.back')}</Button>}
      />

      {challenge.slaStatus === 'breached' ? (
        <Banner tone="notice" live="polite">
          {t('E-28.slaLate')}
        </Banner>
      ) : null}

      <div className="pa-q-stack">
        {howItWorks}

        <Card title={t('E-28.header.title')} headingLevel={2}>
          <p>
            <StatusChip tone={challengeTone(challenge.status)}>{t(statusKey)}</StatusChip>
          </p>
          <MetaList
            label={t('E-28.header.title')}
            rows={[
              [t('E-28.label.window'), <time dateTime={challenge.windowClosesAt} key="w">{when(challenge.windowClosesAt)}</time>],
              [
                t('E-28.label.due'),
                challenge.dueAt === null ? '' : <time dateTime={challenge.dueAt} key="d">{when(challenge.dueAt)}</time>,
              ],
              [t('E-28.label.secondReferee'), challenge.secondRefereeLabel ?? ''],
              [t('E-28.label.assignmentRule'), challenge.assignmentRule ?? ''],
            ]}
          />
          {challenge.statement === null ? null : (
            <>
              <p className="pa-q-tile__label">{t('E-28.statement')}</p>
              <p>{challenge.statement}</p>
            </>
          )}
        </Card>

        <Card title={t('E-28.points.title')} headingLevel={2}>
          {challenge.points.length === 0 ? (
            <EmptyState title={t('E-28.points.empty')} headingLevel={3} />
          ) : (
            <ul className="pa-q-list">
              {challenge.points.map((p) => (
                <li key={p.pointId}>
                  <p>
                    {p.pointKind.replace(/_/g, ' ')}
                    {p.criterionKey === null ? '' : ` · ${p.criterionKey}`}
                  </p>
                  <p className="pa-q-meta">
                    {p.outcome === null ? (
                      t('E-28.point.pending')
                    ) : (
                      <StatusChip tone={challengePointTone(p.outcome)}>{t(POINT_OUTCOME[p.outcome])}</StatusChip>
                    )}
                  </p>
                  {p.outcomeReasoning === null ? null : <p>{p.outcomeReasoning}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        {challenge.decision === null ? null : (
          <Card title={t('E-28.decision.title')} headingLevel={2}>
            <MetaList
              label={t('E-28.decision.title')}
              rows={[
                [t('A-14.col.outcome'), challenge.decision.outcome.replace(/_/g, ' ')],
                [t('E-27.outcome'), challenge.decision.newDecision ?? ''],
                [t('E-26.band'), challenge.decision.newBand ?? ''],
                [
                  t('E-26.reviews.decidedAt'),
                  challenge.decidedAt === null ? '' : <time dateTime={challenge.decidedAt} key="at">{when(challenge.decidedAt)}</time>,
                ],
              ]}
            />
          </Card>
        )}
      </div>
    </AppSurfaceShell>
  );
}
