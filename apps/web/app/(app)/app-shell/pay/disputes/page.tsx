import type { Metadata } from 'next';
import { ListPayDisputes } from '@pantheons/contracts/pay';
import { Card, EmptyState, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { payQueryTone } from '../_lib/tones';
import { t } from '../_lib/messages';

/** E-32 Pay queries, `/pay/disputes` (17 §4.9, §5.2 ListPayDisputes). A pay query never holds the queried lines; it
 *  is answered within the published SLA. Read page; works with JavaScript off. */
export const pageId = 'E-32';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-32.list.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const tab = sp['tab'] === 'resolved' ? 'resolved' : 'open';
  const { actor } = await requireActor('/pay/disputes');
  const r = await runQuery(ListPayDisputes, actor, { tab });
  const rows = r.ok ? r.value : [];
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  return (
    <AppSurfaceShell title={t('E-32.list.title')} currentHref="/pay">
      <PageHeader title={t('E-32.list.title')} lede={t('E-32.list.lede')} />
      <p><a href="/pay/disputes?tab=open">{t('E-32.list.open')}</a> · <a href="/pay/disputes?tab=resolved">{t('E-32.list.resolved')}</a> · <a href="/pay/disputes/new">{t('E-32.list.new')}</a></p>
      <Card title={t('E-32.list.title')} headingLevel={2}>
        {rows.length === 0 ? <EmptyState title={t('E-32.list.empty')} /> : (
          <Table caption={t('E-32.list.title')} captionHidden density="compact">
            <thead><tr><Th>{t('E-32.list.ref')}</Th><Th>{t('E-32.list.category')}</Th><Th>{t('E-32.list.status')}</Th><Th>{t('E-32.list.decideBy')}</Th></tr></thead>
            <tbody>
              {rows.map((q) => (
                <tr key={q.disputeId}>
                  <Td><a href={`/pay/disputes/${q.disputeId}`}>{q.ref}</a></Td>
                  <Td>{q.category}</Td>
                  <Td><StatusChip tone={payQueryTone(q.status)}>{q.status}</StatusChip></Td>
                  <Td>{q.decideByOn ? when(q.decideByOn) : '–'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </AppSurfaceShell>
  );
}
