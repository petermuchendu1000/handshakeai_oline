import type { Metadata } from 'next';
import { GetAppealOutcome } from '@pantheons/contracts/standing';
import { Banner, Button, Card, Field, Radio, StatusChip, Textarea, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { StandingTimeline } from '../../../_lib/components';
import { t } from '../../../_lib/messages';
import { recordOutcomeFeedbackAction } from '../actions';

/**
 * E-43 Review outcome (`/standing/reviews/:key/outcome`): the outcome, the reviewer's reasoning published verbatim,
 * what changes for access and the record, and a clarity-feedback form that never changes the decision (18 §5.2).
 */
export const pageId = 'E-43';

export const metadata: Metadata = { title: t('E-43.header.eyebrow') };

type Params = Promise<{ id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;
const HERO = { overturned: 'E-43.hero.overturned', partly_upheld: 'E-43.hero.partly_upheld', upheld: 'E-43.hero.upheld' } as const;
const TONE = { overturned: 'standing', partly_upheld: 'review', upheld: 'restricted' } as const;

export default async function Page({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { id } = await params;
  const sp = await searchParams;
  const { actor } = await requireActor(`/standing/reviews/${id}/outcome`);
  const result = await runQuery(GetAppealOutcome, actor, { subjectKey: id });
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok || !result.value || result.value.decisions.length === 0) {
    return (
      <AppSurfaceShell title={t('E-43.header.eyebrow')} currentHref="/standing">
        <Banner tone="notice">{t('E-43.notFound')}</Banner>
      </AppSurfaceShell>
    );
  }

  const o = result.value;
  const latest = o.decisions[o.decisions.length - 1]!;
  const inFavour = latest.outcome === 'overturned';

  return (
    <AppSurfaceShell title={t(HERO[latest.outcome])} currentHref="/standing">
      <div className="pa-page-header">
        <div className="pa-page-header__row">
          <div>
            <p className="pa-eyebrow">{t('E-43.header.eyebrow', { ref: latest.ref })}</p>
            <h1 className="pa-h1">{t(HERO[latest.outcome])}</h1>
            <p className="pa-page-header__lede">{t('E-43.hero.subline', { date: when(latest.decidedAt), role: latest.decidedByRole ?? '—' })}</p>
          </div>
        </div>
      </div>

      {sp['notice'] === 'feedback' ? <Banner tone="standing">{t('E-43.feedback.done')}</Banner> : null}

      <Card title={t('component.standing.timeline.title')}>
        <StandingTimeline nodes={o.timeline} timeZone={actor.timeZone} />
      </Card>

      {o.decisions.map((decision) => (
        <Card key={decision.appealId} title={`${t('E-43.reasoning.title')}${o.decisions.length > 1 ? ` · ${decision.ref}` : ''}`}>
          {decision.reasoning ? <p className="pa-reasoning">{decision.reasoning}</p> : null}
          {decision.findings.map((f) => (
            <div key={f.position} className="pa-finding">
              <h4>
                {t('E-43.reasoning.reason', { n: f.position })} · <StatusChip tone={f.finding === 'upheld' ? 'restricted' : 'standing'}>{t(`E-43.reasoning.finding.${f.finding}`)}</StatusChip>
              </h4>
              {f.reasonSentence ? <p className="pa-muted">{f.reasonSentence}</p> : null}
              {f.reasoning ? <p>{f.reasoning}</p> : null}
            </div>
          ))}
          {decision.nextSteps ? (
            <>
              <h4>{t('E-43.nextSteps.title')}</h4>
              <p>{decision.nextSteps}</p>
            </>
          ) : null}
        </Card>
      ))}

      <Card title={t('E-43.changes.title')}>
        {o.restrictions.filter((r) => r.status === 'active').length === 0 ? (
          <p><StatusChip tone="standing">{t('E-43.changes.restrictionsLifted')}</StatusChip></p>
        ) : (
          <ul>{o.restrictions.filter((r) => r.status === 'active').map((r, i) => <li key={i}><StatusChip tone="restricted">{t('E-43.changes.restrictionKept', { scope: r.scope })}</StatusChip></li>)}</ul>
        )}
      </Card>

      <Card title={t('E-43.still.title')}>
        <ul className="pa-rights">
          {o.furtherReviewAvailable ? <li><a href={`/standing/reviews/${id}/appeal`}>{t('E-43.still.furtherReview')}</a></li> : null}
          <li><a href="/settings/profile">{t('E-43.still.data')}</a></li>
          <li><a href="/record">{t('E-43.still.reference')}</a></li>
        </ul>
      </Card>

      <Card title={t('E-43.feedback.title')}>
        <p className="pa-muted">{t('E-43.feedback.body')}</p>
        {latest.feedbackGiven ? (
          <p><StatusChip tone="standing">{t('E-43.feedback.done')}</StatusChip></p>
        ) : (
          <form action={recordOutcomeFeedbackAction}>
            <input type="hidden" name="appealId" value={latest.appealId} />
            <input type="hidden" name="subjectKey" value={id} />
            <fieldset className="pa-stance">
              {[1, 2, 3, 4, 5].map((n) => <Radio key={n} name="clarityScore" value={String(n)} label={t('E-43.feedback.score', { n })} />)}
            </fieldset>
            <Field label={t('E-43.feedback.title')}>
              <Textarea name="comment" rows={2} maxLength={2000} />
            </Field>
            <Button type="submit" variant="secondary">{t('E-43.feedback.submit')}</Button>
          </form>
        )}
      </Card>

      <div className="pa-respond">
        {inFavour ? <Button href="/briefs" variant="primary">{t('E-43.backToBriefs')}</Button> : o.furtherReviewAvailable ? <Button href={`/standing/reviews/${id}/appeal`} variant="secondary">{t('E-43.furtherReview.action')}</Button> : null}
      </div>
    </AppSurfaceShell>
  );
}
