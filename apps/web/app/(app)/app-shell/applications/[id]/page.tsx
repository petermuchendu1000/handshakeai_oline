import type { Metadata } from 'next';
import { GetApplicationStatus } from '@pantheons/contracts/vetting';
import { Button, Card, EmptyState, Field, PageHeader, Textarea, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { AppStatusChip, ChecklistStepper, Outcome, OutcomeChip } from '../../_vetting/parts';
import { provideInformationAction, withdrawApplicationAction } from '../../_vetting/actions';
import { t } from '../../_vetting/messages';

/**
 * E-05 Application, `/applications/:id`. The practitioner's own view: their steps, what has happened, the decision
 * when there is one (C8: outcome, what would change, the role that decided, and the review or challenge route),
 * and the respond box when a reviewer has asked for one thing (the decision clock is paused meanwhile).
 */
export const pageId = 'E-05';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-05.list.title') };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const query = await searchParams;
  const { actor } = await requireActor(`/applications/${id}`);
  const result = await runQuery(GetApplicationStatus, actor, { applicationId: id });
  const app = result.ok ? result.value : null;
  const tz = actor.timeZone;
  const when = (iso: string | null) => (iso ? formatDate(iso, { timeZone: tz }) : '—');

  if (!app) {
    return (
      <AppSurfaceShell title={t('E-05.list.title')} currentHref="/applications">
        <EmptyState icon="alert" title={t('E-05.detail.notFound')} />
      </AppSurfaceShell>
    );
  }

  const title = t('E-05.detail.title', { ref: app.ref });
  const d = app.currentDecision;

  return (
    <AppSurfaceShell title={title} currentHref="/applications">
      <PageHeader
        title={title}
        breadcrumbs={[{ href: '/applications', label: t('E-05.list.title') }, { label: app.ref }]}
        lede={app.targetTitle ? t('E-05.detail.deck', { title: app.targetTitle }) : (app.fieldLabel ?? undefined)}
        action={<AppStatusChip status={app.status} />}
      />
      <Outcome params={query} />

      {app.blockedReason ? <p className="pa-notice">{t(`component.vettingBlocked.${app.blockedReason}` as 'component.vettingBlocked.jurisdiction')}</p> : null}

      {app.status === 'information_requested' && app.informationRequest ? (
        <Card title={t('E-05.detail.infoTitle')} headingLevel={2}>
          <p>{app.informationRequest.label}</p>
          {app.informationRequest.respondBy ? <p className="pa-muted">{t('E-05.detail.infoRespondBy', { date: when(app.informationRequest.respondBy) })}</p> : null}
          <p className="pa-muted">{t('E-05.detail.paused')}</p>
          <form action={provideInformationAction}>
            <input type="hidden" name="applicationId" value={app.applicationId} />
            <Field label={t('E-05.detail.infoSubmit')}>
              <Textarea name="responseText" rows={4} placeholder={t('E-05.detail.infoPlaceholder')} required />
            </Field>
            <Button type="submit">{t('E-05.detail.infoSubmit')}</Button>
          </form>
        </Card>
      ) : null}

      {app.status === 'under_review' && app.decisionDueOn ? (
        <p className={app.isOverdue ? 'pa-notice' : 'pa-muted'}>{app.isOverdue ? t('E-05.detail.overdue') : t('E-05.detail.due', { date: when(app.decisionDueOn) })}</p>
      ) : null}

      {d ? (
        <Card title={t('E-05.detail.decisionTitle')} headingLevel={2}>
          <p><OutcomeChip outcome={d.outcome} /></p>
          {app.membership ? <p>{t(`E-05.membership.${app.membership}` as 'E-05.membership.admitted')}</p> : null}
          {d.whatWouldChange ? (<><h3>{t('E-05.detail.whatWouldChange')}</h3><p>{d.whatWouldChange}</p></>) : null}
          <p className="pa-muted">{t('E-05.detail.decidedBy', { role: d.decidedByRoleLabel })}</p>
          {d.reviewRoute === 'appeal' && d.reviewDeadlineOn ? <p>{t('E-05.detail.reviewAppeal', { date: when(d.reviewDeadlineOn) })}</p> : null}
          {d.reviewRoute === 'challenge' && d.reviewDeadlineOn ? <p>{t('E-05.detail.reviewChallenge', { date: when(d.reviewDeadlineOn) })}</p> : null}
          {d.reapplyAvailableOn ? <p className="pa-muted">{t('E-05.detail.reapply', { date: when(d.reapplyAvailableOn) })}</p> : null}
        </Card>
      ) : null}

      <Card title={t('E-05.detail.stepsTitle')} headingLevel={2}>
        <p className="pa-muted">{t('E-05.detail.progress', { done: app.progress.done, total: app.progress.total })}</p>
        <ChecklistStepper steps={app.steps} timeZone={tz} />
      </Card>

      {app.status === 'withdrawn' ? (
        <p className="pa-muted">{t('E-05.detail.withdrawn', { date: when(app.withdrawnAt) })}</p>
      ) : app.status !== 'decided' ? (
        <form action={withdrawApplicationAction}>
          <input type="hidden" name="applicationId" value={app.applicationId} />
          <Button type="submit" variant="tertiary">{t('E-05.detail.withdraw')}</Button>
        </form>
      ) : null}
    </AppSurfaceShell>
  );
}
