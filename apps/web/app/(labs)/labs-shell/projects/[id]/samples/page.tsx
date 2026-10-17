import type { Metadata } from 'next';
import { GetSample } from '@pantheons/contracts/quality';
import { Card, EmptyState, Link, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { Unavailable, one, type Search } from '../../../../../_quality/parts';
import { t } from '../../../../../_quality/messages';

/**
 * L-13 Sample inspector, `/projects/:id/samples` (16 §5.2 `quality.GetSample`), with the selected item in
 * `?item=`, so every view deep-links and works with JavaScript off. Items carry their statuses; a verdict
 * appears only once the item has cleared review, and until then the page says so rather than showing a blank.
 *
 * Reviews on an item are shown as the Referee's field-qualified label with the issues and clauses they cited.
 * No practitioner identity and no per-person time appear anywhere (C9, C20).
 */
export const pageId = 'L-13';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-13.header.title') };

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const path = `/projects/${id}/samples`;
  const { actor } = await requireActor(path);
  const itemId = one(sp, 'item');

  const result = await runQuery(GetSample, actor, { projectId: id, ...(itemId !== null ? { itemId } : {}) });
  const title = t('L-13.header.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/">
        <PageHeader title={title} />
        <Unavailable title={t('L-13.unavailable')} retryHref={path} supportHref="/support" />
      </LabSurfaceShell>
    );
  }

  const { items, detail } = result.value;

  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader title={title} lede={t('L-13.header.lede')} />

      <div className="pa-q-stack">
        <Card title={title} headingLevel={2}>
          {items.length === 0 ? (
            <EmptyState title={t('L-13.empty')} headingLevel={3} icon="inbox" />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={title} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-13.col.item')}</Th>
                    <Th>{t('L-13.col.verdict')}</Th>
                    <Th>{t('L-13.col.reviewed')}</Th>
                    <Th>{t('L-13.col.flagged')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.itemId}>
                      <Td>
                        <Link href={`${path}?item=${item.itemId}`}>
                          <code className="pa-mono">{item.itemId.slice(0, 8)}</code>
                        </Link>
                      </Td>
                      <Td>{item.verdictVersion === null ? t('L-13.detail.notAccepted') : `v${item.verdictVersion}`}</Td>
                      <Td>{item.reviewed ? t('L-13.yes') : t('L-13.no')}</Td>
                      <Td>
                        {item.flagged ? <StatusChip tone="notice">{t('L-13.yes')}</StatusChip> : t('L-13.no')}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('L-13.detail.title')} headingLevel={2}>
          {detail === null ? (
            <EmptyState title={t('L-13.detail.empty')} headingLevel={3} />
          ) : (
            <>
              <p className="pa-q-tile__label">{t('L-13.detail.verdict')}</p>
              {detail.verdict === null ? (
                <p>{t('L-13.verdictHidden')}</p>
              ) : (
                <dl>
                  {Object.entries(detail.verdict).map(([key, value]) => (
                    <div key={key}>
                      <dt className="pa-q-tile__label">{key}</dt>
                      <dd>
                        <code className="pa-mono">{JSON.stringify(value)}</code>
                      </dd>
                    </div>
                  ))}
                </dl>
              )}

              <p className="pa-q-tile__label">{t('L-13.detail.standard')}</p>
              <p>
                <code className="pa-mono">{detail.standardVersionId ?? '–'}</code>
              </p>

              <p className="pa-q-tile__label">{t('L-13.detail.versions')}</p>
              {detail.versions.length === 0 ? (
                <p className="pa-q-meta">{t('L-13.detail.empty')}</p>
              ) : (
                <ul className="pa-q-list">
                  {detail.versions.map((v) => (
                    <li key={v.versionNo}>
                      v{v.versionNo} · {v.howReached.replace(/_/g, ' ')} · {v.finalisedReason.replace(/_/g, ' ')} ·{' '}
                      <time dateTime={v.recordedAt}>{when(v.recordedAt)}</time>
                    </li>
                  ))}
                </ul>
              )}

              <p className="pa-q-tile__label">{t('L-13.detail.reviews')}</p>
              {detail.reviews.length === 0 ? (
                <p className="pa-q-meta">{t('L-13.verdictHidden')}</p>
              ) : (
                <ul className="pa-q-list">
                  {detail.reviews.map((r, i) => (
                    <li key={`${r.refereeLabel}-${i}`}>
                      <p>
                        {t('E-27.evidence.referee', { label: r.refereeLabel })}
                        {r.outcomeType === null ? '' : ` · ${r.outcomeType.replace(/_/g, ' ')}`}
                      </p>
                      {r.decidedAt === null ? null : (
                        <p className="pa-q-meta">
                          <time dateTime={r.decidedAt}>{when(r.decidedAt)}</time>
                        </p>
                      )}
                      {r.issues.length === 0 ? null : (
                        <>
                          <p className="pa-q-tile__label">{t('L-13.detail.issues')}</p>
                          <ul className="pa-q-list">
                            {r.issues.map((issue, j) => (
                              <li key={`${issue.clauseId}-${j}`}>
                                <p className="pa-q-meta">
                                  {issue.categoryKey} ·{' '}
                                  {issue.severity === 'must_fix' ? t('E-27.issues.mustFix') : t('E-27.issues.note')} ·{' '}
                                  <code className="pa-mono">{issue.clauseId.slice(0, 8)}</code>
                                </p>
                                <p>{issue.comment}</p>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Card>
      </div>
    </LabSurfaceShell>
  );
}
