import type { Metadata } from 'next';
import { Card, EmptyState, PageHeader, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { GetPanelBuilder } from '@pantheons/contracts/staffing';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { t } from '@/i18n/staffing';

/** L-07 Panel: the confirmed panel spec's requirements, funnel counts per must row and the forming stages (counts only, C20/X10). */
export const pageId = 'L-07';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-07.header.title') };

const SPEC_TONE = { draft: 'review', confirmed: 'standing', superseded: 'neutral' } as const;
const STAGE_KEYS = ['admitted', 'withAvailability', 'invited', 'onboarding', 'ready', 'active'] as const;

/** A readable one-line summary of a requirement row's criterion (the kind plus any label it carries). */
function criterionSummary(kind: string, criterion: Record<string, unknown>): string {
  const label = criterion['label'] ?? criterion['value'] ?? criterion['name'];
  return typeof label === 'string' ? `${kind}: ${label}` : kind;
}

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { actor } = await requireActor(`/projects/${projectId}/panel`);
  const r = await runQuery(GetPanelBuilder, actor, { projectId });
  const title = t('L-07.header.title');
  if (!r.ok || !r.value.projectAvailable) {
    return (
      <LabSurfaceShell title={title} currentHref="/">
        <PageHeader title={title} />
        <EmptyState title={t('L-07.notFound')} icon="info" />
      </LabSurfaceShell>
    );
  }
  const b = r.value;
  const count = (n: number | null): string => (n === null ? t('L-07.suppressed') : String(n));
  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader title={title} lede={t('L-07.header.lede')} />
      {b.spec === null ? (
        <EmptyState title={t('L-07.noSpec')} icon="inbox" />
      ) : (
        <>
          <Card title={title}>
            <Table caption={title} captionHidden>
              <tbody>
                <tr><Th scope="row">{t('L-07.spec.status')}</Th><Td><StatusChip tone={SPEC_TONE[b.spec.status]}>{t(`L-07.status.${b.spec.status}` as 'L-07.status.confirmed')}</StatusChip></Td></tr>
                <tr><Th scope="row">{t('L-07.spec.places')}</Th><Td>{b.spec.placesNeeded}</Td></tr>
                {b.spec.targetReadyOn ? <tr><Th scope="row">{t('L-07.spec.targetReady')}</Th><Td>{b.spec.targetReadyOn}</Td></tr> : null}
              </tbody>
            </Table>
          </Card>

          <Card title={t('L-07.rows.title')}>
            {b.rows.length === 0 ? (
              <p>{t('L-07.rows.none')}</p>
            ) : (
              <Table caption={t('L-07.rows.title')} captionHidden>
                <thead><tr><Th>{t('L-07.col.requirement')}</Th><Th>{t('L-07.col.strength')}</Th><Th numeric>{t('L-07.col.pool')}</Th></tr></thead>
                <tbody>
                  {b.rows.map((row) => (
                    <tr key={row.position}>
                      <Td>{criterionSummary(row.kind, row.criterion)}</Td>
                      <Td><StatusChip tone={row.strength === 'must' ? 'review' : 'neutral'}>{t(`L-07.strength.${row.strength}` as 'L-07.strength.must')}</StatusChip></Td>
                      <Td numeric>{b.poolAvailable ? count(row.cumulativePool) : t('L-07.poolUnavailable')}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card title={t('L-07.stages.title')}>
            <Table caption={t('L-07.stages.title')} captionHidden>
              <tbody>
                {STAGE_KEYS.map((k) => (
                  <tr key={k}><Th scope="row">{t(`L-07.stage.${k}` as 'L-07.stage.admitted')}</Th><Td numeric>{count(b.stages[k])}</Td></tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </>
      )}
    </LabSurfaceShell>
  );
}
