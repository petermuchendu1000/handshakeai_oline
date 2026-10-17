import type { Metadata } from 'next';
import { Card, EmptyState, PageHeader, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { GetCapacityPlanner } from '@pantheons/contracts/staffing';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t } from '@/i18n/staffing';

/** A-05 Capacity and intake: field table, forecasts, the recommendation, the idle count and the published waits (C7). */
export const pageId = 'A-05';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-05.header.title') };

const INTAKE_TONE = { open: 'standing', waitlist_only: 'review', closed: 'restricted' } as const;

export default async function Page() {
  const { actor } = await requireActor('/capacity');
  const r = await runQuery(GetCapacityPlanner, actor, {});
  const title = t('A-05.header.title');
  const panels = r.ok ? r.value.panels : [];
  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/capacity">
      <PageHeader title={title} lede={t('A-05.header.lede')} />
      {!r.ok ? (
        <EmptyState title={t('A-05.noAccess')} icon="lock" />
      ) : panels.length === 0 ? (
        <EmptyState title={t('A-05.empty')} icon="inbox" />
      ) : (
        <Card title={title}>
          <Table caption={title} captionHidden>
            <thead>
              <tr>
                <Th>{t('A-05.col.panel')}</Th>
                <Th>{t('A-05.col.intake')}</Th>
                <Th numeric>{t('A-05.col.places')}</Th>
                <Th numeric>{t('A-05.col.admitted')}</Th>
                <Th numeric>{t('A-05.col.waitlisted')}</Th>
                <Th numeric>{t('A-05.col.idle')}</Th>
                <Th numeric>{t('A-05.col.recommended')}</Th>
                <Th>{t('A-05.col.expectedWait')}</Th>
              </tr>
            </thead>
            <tbody>
              {panels.map((p) => (
                <tr key={p.panelId}>
                  <Td><span className="pa-mono">{p.slug}</span></Td>
                  <Td><StatusChip tone={INTAKE_TONE[p.intakeStatus]}>{t(`A-05.intake.${p.intakeStatus}` as 'A-05.intake.open')}</StatusChip></Td>
                  <Td numeric>{p.placesRemaining}</Td>
                  <Td numeric>{p.admitted}</Td>
                  <Td numeric>{p.waitlisted}</Td>
                  <Td numeric>{p.idle ?? '–'}</Td>
                  <Td numeric>{p.placesRecommended ?? '–'}</Td>
                  <Td>
                    {p.forecastStatus === 'stale' && p.forecastAsOf ? t('A-05.staleForecast', { date: p.forecastAsOf.slice(0, 10) }) : p.publishedExpectedOn ?? t('A-05.noForecast')}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </OpsSurfaceShell>
  );
}
