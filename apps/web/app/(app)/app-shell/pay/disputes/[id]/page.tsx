import type { Metadata } from 'next';
import { GetPayDispute } from '@pantheons/contracts/pay';
import { Card, EmptyState, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { payQueryTone } from '../../_lib/tones';
import { t } from '../../_lib/messages';

/** E-32 Pay query, `/pay/disputes/[id]` (17 §4.9, §5.2 GetPayDispute). The thread, the lines in question and the
 *  decision; information requests are answered here. */
export const pageId = 'E-32';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-32.detail.title') };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { actor } = await requireActor(`/pay/disputes/${id}`);
  const r = await runQuery(GetPayDispute, actor, { disputeId: id });
  const d = r.ok ? r.value : null;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  if (!d) return <AppSurfaceShell title={t('E-32.detail.title')} currentHref="/pay"><EmptyState title={t('E-32.detail.none')} /></AppSurfaceShell>;
  return (
    <AppSurfaceShell title={t('E-32.detail.title')} currentHref="/pay">
      <PageHeader title={`${t('E-32.detail.title')} · ${d.dispute.ref}`} lede={t('E-32.detail.never')} />
      <Card title={t('E-32.detail.summary')} headingLevel={2}>
        <p>{d.dispute.category} · <StatusChip tone={payQueryTone(d.dispute.status)}>{d.dispute.status}</StatusChip></p>
        {d.dispute.decideByOn ? <p>{t('E-32.detail.decideBy', { date: when(d.dispute.decideByOn) })}</p> : null}
        {d.dispute.outcome ? <p>{t('E-32.detail.outcome')}: {d.dispute.outcome}</p> : null}
      </Card>
      <Card title={t('E-32.detail.thread')} headingLevel={2}>
        {d.messages.length === 0 ? <EmptyState title={t('E-32.detail.noMessages')} /> : (
          <Table caption={t('E-32.detail.thread')} captionHidden density="compact">
            <thead><tr><Th>{t('E-32.detail.author')}</Th><Th>{t('E-32.detail.message')}</Th><Th>{t('E-32.detail.at')}</Th></tr></thead>
            <tbody>
              {d.messages.map((m) => (
                <tr key={m.messageId}><Td>{m.authorKind}</Td><Td>{m.body ?? t(`E-32.detail.kind.${m.kind}` as never)}</Td><Td>{when(m.recordedAt)}</Td></tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </AppSurfaceShell>
  );
}
