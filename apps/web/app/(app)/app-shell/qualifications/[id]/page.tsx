import type { Metadata } from 'next';
import Link from 'next/link';
import { GetQualification } from '@pantheons/contracts/vetting';
import { Card, EmptyState, PageHeader, formatEstimate, formatMoney, type CurrencyCode } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { Outcome } from '../../_vetting/parts';
import { t } from '../../_vetting/messages';

/**
 * E-12 Qualification, `/qualifications/:id`. The published exercise before anyone begins: what it involves, time
 * and pay (C1), the AI-tools and supervision policy stated honestly, the review criteria and the result bands.
 * The exercise itself runs in the brief workspace (W), reached through the run page the work module owns.
 */
export const pageId = 'E-12';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-12.header.eyebrow') };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const query = await searchParams;
  const { actor } = await requireActor(`/qualifications/${id}`);
  const result = await runQuery(GetQualification, actor, { qualificationId: id });
  const q = result.ok ? result.value : null;

  if (!q) {
    return (
      <AppSurfaceShell title={t('E-12.header.eyebrow')} currentHref="/qualifications">
        <EmptyState icon="alert" title={t('E-12.notFound')} />
      </AppSurfaceShell>
    );
  }

  const title = t('E-12.header.title', { name: q.name });
  return (
    <AppSurfaceShell title={title} currentHref="/qualifications">
      <PageHeader title={title} eyebrow={t('E-12.header.eyebrow')} lede={t('E-12.header.deck')} breadcrumbs={[{ href: '/qualifications', label: t('E-11.header.title') }, { label: q.name }]} />
      <Outcome params={query} />

      {q.description ? <Card title={t('E-12.about.title')} headingLevel={2}><p>{q.description}</p></Card> : null}

      <Card title={t('E-12.about.title')} headingLevel={2}>
        <dl className="pa-vetting-qual__meta">
          <dt>{t('E-12.detail.format')}</dt><dd>{q.format === 'conversation' ? t('E-11.card.conversation') : t('E-11.card.written')}</dd>
          {q.estimateMinSeconds && q.estimateMaxSeconds ? (<><dt>{t('E-12.detail.time')}</dt><dd>{formatEstimate(q.estimateMinSeconds, q.estimateMaxSeconds)}</dd></>) : null}
          {q.payRate ? (<><dt>{t('E-12.detail.pay')}</dt><dd>{formatMoney(q.payRate.minor, q.payRate.currency as CurrencyCode)}/hr</dd></>) : null}
          {q.maxAttempts !== null ? (<><dt>{t('E-12.detail.attempts')}</dt><dd>{q.maxAttempts}</dd></>) : null}
          <dt>{t('E-12.detail.ai')}</dt><dd>{q.aiToolsPolicy === 'allowed_disclosed' ? t('E-12.detail.aiAllowed') : t('E-12.detail.aiNotAllowed')}</dd>
          <dt>{t('E-12.detail.proctoring')}</dt><dd>{q.proctoring === 'client_required_disclosed' ? t('E-12.detail.proctoringClient') : t('E-12.detail.proctoringNone')}</dd>
        </dl>
        {q.resumeWindowDays !== null ? <p className="pa-muted">{t('E-12.detail.resumeWindow', { days: q.resumeWindowDays })}</p> : null}
        {q.format === 'conversation' ? <p><Link href={`/qualifications/${id}/conversation`}>{t('E-11.card.start')}</Link></p> : <p className="pa-muted">{t('E-12.run.booking')}</p>}
      </Card>

      {q.criteria.length > 0 ? (
        <Card title={t('E-12.criteria.title')} headingLevel={2}>
          <p className="pa-muted">{t('E-12.criteria.deck')}</p>
          <ul>{q.criteria.map((c) => <li key={c.key}>{c.label}</li>)}</ul>
        </Card>
      ) : null}

      {q.bands.length > 0 ? (
        <Card title={t('E-12.bands.title')} headingLevel={2}>
          <ul>{[...q.bands].sort((a, b) => a.rank - b.rank).map((b) => <li key={b.code}>{b.label}</li>)}</ul>
          {q.thresholdBandLabel ? <p className="pa-muted">{t('E-12.bands.threshold', { band: q.thresholdBandLabel })}</p> : null}
        </Card>
      ) : null}
    </AppSurfaceShell>
  );
}
