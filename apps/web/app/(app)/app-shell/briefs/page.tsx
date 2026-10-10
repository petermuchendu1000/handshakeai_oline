import type { Metadata } from 'next';
import { Badge, Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { ListBoardForPractitioner } from '@pantheons/contracts/staffing';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t } from '@/i18n/staffing';

/** E-16 Briefs board (signed-in): open listings matched to the practitioner, with the live reasons and no hidden score. */
export const pageId = 'E-16';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-16.header.title') };

const ELIG_TONE = { 3: 'standing', 2: 'review', 1: 'review', 0: 'neutral' } as const;

export default async function Page({ searchParams }: { searchParams: Promise<{ below?: string }> }) {
  const sp = await searchParams;
  const { actor } = await requireActor('/briefs');
  const r = await runQuery(ListBoardForPractitioner, actor, { showBelowMinimum: sp.below === '1', openToMe: true });
  const title = t('E-16.header.title');

  if (!r.ok || r.value.status === 'listings_unavailable') {
    return (
      <AppSurfaceShell title={title} currentHref="/briefs">
        <PageHeader title={title} lede={t('E-16.header.lede')} />
        <EmptyState title={t('E-16.unavailable')} icon="info" />
      </AppSurfaceShell>
    );
  }
  if (r.value.status === 'no_features') {
    return (
      <AppSurfaceShell title={title} currentHref="/briefs">
        <PageHeader title={title} lede={t('E-16.header.lede')} />
        <EmptyState title={t('E-16.noFeatures')} icon="clock" />
      </AppSurfaceShell>
    );
  }
  const { items, hiddenBelowMinimum } = r.value;
  return (
    <AppSurfaceShell title={title} currentHref="/briefs">
      <PageHeader title={title} lede={t('E-16.header.lede')} />
      {items.length === 0 ? (
        <EmptyState title={t('E-16.empty')} icon="inbox" />
      ) : (
        <Card title={title}>
          <Table caption={title} captionHidden>
            <thead>
              <tr>
                <Th>{t('E-16.col.title')}</Th>
                <Th>{t('E-16.col.sector')}</Th>
                <Th>{t('E-16.col.rate')}</Th>
                <Th>{t('E-16.col.steps')}</Th>
                <Th>{t('E-16.col.status')}</Th>
              </tr>
            </thead>
            <tbody>
              {items.map((b) => (
                <tr key={b.engagementId}>
                  <Td>
                    {b.title}
                    {b.paysLess ? <> <Badge>{t('E-16.paysLess')}</Badge></> : null}
                  </Td>
                  <Td>{b.sectorLabel}</Td>
                  <Td>
                    <MoneyAmount amountMinor={b.rate.amountMinor} currency={b.rate.currency as 'USD'} per={b.rate.unit} />
                  </Td>
                  <Td>{t('E-16.steps', { done: b.stepsDone, total: b.stepsTotal })}</Td>
                  <Td>
                    <StatusChip tone={ELIG_TONE[b.eligibilityClass as 0 | 1 | 2 | 3] ?? 'neutral'}>{t(`E-16.elig.${b.eligibilityClass}` as 'E-16.elig.3')}</StatusChip>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
      {hiddenBelowMinimum > 0 ? (
        <Card title={t('E-16.col.rate')}>
          <p>{t('E-16.hiddenBelowMinimum', { count: hiddenBelowMinimum })}</p>
        </Card>
      ) : null}
      <Card title={t('E-16.method.title')}>
        <p>{t('E-16.method.body')}</p>
      </Card>
    </AppSurfaceShell>
  );
}
