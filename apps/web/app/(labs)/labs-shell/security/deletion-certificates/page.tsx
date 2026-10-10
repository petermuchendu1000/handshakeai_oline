import type { Metadata } from 'next';
import { ListDeletionCertificates } from '@pantheons/contracts/delivery';
import { Card, EmptyState, PageHeader, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { Unavailable } from '../../../../_delivery/parts';
import { t } from '../../../../_delivery/messages';

/**
 * L-20 Deletion certificates, `/security/deletion-certificates` (21 §5.2 `delivery.ListDeletionCertificates`,
 * surfaced through 26). One signed receipt per batch whose delivered content was removed at the end of its
 * retention. The delivered record and its signed manifest are unchanged by a deletion, and the page says so.
 *
 * [decided in build: the L-20 security page is a broader surface (segregation, access, last review) that no
 * module owns yet; this route carries only the deletion-certificate section module 21 provides, so the rest of
 * L-20 can be added beside it without this page having to claim facts we cannot read.]
 */
export const pageId = 'L-20';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-20.certificates.title') };

export default async function Page() {
  const path = '/security/deletion-certificates';
  const { actor } = await requireActor(path);
  const result = await runQuery(ListDeletionCertificates, actor, {});
  const title = t('L-20.certificates.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/security">
        <PageHeader title={title} />
        <Unavailable title={t('L-20.certificates.unavailable')} retryHref={path} supportHref="/support" />
      </LabSurfaceShell>
    );
  }

  const certificates = result.value;

  return (
    <LabSurfaceShell title={title} currentHref="/security">
      <PageHeader title={title} lede={t('L-20.certificates.lede')} />

      <div className="pa-q-stack">
        <Card title={title} headingLevel={2}>
          <p className="pa-q-meta">{t('L-20.note')}</p>
          {certificates.length === 0 ? (
            <EmptyState title={t('L-20.empty')} headingLevel={3} icon="check" />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={title} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-20.col.ref')}</Th>
                    <Th>{t('L-20.col.deletedAt')}</Th>
                    <Th>{t('L-20.col.receipt')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {certificates.map((c) => (
                    <tr key={c.batchId}>
                      <Td>{c.ref}</Td>
                      <Td>
                        <time dateTime={c.filesDeletedAt}>{when(c.filesDeletedAt)}</time>
                      </Td>
                      <Td>
                        {c.deletionReceiptId === null ? (
                          t('L-20.receipt.pending')
                        ) : (
                          <code className="pa-mono">{c.deletionReceiptId}</code>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>
      </div>
    </LabSurfaceShell>
  );
}
