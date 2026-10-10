import type { Metadata } from 'next';
import { ListStatements } from '@pantheons/contracts/pay';
import { Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { statementTone } from '../_lib/tones';
import { t } from '../_lib/messages';

/** E-30 Statements list, `/pay/statements` (17 §5.2 ListStatements; C5, C6). Each statement is published with or
 *  before the money, and re-derives from its lines. Read page; works with JavaScript off. */
export const pageId = 'E-30';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-30.list.title') };

export default async function Page() {
  const { actor } = await requireActor('/pay/statements');
  const r = await runQuery(ListStatements, actor, {});
  const rows = r.ok ? r.value : [];
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  return (
    <AppSurfaceShell title={t('E-30.list.title')} currentHref="/pay">
      <PageHeader title={t('E-30.list.title')} lede={t('E-30.list.lede')} />
      <Card title={t('E-30.list.title')} headingLevel={2}>
        {rows.length === 0 ? (
          <EmptyState title={t('E-30.list.empty')}>{t('E-30.list.emptyBody')}</EmptyState>
        ) : (
          <Table caption={t('E-30.list.title')} captionHidden density="compact">
            <thead><tr><Th>{t('E-30.list.ref')}</Th><Th>{t('E-30.list.payOn')}</Th><Th>{t('E-30.list.net')}</Th><Th>{t('E-30.list.status')}</Th></tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.statementId}>
                  <Td><a href={`/pay/statements/${s.cycleId ?? s.statementId}`}>{s.ref}</a></Td>
                  <Td>{when(s.scheduledPayOn)}</Td>
                  <Td><MoneyAmount amountMinor={s.netMinor} currency={s.currency} font="mono" /></Td>
                  <Td><StatusChip tone={statementTone(s.status)}>{s.status}</StatusChip></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </AppSurfaceShell>
  );
}
