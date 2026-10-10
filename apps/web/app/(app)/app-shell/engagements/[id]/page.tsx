import type { Metadata } from 'next';
import { Banner, Button, Card, EmptyState, PageHeader, StatusChip, Table, Td, Th, formatDuration, formatEstimate } from '@pantheons/ui';
import { GetEngagementQueue } from '@pantheons/contracts/work';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { t, type MessageKey } from '@/i18n/messages';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { reserveNextBriefAction } from '../../../../(workspace)/_actions';

/** Lexicon label for a brief type code, falling back to the code when unknown. */
function briefTypeLabel(code: string): string {
  const key = `component.workBriefType.${code}` as MessageKey;
  try {
    return t(key);
  } catch {
    return code;
  }
}

/** E-23 Engagement overview: available work, in-progress and rework briefs, the Standard in force and Work log. */
export const pageId = 'E-23';
export const metadata: Metadata = { title: t('E-23.header.title') };

type Params = Promise<{ id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { id } = await params;
  const sp = await searchParams;
  const { actor } = await requireActor(`/engagements/${id}`);
  const r = await runQuery(GetEngagementQueue, actor, { engagementId: id });
  const title = t('E-23.header.title');
  if (!r.ok || r.value.eligibility === null || r.value.eligibility.placementStatus === 'none') {
    return (
      <AppSurfaceShell title={title} currentHref="/home">
        <PageHeader title={title} />
        <EmptyState title={t('E-23.notActive')} icon="info" />
      </AppSurfaceShell>
    );
  }
  const q = r.value;
  return (
    <AppSurfaceShell title={title} currentHref="/home">
      <PageHeader title={title} />
      {typeof sp['error'] === 'string' ? <Banner tone="notice">{t('work.action.reserveError', { code: sp['error'] })}</Banner> : null}

      <Card title={t('E-23.queue.title')} actions={<form action={reserveNextBriefAction}><input type="hidden" name="engagementId" value={id} /><Button type="submit" variant="primary">{t('E-23.queue.open')}</Button></form>}>
        {q.queue.length === 0 ? (
          <p>{t('E-23.queue.empty')}</p>
        ) : (
          <Table caption={t('E-23.queue.title')} captionHidden>
            <thead><tr><Th>{t('E-23.queue.type')}</Th><Th>{t('E-23.queue.readyHead')}</Th><Th>{t('E-23.queue.estimateHead')}</Th></tr></thead>
            <tbody>
              {q.queue.map((row) => (
                <tr key={row.briefTypeId}>
                  <Td>{briefTypeLabel(row.briefTypeCode)}</Td>
                  <Td>{t('E-23.queue.ready', { count: row.readyCount })}</Td>
                  <Td>{row.estimate ? t('E-23.queue.each', { range: formatEstimate(row.estimate.minSeconds, row.estimate.maxSeconds) }) : ''}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {q.rework.length > 0 ? (
        <Card title={t('E-23.rework.title')}>
          <ul>
            {q.rework.map((b) => (
              <li key={b.briefId}>
                <code className="pa-mono">{b.ref}</code> <Button href={`/w/${b.briefId}`} variant="tertiary" size="sm">{t('E-23.rework.open')}</Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {q.inProgress.length > 0 ? (
        <Card title={t('E-23.inProgress.title')}>
          <ul>
            {q.inProgress.map((b) => (
              <li key={b.briefId}><code className="pa-mono">{b.ref}</code> <Button href={`/w/${b.briefId}`} variant="tertiary" size="sm">{t('E-23.rework.open')}</Button></li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card title={t('E-23.worklog.title')}>
        <p>{t('E-23.worklog.week', { duration: formatDuration(q.workLog.weekSeconds) })}</p>
        <p>{t('E-23.worklog.month', { duration: formatDuration(q.workLog.monthSeconds) })}</p>
        <Button href="/pay/work-log" variant="tertiary">{t('E-23.worklog.link')}</Button>
      </Card>

      {q.reports.length > 0 ? (
        <Card title={t('E-23.reports.title')}>
          <ul>
            {q.reports.map((rep) => (
              <li key={rep.reportId}><code className="pa-mono">{rep.ref}</code> <StatusChip tone={rep.status === 'resolved' ? 'standing' : 'review'}>{t(`E-23.reports.status.${rep.status}`)}</StatusChip></li>
            ))}
          </ul>
        </Card>
      ) : null}
    </AppSurfaceShell>
  );
}
