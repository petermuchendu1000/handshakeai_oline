import type { Metadata } from 'next';
import { GetQualificationResult } from '@pantheons/contracts/vetting';
import { Card, EmptyState, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { Outcome } from '../../../_vetting/parts';
import { t } from '../../../_vetting/messages';

/**
 * E-14 Qualification result, `/qualifications/:attemptId/result`. The practitioner's own result: the band against
 * the threshold, a per-criterion breakdown with the reason for each, who reviewed it (a role, D-40), and the
 * challenge route (C10). While grading is in flight the page says so and gives the due date.
 */
export const pageId = 'E-14';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-14.header.eyebrow') };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const query = await searchParams;
  const { actor } = await requireActor(`/qualifications/${id}/result`);
  const result = await runQuery(GetQualificationResult, actor, { attemptId: id });
  const data = result.ok ? result.value : null;
  const tz = actor.timeZone;
  const when = (iso: string | null) => (iso ? formatDate(iso, { timeZone: tz }) : '—');

  if (!data) {
    return (
      <AppSurfaceShell title={t('E-14.header.eyebrow')} currentHref="/qualifications">
        <EmptyState icon="alert" title={t('E-14.notFound')} />
      </AppSurfaceShell>
    );
  }

  const title = t('E-14.header.title', { name: data.qualificationName });
  const r = data.result;

  return (
    <AppSurfaceShell title={title} currentHref="/qualifications">
      <PageHeader title={title} eyebrow={t('E-14.header.eyebrow')} breadcrumbs={[{ href: '/qualifications', label: t('E-11.header.title') }, { label: data.qualificationName }]} />
      <Outcome params={query} />

      {!r ? (
        <EmptyState icon="clock" title={t('E-14.pending.title')}>
          {data.resultDueOn ? t('E-14.pending.body', { date: when(data.resultDueOn) }) : t('E-14.pending.bodyNoDate')}
        </EmptyState>
      ) : (
        <>
          <Card title={title} headingLevel={2}>
            <p><StatusChip tone={r.outcome === 'qualified' ? 'standing' : 'restricted'}>{r.outcome === 'qualified' ? t('E-14.outcome.qualified') : t('E-14.outcome.not_qualified')}</StatusChip></p>
            <p>{t('E-14.band', { band: r.bandLabel ?? r.bandCode })}</p>
            <p className="pa-muted">{t('E-14.threshold', { band: r.thresholdBandLabel ?? r.thresholdBandCode })}</p>
            {r.summary ? (<><h3>{t('E-14.summaryTitle')}</h3><p>{r.summary}</p></>) : null}
            {r.isPartiallyGraded ? <p className="pa-muted">{t('E-14.partiallyGraded')}</p> : null}
            <p className="pa-muted">{t('E-14.decidedBy', { role: r.decidedByRoleLabel })}</p>
          </Card>

          {r.criteria.length > 0 ? (
            <Card title={t('E-14.criteriaTitle')} headingLevel={2}>
              <Table caption={t('E-14.criteriaTitle')} captionHidden density="compact">
                <thead><tr><Th>{' '}</Th><Th>{t('E-14.criteria.band')}</Th><Th>{t('E-14.criteria.reason')}</Th></tr></thead>
                <tbody>
                  {r.criteria.map((c) => (
                    <tr key={c.key}><Td>{c.label}</Td><Td>{c.bandLabel ?? c.bandCode}</Td><Td>{c.reason ?? '—'}</Td></tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          ) : null}

          <p>{t('E-14.challenge', { date: when(r.challengeDeadlineOn) })}</p>
          {r.retakeAvailableOn ? <p className="pa-muted">{t('E-14.retake', { date: when(r.retakeAvailableOn) })}</p> : null}
          {r.validUntil ? <p className="pa-muted">{t('E-14.validUntil', { date: when(r.validUntil) })}</p> : null}
        </>
      )}
    </AppSurfaceShell>
  );
}
