import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ListPayRuns } from '@pantheons/contracts/pay';
import { Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t } from '../_lib/messages';

/** A-16 Pay runs, `/pay/runs` (17 §4.3, §5.2 ListPayRuns; C5). The schedule strip, on-time record, reconciliation
 *  health and the payouts kill switch. Staff with pay:read. */
export const pageId = 'A-16';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-16.header.title') };

export default async function Page() {
  const { actor, view } = await requireActor('/pay/runs');
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent('/pay/runs')}`);
  const r = await runQuery(ListPayRuns, actor, {});
  const d = r.ok ? r.value : null;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/pay/runs">
      <PageHeader title={t('A-16.header.title')} lede={t('A-16.header.lede')} />
      {d ? (
        <Card title={t('A-16.status.title')} headingLevel={2}>
          <StatusChip tone={d.payoutsEnabled ? 'standing' : 'notice'}>{d.payoutsEnabled ? t('A-16.status.payoutsOn') : t('A-16.status.payoutsOff')}</StatusChip>
          <p>{t('A-16.status.onTime', { runs: d.onTime.runs, late: d.onTime.lateRuns })}</p>
          <p>{t('A-16.status.recon', { open: d.reconciliation.open, blocking: d.reconciliation.blocking })}</p>
        </Card>
      ) : null}
      <Card title={t('A-16.runs.title')} headingLevel={2}>
        {!d || d.runs.length === 0 ? <EmptyState title={t('A-16.runs.empty')} /> : (
          <Table caption={t('A-16.runs.title')} captionHidden density="compact">
            <thead><tr><Th>{t('A-16.runs.payOn')}</Th><Th>{t('A-16.runs.kind')}</Th><Th>{t('A-16.runs.status')}</Th><Th>{t('A-16.runs.practitioners')}</Th><Th>{t('A-16.runs.failures')}</Th></tr></thead>
            <tbody>
              {d.runs.map((run) => (
                <tr key={run.payRunId}>
                  <Td><a href={`/pay/runs/${run.payRunId}`}>{when(run.scheduledPayOn)}</a></Td>
                  <Td>{run.kind}</Td>
                  <Td><StatusChip tone={run.status === 'late' || run.status === 'partially_failed' ? 'notice' : 'standing'}>{run.status}</StatusChip></Td>
                  <Td>{run.practitionerCount}</Td>
                  <Td>{run.failures}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Card title={t('A-16.schedule.title')} headingLevel={2}>
        {d?.schedule.upcoming.length ? (
          <ul>{d.schedule.upcoming.map((c, i) => <li key={i}>{when(c.scheduledPayOn)}</li>)}</ul>
        ) : <EmptyState title={t('A-16.schedule.empty')} />}
      </Card>
    </OpsSurfaceShell>
  );
}
