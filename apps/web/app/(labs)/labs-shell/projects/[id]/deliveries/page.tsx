import type { Metadata } from 'next';
import { ListDeliveries } from '@pantheons/contracts/delivery';
import { Banner, Card, EmptyState, Link, PageHeader, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { BatchStatus, Checksum, DestinationStatus, Unavailable, formatBytes, securityTierLabel } from '../../../../../_delivery/parts';
import { t } from '../../../../../_delivery/messages';

/**
 * L-15 Deliveries, `/projects/:id/deliveries` (21 §5.2 `delivery.ListDeliveries`). Delivered batches with
 * their item counts, brief types, security tier, manifest checksum and size; the destinations they go to and
 * their verification state; and cumulative progress against the statement of work.
 *
 * A batch whose content has reached the end of its retention says so with the date (the record and its signed
 * manifest are unchanged, and its deletion certificate is on L-20). Nothing here carries practitioner
 * identities: a batch is metadata, checksums and statuses (C20).
 */
export const pageId = 'L-15';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-15.header.title') };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const path = `/projects/${id}/deliveries`;
  const { actor } = await requireActor(path);
  const result = await runQuery(ListDeliveries, actor, { projectId: id });
  const title = t('L-15.header.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/">
        <PageHeader title={title} />
        <Unavailable title={t('L-15.unavailable')} retryHref={path} supportHref="/support" />
      </LabSurfaceShell>
    );
  }

  const { destinations, batches, cumulative } = result.value;
  const stuck = batches.filter((b) => b.preparationErrorCode !== null);

  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader title={title} lede={t('L-15.header.lede')} />

      {stuck.map((b) => (
        <Banner key={b.batchId} tone="notice" live="polite">
          {t('L-15.preparationError', { code: b.preparationErrorCode ?? '' })}
        </Banner>
      ))}

      <div className="pa-q-stack">
        <Card title={t('L-15.cumulative.title')} headingLevel={2}>
          <p className="pa-q-tile__value">{t('L-15.cumulative.delivered', { delivered: cumulative.itemsDelivered })}</p>
          <p className="pa-q-meta">
            {cumulative.sowPlannedItems === null
              ? ''
              : `${t('L-15.cumulative.planned', { planned: cumulative.sowPlannedItems })} · `}
            {cumulative.nextDeliveryOn === null
              ? t('L-15.cumulative.noNext')
              : t('L-15.cumulative.next', { on: cumulative.nextDeliveryOn })}
          </p>
        </Card>

        <Card title={t('L-15.batches.title')} headingLevel={2}>
          <p className="pa-q-meta">{t('L-15.privacy')}</p>
          {batches.length === 0 ? (
            <EmptyState title={t('L-15.batches.empty')} headingLevel={3} icon="inbox" />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={t('L-15.batches.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-15.col.ref')}</Th>
                    <Th>{t('L-15.col.date')}</Th>
                    <Th>{t('L-15.col.items')}</Th>
                    <Th>{t('L-15.col.briefTypes')}</Th>
                    <Th>{t('L-15.col.status')}</Th>
                    <Th>{t('L-15.col.tier')}</Th>
                    <Th>{t('L-15.col.checksum')}</Th>
                    <Th>{t('L-15.col.size')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b) => (
                    <tr key={b.batchId}>
                      <Td>
                        <Link href={`${path}/${b.batchId}`}>{b.ref}</Link>
                        {b.filesDeletedAt === null ? null : (
                          <p className="pa-q-meta">{t('L-15.contentDeleted', { on: when(b.filesDeletedAt) })}</p>
                        )}
                      </Td>
                      <Td>{b.deliveredAt === null ? '–' : <time dateTime={b.deliveredAt}>{when(b.deliveredAt)}</time>}</Td>
                      <Td>{b.itemCount}</Td>
                      <Td>{b.briefTypes.length === 0 ? '–' : b.briefTypes.join(', ')}</Td>
                      <Td>
                        <BatchStatus value={b.status} />
                      </Td>
                      <Td>{securityTierLabel(b.securityTier)}</Td>
                      <Td>
                        <Checksum sha256={b.manifestSha256} />
                      </Td>
                      <Td>{formatBytes(b.totalBytes)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('L-15.destinations.title')} headingLevel={2}>
          {destinations.length === 0 ? (
            <EmptyState title={t('L-15.destinations.empty')} headingLevel={3} />
          ) : (
            <ul className="pa-q-list">
              {destinations.map((d) => (
                <li key={d.destinationId}>
                  <p>
                    {d.name} · {d.kind.replace(/_/g, ' ')} · {securityTierLabel(d.securityTier)}
                  </p>
                  <p className="pa-q-meta">
                    <DestinationStatus value={d.status} /> {d.format}
                    {d.exportSchemaVersion === null ? '' : ` · ${d.exportSchemaVersion}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </LabSurfaceShell>
  );
}
