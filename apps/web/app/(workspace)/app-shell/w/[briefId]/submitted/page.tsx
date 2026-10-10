import type { Metadata } from 'next';
import { Banner, Button, Card, Field, Input, MoneyAmount, formatDuration, formatEstimate } from '@pantheons/ui';
import { GetSubmissionConfirmation } from '@pantheons/contracts/work';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { t } from '@/i18n/messages';
import { WorkspaceSurfaceShell } from '@/shells/surface-shells';
import { correctTimeAction, reserveNextBriefAction } from '../../../../_actions';

/** W-06 Submission confirmation (not a modal, so it is linkable and survives reload). */
export const pageId = 'W-06';
export const metadata: Metadata = { title: t('W-06.header.title') };

type Params = Promise<{ briefId: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { briefId } = await params;
  const sp = await searchParams;
  const { actor } = await requireActor(`/w/${briefId}/submitted`);
  const r = await runQuery(GetSubmissionConfirmation, actor, { briefId });
  if (!r.ok) {
    return (
      <WorkspaceSurfaceShell title={t('W-06.header.title')} briefRef={briefId}>
        <div className="pa-ws-centered">
          <Banner tone="notice">{t('work.action.submitError', { code: r.error.code })}</Banner>
          <Button href="/home" variant="secondary">{t('W-06.actions.done')}</Button>
        </div>
      </WorkspaceSurfaceShell>
    );
  }
  const c = r.value;
  const isQual = c.purpose === 'qualification';
  const reported = sp['reported'] === '1';
  const over = c.time.overEstimateSeconds > 0;
  return (
    <WorkspaceSurfaceShell title={t('W-06.header.title')} briefRef={c.ref}>
      <div className="pa-ws-centered">
        <h1 className="pa-h2" tabIndex={-1}>
          {reported ? t('W-06.reported.title') : isQual ? t('W-06.qualification.title') : t('W-06.status.received')}
        </h1>
        {reported ? <p>{t('W-06.reported.body')}</p> : null}
        {sp['corrected'] === '1' ? <Banner tone="standing">{t('W-06.time.underReview', { duration: formatDuration(c.time.totalSeconds), reason: '' })}</Banner> : null}
        {typeof sp['error'] === 'string' ? <Banner tone="notice">{t('work.action.correctionError', { code: sp['error'] })}</Banner> : null}

        <Card title={t('W-06.time.title')}>
          <p className="pa-mono">{t('W-06.time.logged', { duration: formatDuration(c.time.totalSeconds) })}</p>
          <p>{t('W-06.time.estimate', { range: formatEstimate(c.time.estimate.minSeconds, c.time.estimate.maxSeconds) })}</p>
          {over ? <p>{t('W-06.time.over', { over: formatDuration(c.time.overEstimateSeconds) })}</p> : null}
          {c.time.addedSeconds > 0 ? <p>{t('W-06.time.added', { duration: formatDuration(c.time.addedSeconds) })}</p> : null}
          {c.correctionWindowOpen && c.sessionId && c.submission ? (
            <details>
              <summary className="pa-link">{t('W-06.time.correct')}</summary>
              <form action={correctTimeAction} className="pa-ws-report-grid">
                <input type="hidden" name="briefId" value={briefId} />
                <input type="hidden" name="submissionId" value={c.submission.submissionId} />
                <Field label={t('W-06.time.hours')}><Input name="hours" type="number" min={0} max={24} defaultValue={Math.floor(c.time.totalSeconds / 3600)} /></Field>
                <Field label={t('W-06.time.minutes')}><Input name="minutes" type="number" min={0} max={59} defaultValue={Math.floor((c.time.totalSeconds % 3600) / 60)} /></Field>
                <Field label={t('W-06.time.reason')} hint={t('W-06.time.reasonHint')} required><Input name="reason" minLength={10} maxLength={280} required /></Field>
                <Button type="submit" variant="secondary">{t('W-06.time.save')}</Button>
              </form>
            </details>
          ) : null}
        </Card>

        <Card title={t('W-06.pay.title')}>
          <p>
            <MoneyAmount amountMinor={c.rate.amountMinor} currency={c.rate.currency} per={c.rate.unit} />
          </p>
          <p className="pa-ws-report-tile__help">{t('W-06.pay.unavailable')}</p>
        </Card>

        {isQual ? (
          <Card title={t('W-06.next.title')}><p>{t('W-06.qualification.body')}</p></Card>
        ) : (
          <Card title={t('W-06.next.title')}>
            <ul>
              <li>{t('W-06.next.review')}</li>
              <li>{t('W-06.next.rework')}</li>
              <li>{t('W-06.next.record')}</li>
            </ul>
          </Card>
        )}

        <p className="pa-ws-report-tile__help">{t('W-06.session.summary', { briefs: c.today.briefs, duration: formatDuration(c.today.totalSeconds) })}</p>

        <div className="pa-ws-worklog">
          {c.engagementId && !isQual ? (
            <form action={reserveNextBriefAction}>
              <input type="hidden" name="engagementId" value={c.engagementId} />
              <Button type="submit" variant="primary">{t('W-06.actions.next')}</Button>
            </form>
          ) : null}
          {c.engagementId ? <Button href={`/engagements/${c.engagementId}`} variant="secondary">{t('W-06.actions.engagement')}</Button> : null}
          <Button href="/home" variant="tertiary">{t('W-06.actions.done')}</Button>
        </div>
      </div>
    </WorkspaceSurfaceShell>
  );
}
