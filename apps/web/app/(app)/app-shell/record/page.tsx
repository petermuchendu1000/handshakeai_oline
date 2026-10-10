import type { Metadata } from 'next';
import { Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { ListOwnEngagements } from '@pantheons/contracts/staffing';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t } from '@/i18n/staffing';

/**
 * E-35 (thin): a short view of the practitioner's own engagements from staffing, until the full Practice Record
 * (module 16) is built. Newest first.
 */
export const pageId = 'E-35';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-35.header.title') };

const STATUS_TONE = { onboarding: 'review', active: 'standing', ending: 'notice', ended: 'neutral' } as const;

export default async function Page() {
  const { actor } = await requireActor('/record');
  const r = await runQuery(ListOwnEngagements, actor, {});
  const title = t('E-35.header.title');
  const engagements = r.ok ? r.value.engagements : [];
  return (
    <AppSurfaceShell title={title} currentHref="/record">
      <PageHeader title={title} lede={t('E-35.header.lede')} />
      {engagements.length === 0 ? (
        <EmptyState title={t('E-35.empty')} icon="inbox" />
      ) : (
        <Card title={title}>
          <Table caption={title} captionHidden>
            <thead>
              <tr>
                <Th>{t('E-35.col.title')}</Th>
                <Th>{t('E-35.col.sector')}</Th>
                <Th>{t('E-35.col.rate')}</Th>
                <Th>{t('E-35.col.started')}</Th>
                <Th>{t('E-35.col.status')}</Th>
              </tr>
            </thead>
            <tbody>
              {engagements.map((e) => (
                <tr key={e.placementId}>
                  <Td>{e.title}</Td>
                  <Td>{e.sectorLabel}</Td>
                  <Td><MoneyAmount amountMinor={e.lockedRate.amountMinor} currency={e.lockedRate.currency as 'USD'} per={e.rateUnit} /></Td>
                  <Td>{e.startOn}</Td>
                  <Td><StatusChip tone={STATUS_TONE[e.status]}>{t(`E-35.status.${e.status}` as 'E-35.status.active')}</StatusChip></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </AppSurfaceShell>
  );
}
