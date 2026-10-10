import type { Metadata } from 'next';
import { GetScreeningConversation } from '@pantheons/contracts/vetting';
import { Card, EmptyState, PageHeader, StatusChip, formatDate, formatEstimate, formatMoney, type CurrencyCode } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { Outcome } from '../../../_vetting/parts';
import { t, tDynamic } from '../../../_vetting/messages';

/**
 * E-13 Screening conversation (v1), `/qualifications/:attemptId/conversation`. A paid conversation with an
 * experienced practitioner: the formats on offer, the booking, an adjustment request, and — when a recording is
 * taken — the honest note that it is encrypted and deleted on a stated date (C15; no worker spyware, P §3).
 */
export const pageId = 'E-13';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-13.header.eyebrow') };

const FORMAT_KEY = { live_person: 'E-13.choose.live_person', ai_assisted: 'E-13.choose.ai_assisted', written: 'E-13.choose.written' } as const;

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const query = await searchParams;
  const { actor } = await requireActor(`/qualifications/${id}/conversation`);
  const result = await runQuery(GetScreeningConversation, actor, { attemptId: id });
  const data = result.ok ? result.value : null;
  const tz = actor.timeZone;

  if (!data) {
    return (
      <AppSurfaceShell title={t('E-13.header.eyebrow')} currentHref="/qualifications">
        <EmptyState icon="alert" title={t('E-13.notFound')} />
      </AppSurfaceShell>
    );
  }

  const title = t('E-13.header.title', { name: data.qualificationName });
  const c = data.conversation;

  return (
    <AppSurfaceShell title={title} currentHref="/qualifications">
      <PageHeader title={title} eyebrow={t('E-13.header.eyebrow')} lede={t('E-13.deck')} breadcrumbs={[{ href: '/qualifications', label: t('E-11.header.title') }, { label: data.qualificationName }]} />
      <Outcome params={query} />

      <Card title={t('E-13.choose.title')} headingLevel={2}>
        <dl className="pa-vetting-qual__meta">
          <dt>{t('E-13.time')}</dt><dd>{formatEstimate(data.estimateMinSeconds, data.estimateMaxSeconds)}</dd>
          {data.payRate ? (<><dt>{t('E-13.pay')}</dt><dd>{formatMoney(data.payRate.minor, data.payRate.currency as CurrencyCode)}/hr</dd></>) : null}
        </dl>
        <ul>{data.formatsAvailable.map((f) => <li key={f}>{t(FORMAT_KEY[f])}</li>)}</ul>
        {c ? (
          <p>
            <StatusChip tone="review">{tDynamic(`component.vettingStatus.${c.status}`, 'component.vettingStatus.in_progress')}</StatusChip>{' '}
            {c.scheduledAt ? t('E-13.booked', { date: formatDate(c.scheduledAt, { timeZone: tz }) }) : t('E-13.scheduledNone')}
          </p>
        ) : null}
        <p className="pa-muted">{t('E-13.accommodation')}</p>
        {c?.recordingDeleteOn ? <p className="pa-muted">{t('E-13.recordingNote', { date: formatDate(c.recordingDeleteOn, { timeZone: tz }) })}</p> : null}
      </Card>
    </AppSurfaceShell>
  );
}
