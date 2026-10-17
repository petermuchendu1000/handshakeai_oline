import type { Metadata } from 'next';
import { GetAppealDraft } from '@pantheons/contracts/standing';
import { Banner, Button, Card, Field, Radio, Textarea, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t } from '../../../_lib/messages';
import { saveDraftAction, submitAppealAction } from './actions';
import '../../../_lib/standing.css';

/**
 * E-42 Request a review (`/standing/reviews/:key/appeal`): respond to each reason (agree / disagree / partly) with a
 * free-text statement, say who reads it and by when, and send. JS-off: the form posts to the Server Action, and
 * "Save draft" keeps the responses so a session can resume (18 §2.2). The subject key is arv_… or dcr_….
 */
export const pageId = 'E-42';

export const metadata: Metadata = { title: t('E-42.header.title') };

type Params = Promise<{ id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { id } = await params;
  const sp = await searchParams;
  const { actor } = await requireActor(`/standing/reviews/${id}/appeal`);
  const subject = { type: id.startsWith('dcr_') ? ('decision' as const) : ('account_review' as const), id };
  const result = await runQuery(GetAppealDraft, actor, { subject, reviewLevel: 1 });
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok || !result.value) {
    return (
      <AppSurfaceShell title={t('E-42.header.title')} currentHref="/standing">
        <Banner tone="notice">{t('E-42.notFound')}</Banner>
      </AppSurfaceShell>
    );
  }
  const d = result.value;

  if (sp['notice'] === 'sent' && d.existingAppeal) {
    return (
      <AppSurfaceShell title={t('E-42.header.title')} currentHref="/standing">
        <Card title={t('E-42.sent.title')}>
          <p>{t('E-42.sent.body', { ref: d.existingAppeal.ref, date: when(d.existingAppeal.decisionDueAt) })}</p>
          <p className="pa-muted">{t('E-42.sent.addInfo')}</p>
          <Button href={`/standing/reviews/${id}`} variant="primary">{t('E-39.open.action')}</Button>
        </Card>
      </AppSurfaceShell>
    );
  }
  if (d.existingAppeal && d.existingAppeal.status !== 'draft') {
    return (
      <AppSurfaceShell title={t('E-42.header.title')} currentHref="/standing">
        <Banner tone="review">{t('E-42.already')}</Banner>
        <Button href={`/standing/reviews/${id}`} variant="primary">{t('E-39.open.action')}</Button>
      </AppSurfaceShell>
    );
  }

  const savedResponses = (d.draft?.content?.['responses'] as { position: number; stance: string; text?: string }[] | undefined) ?? [];
  const savedStatement = (d.draft?.content?.['statement'] as string | null | undefined) ?? '';
  const stanceOf = (pos: number) => savedResponses.find((r) => r.position === pos)?.stance ?? 'disagree';
  const textOf = (pos: number) => savedResponses.find((r) => r.position === pos)?.text ?? '';

  return (
    <AppSurfaceShell title={t('E-42.header.title')} currentHref="/standing">
      <div className="pa-page-header">
        <div className="pa-page-header__row">
          <div>
            <p className="pa-eyebrow">{t('E-42.header.eyebrow', { ref: d.subjectRef ?? '' })}</p>
            <h1 className="pa-h1">{t('E-42.header.title')}</h1>
            <p className="pa-page-header__lede">{t('E-42.header.lede')}</p>
          </div>
        </div>
      </div>

      {sp['notice'] === 'saved' ? <Banner tone="standing">{t('E-42.saved', { time: d.draft ? when(d.draft.savedAt) : '' })}</Banner> : null}
      {sp['error'] ? <Banner tone="restricted">{t(`errors.${sp['error']}` as 'errors.standingGeneric', { ref: String(sp['ref'] ?? '–') })}</Banner> : null}

      <form action={submitAppealAction}>
        <input type="hidden" name="subjectKey" value={id} />
        <input type="hidden" name="revision" value={String(d.draft?.revision ?? 0)} />

        <h2 className="pa-h2">{t('E-42.step.respond')} <span className="pa-muted">· {t('E-42.step.meta')}</span></h2>
        {d.reasons.map((reason) => (
          <Card key={reason.position} title={`${t('component.standing.evidence.reason')} ${reason.position}`}>
            {reason.sentence ? <p>{reason.sentence}</p> : null}
            <input type="hidden" name="position" value={reason.position} />
            <fieldset className="pa-stance">
              <Radio name={`stance_${reason.position}`} value="agree" label={t('E-42.stance.agree')} defaultChecked={stanceOf(reason.position) === 'agree'} />
              <Radio name={`stance_${reason.position}`} value="disagree" label={t('E-42.stance.disagree')} defaultChecked={stanceOf(reason.position) === 'disagree'} />
              <Radio name={`stance_${reason.position}`} value="partly" label={t('E-42.stance.partly')} defaultChecked={stanceOf(reason.position) === 'partly'} />
            </fieldset>
            <Field label={t('E-42.response.label')} hint={t('E-42.response.guidance')}>
              <Textarea name={`text_${reason.position}`} rows={4} maxLength={d.limits?.maxChars ?? 5000} defaultValue={textOf(reason.position)} />
            </Field>
          </Card>
        ))}

        <Field label={t('E-42.statement.label')}>
          <Textarea name="statement" rows={4} maxLength={d.limits?.maxChars ?? 5000} defaultValue={savedStatement} />
        </Field>

        {d.isLate ? (
          <Field label={t('E-42.lateReason.label')}>
            <Textarea name="lateReason" rows={2} required />
          </Field>
        ) : null}

        <Card title={t('E-42.who.title')}>
          <p>{t('E-42.who.body', { date: d.decisionDueIfSentNow ? when(d.decisionDueIfSentNow) : '–' })}</p>
          <label className="pa-checkbox"><input type="checkbox" name="wantsCall" /> {t('E-42.wantsCall')}</label>
        </Card>

        <div className="pa-respond">
          <Button type="submit" variant="primary">{t('E-42.send')}</Button>
          <Button type="submit" variant="tertiary" formAction={saveDraftAction}>{t('A-25.decision.save')}</Button>
        </div>
      </form>
    </AppSurfaceShell>
  );
}
