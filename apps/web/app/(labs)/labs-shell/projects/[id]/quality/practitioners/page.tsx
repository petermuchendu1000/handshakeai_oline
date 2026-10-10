import type { Metadata } from 'next';
import { GetPerformanceTables } from '@pantheons/contracts/quality';
import { Banner, Card, EmptyState, PageHeader, Table, Td, Th } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { Unavailable } from '../../../../../../_quality/parts';
import { t } from '../../../../../../_quality/messages';

/**
 * L-12 Practitioner quality, `/projects/:id/quality/practitioners` (16 §5.2 `quality.GetPerformanceTables`).
 * Pseudonymous rows only: a stable pseudonym, the share accepted on first review and reference accuracy, each
 * with its interval and n. No names, no identities, and no per-person time — a lab directs the work, not the
 * people (C9, C20).
 *
 * The whole panel is withheld when it holds fewer practitioners than the minimum, and a single cell is
 * withheld below the minimum item count; both are stated with their thresholds rather than left blank.
 */
export const pageId = 'L-12';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-12.header.title') };

const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const path = `/projects/${id}/quality/practitioners`;
  const { actor } = await requireActor(path);
  const result = await runQuery(GetPerformanceTables, actor, { projectId: id });
  const title = t('L-12.header.title');

  if (!result.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/">
        <PageHeader title={title} />
        <Unavailable title={t('L-12.unavailable')} retryHref={path} supportHref="/support" />
      </LabSurfaceShell>
    );
  }

  const tables = result.value;
  const cell = (v: { value: number; low: number; high: number; n: number } | null) =>
    v === null
      ? t('L-12.cellHidden')
      : `${pct(v.value)} · ${t('L-11.figure.ci', { low: pct(v.low), high: pct(v.high) })} · ${t('L-11.figure.n', { n: v.n })}`;

  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader title={title} lede={t('L-12.header.lede')} />

      {tables.hidden ? (
        <Banner tone="review" live="polite">
          {t('L-12.hidden', { min: tables.minPanel })}
        </Banner>
      ) : null}

      <div className="pa-q-stack">
        <Card title={title} headingLevel={2}>
          {tables.hidden ? (
            <EmptyState title={t('L-12.hidden', { min: tables.minPanel })} headingLevel={3} icon="lock" />
          ) : tables.rows.length === 0 ? (
            <EmptyState title={t('L-12.empty')} headingLevel={3} />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={title} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-12.col.pseudonym')}</Th>
                    <Th>{t('L-12.col.accepted')}</Th>
                    <Th>{t('L-12.col.goldAccuracy')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {tables.rows.map((r) => (
                    <tr key={r.pseudonym}>
                      <Td>{r.pseudonym}</Td>
                      <Td>{cell(r.acceptedOnFirstReview)}</Td>
                      <Td>{cell(r.goldAccuracy)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
          <p className="pa-q-meta">{t('L-12.minItems', { n: tables.minItems })}</p>
        </Card>
      </div>
    </LabSurfaceShell>
  );
}
