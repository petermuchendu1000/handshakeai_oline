import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GetAppealCase } from '@pantheons/contracts/standing';
import { Banner, Button, Card, Field, Radio, Select, Textarea, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t } from '../_lib/messages';
import { publishDecisionAction, saveDecisionAction } from '../actions';
import '../_lib/standing.css';

/**
 * A-25 Appeal decision (`/appeals/:id`): the original decision and its snapshot, the practitioner's statement and
 * per-reason responses, and the decision panel. Reasoning is published to the practitioner verbatim; publishing is
 * irreversible. The assigned reviewer or the lead; never an excluded user (18 §5.2, A-25).
 */
export const pageId = 'A-25';

export const metadata: Metadata = { title: t('A-25.header.title') };

type Params = Promise<{ id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { id } = await params;
  const { actor, view } = await requireActor(`/appeals/${id}`);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(`/appeals/${id}`)}`);
  const sp = await searchParams;
  const result = await runQuery(GetAppealCase, actor, { appealId: id });
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const title = t('A-25.header.title');

  if (!result.ok || !result.value) {
    return (
      <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/appeals">
        <Banner tone="notice">{t('A-25.notFound')}</Banner>
      </OpsSurfaceShell>
    );
  }
  const c = result.value;
  const reasons = c.review?.reasons ?? [];
  const draft = c.draft;

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/appeals">
      <PageHeaderLike title={`${title} · ${c.appeal.ref}`} lede={t('A-25.header.lede')} />

      {sp['notice'] === 'saved' ? <Banner tone="standing">{t('A-25.saved', { time: '' })}</Banner> : null}
      {sp['notice'] === 'published' || c.published ? <Banner tone="standing">{t('A-25.published')}</Banner> : null}
      {sp['error'] ? <Banner tone="restricted">{t(`errors.${sp['error']}` as 'errors.generic', { ref: String(sp['ref'] ?? '—') })}</Banner> : null}

      <Card title={t('A-25.original.title')}>
        {c.original ? <p className="pa-muted">{c.original.ref} · {c.original.action} · {c.original.reasonCode}</p> : null}
        {c.original?.reasoning ? (
          <>
            <h4>{t('A-25.original.snapshot')}</h4>
            <p className="pa-reasoning">{c.original.reasoning}</p>
          </>
        ) : null}
      </Card>

      <Card title={t('A-25.statement.title')}>
        {c.appeal.lateReason ? <Banner tone="notice">{t('A-25.statement.late', { reason: c.appeal.lateReason })}</Banner> : null}
        {c.appeal.statement ? <p>{c.appeal.statement}</p> : null}
        <h4>{t('A-25.responses.title')}</h4>
        <ul>{c.responses.map((r) => <li key={r.position}><strong>{t('E-43.reasoning.reason', { n: r.position })}</strong> · {r.stance}{r.text ? ` — ${r.text}` : ''}</li>)}</ul>
      </Card>

      {c.exclusions.length > 0 ? (
        <Card title={t('A-25.exclusions.title')}>
          <ul>{c.exclusions.map((e) => <li key={e.userId}>{e.rule}</li>)}</ul>
        </Card>
      ) : null}

      {c.published ? null : (
        <form action={publishDecisionAction}>
          <input type="hidden" name="appealId" value={id} />
          <input type="hidden" name="lockVersion" value={String(draft?.lockVersion ?? 0)} />
          <Card title={t('A-25.decision.title')}>
            <Field label={t('A-25.decision.outcome')}>
              <Select name="outcome" defaultValue={draft?.outcome ?? ''}>
                <option value="">—</option>
                <option value="upheld">{t('A-25.decision.outcome.upheld')}</option>
                <option value="partly_upheld">{t('A-25.decision.outcome.partly_upheld')}</option>
                <option value="overturned">{t('A-25.decision.outcome.overturned')}</option>
              </Select>
            </Field>
            <Field label={t('A-25.decision.grounds')}>
              <Select name="grounds" defaultValue={draft?.grounds ?? ''}>
                <option value="">—</option>
                <option value="merits">{t('A-25.decision.grounds.merits')}</option>
                <option value="process">{t('A-25.decision.grounds.process')}</option>
              </Select>
            </Field>
            {reasons.map((reason) => (
              <fieldset key={reason.position} className="pa-finding">
                <legend>{t('A-25.decision.finding', { n: reason.position })}{reason.sentence ? ` — ${reason.sentence}` : ''}</legend>
                <input type="hidden" name="finding_position" value={reason.position} />
                <Radio name={`finding_${reason.position}`} value="upheld" label={t('E-43.reasoning.finding.upheld')} defaultChecked={draft?.findings.find((f) => f.position === reason.position)?.finding === 'upheld'} />
                <Radio name={`finding_${reason.position}`} value="not_upheld" label={t('E-43.reasoning.finding.not_upheld')} defaultChecked={draft?.findings.find((f) => f.position === reason.position)?.finding === 'not_upheld'} />
                <Field label={t('A-25.decision.reasoning')}>
                  <Textarea name={`finding_reasoning_${reason.position}`} rows={2} defaultValue={draft?.findings.find((f) => f.position === reason.position)?.reasoning ?? ''} />
                </Field>
              </fieldset>
            ))}
            <Field label={t('A-25.decision.reasoning')}>
              <Textarea name="reasoning" rows={6} defaultValue={draft?.reasoning ?? ''} />
            </Field>
            <Field label={t('A-25.decision.nextSteps')}>
              <Textarea name="nextSteps" rows={3} defaultValue={draft?.nextSteps ?? ''} />
            </Field>
            <input type="hidden" name="breachExplanation" value="" />
            <div className="pa-respond">
              <Button type="submit" variant="tertiary" formAction={saveDecisionAction}>{t('A-25.decision.save')}</Button>
              <Button type="submit" variant="primary">{t('A-25.decision.publish')}</Button>
            </div>
            <p className="pa-muted">{t('A-25.decision.publishNote')}</p>
          </Card>
        </form>
      )}
    </OpsSurfaceShell>
  );
}

function PageHeaderLike({ title, lede }: { title: string; lede: string }) {
  return (
    <div className="pa-page-header">
      <div className="pa-page-header__row">
        <div>
          <h1 className="pa-h1">{title}</h1>
          <p className="pa-page-header__lede">{lede}</p>
        </div>
      </div>
    </div>
  );
}
