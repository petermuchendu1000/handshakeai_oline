import type { Metadata } from 'next';
import Link from 'next/link';
import { ListQualifications } from '@pantheons/contracts/vetting';
import { Card, EmptyState, PageHeader, StatusChip, formatDate, formatEstimate, formatMoney, type CurrencyCode } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { Outcome } from '../_vetting/parts';
import { t, tDynamic } from '../_vetting/messages';

/** E-11 Qualifications, `/qualifications`. Paid exercises open to this practitioner, and their own attempts. */
export const pageId = 'E-11';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-11.header.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor('/qualifications');
  const query = await searchParams;
  const result = await runQuery(ListQualifications, actor, {});
  const data = result.ok ? result.value : { available: [], requiredForApplications: [], attempts: [] };
  const tz = actor.timeZone;
  const when = (iso: string | null) => (iso ? formatDate(iso, { timeZone: tz }) : '–');
  const requiredBy = new Map(data.requiredForApplications.map((r) => [r.qualificationId, r.applicationRef]));
  const title = t('E-11.header.title');

  return (
    <AppSurfaceShell title={title} currentHref="/qualifications">
      <PageHeader title={title} lede={t('E-11.header.deck')} />
      <Outcome params={query} />

      <Card title={t('E-11.available.title')} headingLevel={2}>
        {data.available.length === 0 ? (
          <EmptyState title={t('E-11.available.empty')} />
        ) : (
          <ul className="pa-vetting-quals">
            {data.available.map((q) => (
              <li key={q.qualificationId} className="pa-vetting-qual">
                <div className="pa-vetting-qual__head">
                  <h3><Link href={`/qualifications/${q.qualificationId}`}>{q.name}</Link></h3>
                  {q.fieldLabel ? <span className="pa-muted">{q.fieldLabel}</span> : null}
                </div>
                {q.description ? <p>{q.description}</p> : null}
                <dl className="pa-vetting-qual__meta">
                  <dt>{t('E-11.card.format')}</dt><dd>{q.format === 'conversation' ? t('E-11.card.conversation') : t('E-11.card.written')}</dd>
                  {q.estimateMinSeconds && q.estimateMaxSeconds ? (<><dt>{t('E-11.card.estimate')}</dt><dd>{formatEstimate(q.estimateMinSeconds, q.estimateMaxSeconds)}</dd></>) : null}
                  {q.payRate ? (<><dt>{t('E-11.card.pay')}</dt><dd>{formatMoney(q.payRate.minor, q.payRate.currency as CurrencyCode)}/hr</dd></>) : null}
                </dl>
                {requiredBy.has(q.qualificationId) ? <p className="pa-muted">{t('E-11.card.requiredFor', { ref: requiredBy.get(q.qualificationId) as string })}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={t('E-11.attempts.title')} headingLevel={2}>
        {data.attempts.length === 0 ? (
          <EmptyState title={t('E-11.attempts.empty')} />
        ) : (
          <ul className="pa-vetting-quals">
            {data.attempts.map((a) => (
              <li key={a.attemptId} className="pa-vetting-qual">
                <div className="pa-vetting-qual__head">
                  <StatusChip tone={a.outcome === 'qualified' ? 'standing' : a.outcome === 'not_qualified' ? 'restricted' : 'review'}>
                    {tDynamic(`E-11.status.${a.status}`, 'E-11.status.in_progress')}
                  </StatusChip>
                  {a.outcome ? <span>{tDynamic(`E-11.outcome.${a.outcome}`, 'E-11.outcome.qualified')}{a.bandLabel ? ` · ${a.bandLabel}` : ''}</span> : null}
                </div>
                {a.status === 'result_issued' ? (
                  <p><Link href={`/qualifications/${a.attemptId}/result`}>{t('E-11.card.viewResult')}</Link></p>
                ) : a.status === 'in_progress' ? (
                  <p><Link href={`/qualifications/${a.qualificationId}/run`}>{t('E-11.card.resume')}</Link></p>
                ) : null}
                {a.retakeAvailableOn ? <p className="pa-muted">{t('E-11.retake', { date: when(a.retakeAvailableOn) })}</p> : null}
                {a.validUntil ? <p className="pa-muted">{t('E-11.validUntil', { date: when(a.validUntil) })}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </AppSurfaceShell>
  );
}
