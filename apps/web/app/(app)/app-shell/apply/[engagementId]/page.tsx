import type { Metadata } from 'next';
import Link from 'next/link';
import { GetApplyCard } from '@pantheons/contracts/vetting';
import { Button, Card, EmptyState, PageHeader, formatDate } from '@pantheons/ui';
import type { ActorContext } from '@pantheons/kernel';
import { currentActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { ChecklistStepper, Outcome } from '../../_vetting/parts';
import { startApplicationAction } from '../../_vetting/actions';
import { t } from '../../_vetting/messages';

/**
 * E-01 Start application, `/apply/:engagementId`. Shows every step and its effort and pay before anyone commits
 * (C1, C19), the published decision window when 26 has defined it, and the practitioner agreement beside the
 * button. Public: anyone can read the card; a signed-in practitioner also sees whether they have already applied.
 */
export const pageId = 'E-01';
export const dynamic = 'force-dynamic';

const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

export async function generateMetadata({ params }: { params: Promise<{ engagementId: string }> }): Promise<Metadata> {
  void (await params);
  return { title: t('E-01.header.titleFallback') };
}

export default async function Page({ params, searchParams }: { params: Promise<{ engagementId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { engagementId } = await params;
  const query = await searchParams;
  const resolved = await currentActor();
  const actor = resolved.status === 'active' ? resolved.actor : anon();
  const timeZone = actor.timeZone;

  const card = await runQuery(GetApplyCard, actor, { targetType: 'engagement', engagementId, panelId: null });
  const title = card.ok && card.value.target.title ? t('E-01.header.title', { title: card.value.target.title }) : t('E-01.header.titleFallback');

  return (
    <AppSurfaceShell title={title} currentHref="/briefs">
      <PageHeader title={title} eyebrow={t('E-01.header.eyebrow')} lede={t('E-01.header.deck')} />
      <Outcome params={query} />
      {renderBody()}
    </AppSurfaceShell>
  );

  function renderBody() {
    if (!card.ok) return <EmptyState icon="alert" title={t('E-01.unavailable.title')}>{t('E-01.unavailable.body')}</EmptyState>;
    const v = card.value;
    if (v.status === 'unavailable') return <EmptyState icon="alert" title={t('E-01.unavailable.title')}>{t('E-01.unavailable.body')}</EmptyState>;
    if (v.alreadyAppliedRef) {
      return (
        <EmptyState icon="check" title={t('E-01.already.title')} action={<Link className="pa-button" href={`/applications`}>{t('E-01.already.action')}</Link>}>
          {t('E-01.already.body', { ref: v.alreadyAppliedRef })}
        </EmptyState>
      );
    }
    if (v.status === 'closed') {
      return <EmptyState icon="clock" title={t('E-01.closed.title')}>{v.closedOn ? t('E-01.closed.body', { date: formatDate(v.closedOn, { timeZone }) }) : t('E-01.closed.title')}</EmptyState>;
    }
    return (
      <>
        <Card title={t('E-01.steps.title')} headingLevel={2}>
          {v.steps.length === 0 ? <p className="pa-muted">{t('E-01.steps.empty')}</p> : <ChecklistStepper steps={v.steps} timeZone={timeZone} />}
          {v.decisionWindowBusinessDays !== null ? <p className="pa-muted">{t('E-01.steps.decisionWindow', { days: v.decisionWindowBusinessDays })}</p> : null}
        </Card>
        {resolved.status === 'active' ? (
          <form action={startApplicationAction} className="pa-vetting-apply">
            <input type="hidden" name="engagementId" value={engagementId} />
            <p className="pa-muted">
              {t('E-01.agreement.label')} <Link href="/legal/practitioner-agreement">{t('E-01.agreement.link')}</Link>
            </p>
            <Button type="submit">{t('E-01.start.submit')}</Button>
            <p className="pa-muted">{t('E-01.start.note')}</p>
          </form>
        ) : (
          <p>
            <Link className="pa-button" href={`/auth?next=${encodeURIComponent(`/apply/${engagementId}`)}`}>
              {t('E-01.start.signedOut')}
            </Link>
          </p>
        )}
      </>
    );
  }
}
