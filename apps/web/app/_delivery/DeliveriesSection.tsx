/**
 * A-07 Deliveries section (21 §5.2 `delivery.GetDeliverySchedule` + `delivery.GetDeliveryControlRoom`), the
 * only part of the project control room module 21 owns. The A-07 page shell (project header, tabs, the other
 * sections) belongs to module 13's page builder, so this is a self-contained section component it renders:
 * batches by status, batches stuck in preparation with their error code, late schedule entries that carry no
 * revision reason (the obligation we owe the lab, and the one we most need to see), and failed destinations.
 *
 * Server Component. Strings come from `apps/web/messages/en/delivery.json` through `./messages`.
 */
import type { ActorContext } from '@pantheons/kernel';
import { Card, EmptyState, Table, Td, Th } from '@pantheons/ui';
import { GetDeliveryControlRoom, GetDeliverySchedule } from '@pantheons/contracts/delivery';
import { runQuery } from '@/server/composition';
import { BatchStatus, Unavailable } from './parts';
import { t } from './messages';

export async function DeliveriesSection({ actor, projectId }: { actor: ActorContext; projectId: string }) {
  const path = `/projects/${projectId}?tab=deliveries`;
  const [controlRoom, schedule] = await Promise.all([
    runQuery(GetDeliveryControlRoom, actor, { projectId }),
    runQuery(GetDeliverySchedule, actor, { projectId }),
  ]);

  if (!controlRoom.ok) {
    return <Unavailable title={t('A-07.deliveries.unavailable')} retryHref={path} supportHref="/projects" />;
  }

  const room = controlRoom.value;
  const entries = schedule.ok ? schedule.value : [];
  const statuses = Object.entries(room.byStatus);

  return (
    <div className="pa-q-stack">
      <Card title={t('A-07.deliveries.title')} headingLevel={2}>
        <p>{t('A-07.deliveries.lede')}</p>
      </Card>

      <Card title={t('A-07.deliveries.byStatus')} headingLevel={3}>
        {statuses.length === 0 ? (
          <EmptyState title={t('A-07.deliveries.byStatus.empty')} headingLevel={4} />
        ) : (
          <Table caption={t('A-07.deliveries.byStatus')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-07.deliveries.col.status')}</Th>
                <Th>{t('A-07.deliveries.col.count')}</Th>
              </tr>
            </thead>
            <tbody>
              {statuses.map(([status, count]) => (
                <tr key={status}>
                  <Td>
                    <BatchStatus value={status} />
                  </Td>
                  <Td>{count}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card title={t('A-07.deliveries.preparingErrors')} headingLevel={3}>
        {room.preparingErrors.length === 0 ? (
          <EmptyState title={t('A-07.deliveries.preparingErrors.empty')} headingLevel={4} icon="check" />
        ) : (
          <Table caption={t('A-07.deliveries.preparingErrors')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-07.deliveries.col.ref')}</Th>
                <Th>{t('A-07.deliveries.col.error')}</Th>
              </tr>
            </thead>
            <tbody>
              {room.preparingErrors.map((b) => (
                <tr key={b.batchId}>
                  <Td>{b.ref}</Td>
                  <Td>
                    <code className="pa-mono">{b.preparationErrorCode}</code>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card title={t('A-07.deliveries.lateEntries')} headingLevel={3}>
        {room.lateEntriesWithoutReason.length === 0 ? (
          <EmptyState title={t('A-07.deliveries.lateEntries.empty')} headingLevel={4} icon="check" />
        ) : (
          <Table caption={t('A-07.deliveries.lateEntries')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-07.deliveries.col.project')}</Th>
                <Th>{t('A-07.deliveries.col.planned')}</Th>
              </tr>
            </thead>
            <tbody>
              {room.lateEntriesWithoutReason.map((e) => (
                <tr key={e.entryId}>
                  <Td>
                    <code className="pa-mono">{e.projectId.slice(0, 8)}</code>
                  </Td>
                  <Td>{e.plannedOn}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card title={t('A-07.deliveries.failedDestinations')} headingLevel={3}>
        {room.failedDestinations.length === 0 ? (
          <EmptyState title={t('A-07.deliveries.failedDestinations.empty')} headingLevel={4} icon="check" />
        ) : (
          <ul className="pa-q-list">
            {room.failedDestinations.map((d) => (
              <li key={d.destinationId}>
                <p>{d.name}</p>
                {d.lastVerificationError === null ? null : <p className="pa-q-meta">{d.lastVerificationError}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={t('L-04.delivery.title')} headingLevel={3}>
        {entries.length === 0 ? (
          <EmptyState title={t('L-04.delivery.empty')} headingLevel={4} />
        ) : (
          <ul className="pa-q-list">
            {entries.map((e) => (
              <li key={e.entryId}>
                <p>
                  {t('L-04.delivery.planned', { on: e.plannedOn })} · {e.plannedItemCount}
                  {e.late ? ` · ${t('L-04.delivery.late')}` : ''}
                </p>
                {e.revisedOn === null ? null : (
                  <p className="pa-q-meta">
                    {t('L-04.delivery.revised', { on: e.revisedOn, reason: e.revisionReason ?? '—' })}
                  </p>
                )}
                <p className="pa-q-meta">{e.status.replace(/_/g, ' ')}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
