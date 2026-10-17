import type { Metadata } from 'next';
import { GetBatch, GetDatasheet } from '@pantheons/contracts/delivery';
import { Banner, Button, Card, EmptyState, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { BatchStatus, Checksum, Unavailable, formatBytes, securityTierLabel } from '../../../../../../_delivery/parts';
import { t } from '../../../../../../_delivery/messages';
import { criterionTone } from '../../../../../../_quality/tones';

/**
 * L-16 Datasheet, `/projects/:id/deliveries/:batchId` (21 §5.2 `delivery.GetBatch` + `delivery.GetDatasheet`).
 * What is in the batch, how it was judged, which items were excluded and why, and the file manifest with
 * per-file checksums and sizes. The JSON datasheet is the canonical record; the Markdown rendered here comes
 * from it, which the page states so a reader knows which artefact to keep.
 *
 * A draft datasheet is labelled as a draft that becomes final at delivery, and a corrected datasheet carries
 * the correction banner: the delivered record and its signed manifest are never rewritten. No practitioner
 * identity appears (C20); credential and panel facts stay at the aggregate level the datasheet states.
 */
export const pageId = 'L-16';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-16.header.title') };

export default async function Page({ params }: { params: Promise<{ id: string; batchId: string }> }) {
  const { id, batchId } = await params;
  const path = `/projects/${id}/deliveries/${batchId}`;
  const { actor } = await requireActor(path);
  const [batchResult, sheetResult] = await Promise.all([
    runQuery(GetBatch, actor, { batchId }),
    runQuery(GetDatasheet, actor, { batchId }),
  ]);
  const title = t('L-16.header.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const back = `/projects/${id}/deliveries`;

  if (!batchResult.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/">
        <PageHeader title={title} />
        <Unavailable title={t('L-16.unavailable')} retryHref={path} supportHref="/support" />
      </LabSurfaceShell>
    );
  }

  const batch = batchResult.value;
  if (batch === null) {
    return (
      <LabSurfaceShell title={title} currentHref="/">
        <PageHeader title={title} />
        <EmptyState title={t('L-16.notFound')} action={<Button href={back}>{t('L-16.back')}</Button>} />
      </LabSurfaceShell>
    );
  }

  const sheet = sheetResult.ok ? sheetResult.value : null;

  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader
        title={title}
        eyebrow={batch.ref}
        lede={t('L-16.header.lede')}
        action={<Button href={back} variant="secondary">{t('L-16.back')}</Button>}
      />

      {sheet !== null ? (
        <Banner tone={sheet.status === 'final' ? 'standing' : 'review'} live="polite">
          {sheet.status === 'final' ? t('L-16.status.final') : t('L-16.status.draft')}
        </Banner>
      ) : null}
      {batch.filesDeletedAt === null ? null : (
        <Banner tone="review" live="polite">
          {t('L-15.contentDeleted', { on: when(batch.filesDeletedAt) })}
        </Banner>
      )}

      <div className="pa-q-stack">
        <Card title={t('L-16.section.header')} headingLevel={2}>
          <dl>
            <div>
              <dt className="pa-q-tile__label">{t('L-15.col.status')}</dt>
              <dd>
                <BatchStatus value={batch.status} />
              </dd>
            </div>
            <div>
              <dt className="pa-q-tile__label">{t('L-15.col.items')}</dt>
              <dd>
                {batch.itemCount}
                {batch.correctionCount > 0 ? ` (+${batch.correctionCount})` : ''}
              </dd>
            </div>
            <div>
              <dt className="pa-q-tile__label">{t('L-15.col.briefTypes')}</dt>
              <dd>{batch.briefTypes.length === 0 ? '–' : batch.briefTypes.join(', ')}</dd>
            </div>
            <div>
              <dt className="pa-q-tile__label">{t('L-15.col.tier')}</dt>
              <dd>{securityTierLabel(batch.securityTier)}</dd>
            </div>
            <div>
              <dt className="pa-q-tile__label">{t('L-15.col.checksum')}</dt>
              <dd>
                <Checksum sha256={batch.manifestSha256} />
              </dd>
            </div>
            <div>
              <dt className="pa-q-tile__label">{t('L-15.col.size')}</dt>
              <dd>{formatBytes(batch.totalBytes)}</dd>
            </div>
            <div>
              <dt className="pa-q-tile__label">{t('L-15.col.date')}</dt>
              <dd>{batch.deliveredAt === null ? '–' : <time dateTime={batch.deliveredAt}>{when(batch.deliveredAt)}</time>}</dd>
            </div>
          </dl>
          <p className="pa-q-meta">{t('L-16.retention', { on: batch.retentionUntil })}</p>
        </Card>

        <Card title={t('L-16.section.criteria')} headingLevel={2}>
          {batch.criteria.length === 0 ? (
            <EmptyState title={t('L-16.criteria.empty')} headingLevel={3} />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={t('L-16.section.criteria')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-16.criteria.col.criterion')}</Th>
                    <Th>{t('L-16.criteria.col.threshold')}</Th>
                    <Th>{t('L-16.criteria.col.measured')}</Th>
                    <Th>{t('L-15.col.status')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {batch.criteria.map((c) => (
                    <tr key={c.criterionKey}>
                      <Td>{c.criterionKey.replace(/_/g, ' ')}</Td>
                      <Td>
                        {c.operator} {c.thresholdInt ?? '–'}
                      </Td>
                      <Td>{c.measuredInt ?? '–'}</Td>
                      <Td>
                        <StatusChip tone={criterionTone(c.met ? 'met' : 'not_met')}>
                          {c.met ? t('L-16.criteria.met') : t('L-16.criteria.notMet')}
                        </StatusChip>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('L-16.section.files')} headingLevel={2}>
          {batch.files.length === 0 ? (
            <EmptyState title={t('L-16.files.empty')} headingLevel={3} />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={t('L-16.section.files')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-16.files.col.path')}</Th>
                    <Th>{t('L-16.files.col.role')}</Th>
                    <Th>{t('L-16.files.col.rows')}</Th>
                    <Th>{t('L-16.files.col.size')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {batch.files.map((f) => (
                    <tr key={f.pathInBatch}>
                      <Td>
                        <code className="pa-mono">{f.pathInBatch}</code>
                      </Td>
                      <Td>
                        {f.role.replace(/_/g, ' ')}
                        {f.briefType === null ? '' : ` · ${f.briefType}`}
                      </Td>
                      <Td>{f.rowCount ?? '–'}</Td>
                      <Td>{formatBytes(f.sizeBytes)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('L-16.exclusions.title')} headingLevel={2}>
          {batch.exclusions.length === 0 ? (
            <EmptyState title={t('L-16.exclusions.empty')} headingLevel={3} icon="check" />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={t('L-16.exclusions.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-16.exclusions.col.item')}</Th>
                    <Th>{t('L-16.exclusions.col.reason')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {batch.exclusions.map((e) => (
                    <tr key={e.itemId}>
                      <Td>
                        <code className="pa-mono">{e.itemId.slice(0, 8)}</code>
                      </Td>
                      <Td>{e.reason.replace(/_/g, ' ')}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('L-16.markdown.title')} headingLevel={2}>
          <p className="pa-q-meta">{t('component.datasheet.canonicalNote')}</p>
          {sheet === null ? (
            <EmptyState title={t('L-16.notFound')} headingLevel={3} />
          ) : (
            <pre className="pa-mono pa-q-scroll">{sheet.markdown}</pre>
          )}
        </Card>
      </div>
    </LabSurfaceShell>
  );
}
