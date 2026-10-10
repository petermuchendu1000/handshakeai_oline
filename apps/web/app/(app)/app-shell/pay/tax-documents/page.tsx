import type { Metadata } from 'next';
import { ListAnnualTaxDocuments } from '@pantheons/contracts/pay';
import { Card, EmptyState, PageHeader, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t } from '../_lib/messages';

/** E-57 Annual tax documents (provisional), `/pay/tax-documents` (17 §5.2 ListAnnualTaxDocuments, v1; 35 R-158). The
 *  annual pay summary (and 1099-NEC where applicable); documents are streamed through the file port, never inline. */
export const pageId = 'E-57';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-57.header.title') };

export default async function Page() {
  const { actor } = await requireActor('/pay/tax-documents');
  const r = await runQuery(ListAnnualTaxDocuments, actor, {});
  const rows = r.ok ? r.value : [];
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  return (
    <AppSurfaceShell title={t('E-57.header.title')} currentHref="/pay">
      <PageHeader title={t('E-57.header.title')} lede={t('E-57.header.lede')} />
      <Card title={t('E-57.list.title')} headingLevel={2}>
        {rows.length === 0 ? <EmptyState title={t('E-57.list.empty')}>{t('E-57.list.emptyBody')}</EmptyState> : (
          <Table caption={t('E-57.list.title')} captionHidden density="compact">
            <thead><tr><Th>{t('E-57.list.year')}</Th><Th>{t('E-57.list.form')}</Th><Th>{t('E-57.list.issued')}</Th></tr></thead>
            <tbody>{rows.map((x) => <tr key={x.taxDocumentId}><Td>{x.taxYear}</Td><Td>{x.form}</Td><Td>{when(x.issuedAt)}</Td></tr>)}</tbody>
          </Table>
        )}
      </Card>
    </AppSurfaceShell>
  );
}
