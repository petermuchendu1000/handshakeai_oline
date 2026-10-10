import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GetGoldSets } from '@pantheons/contracts/quality';
import { Card, EmptyState, Link, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { Unavailable, one, type Search } from '../../../../_quality/parts';
import { t } from '../../../../_quality/messages';

/**
 * A-13 Reference (gold) set manager, `/qa/gold` (16 §5.2 `quality.GetGoldSets`). Sets, their published
 * versions, the adjudications behind each item and the items currently under reference review.
 *
 * The lede states the invariant the module enforces: a retroactive change to a reference answer never lowers
 * a pass that was already issued. Items under review are counted, not hidden.
 */
export const pageId = 'A-13';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-13.header.title') };

const ITEM_LABEL: Record<string, 'A-13.item.active' | 'A-13.item.disputed' | 'A-13.item.retired'> = {
  active: 'A-13.item.active',
  disputed: 'A-13.item.disputed',
  retired: 'A-13.item.retired',
};

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const path = '/qa/gold';
  const { actor, view } = await requireActor(path);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(path)}`);

  const versionId = one(sp, 'version');
  const result = await runQuery(GetGoldSets, actor, { ...(versionId !== null ? { goldSetVersionId: versionId } : {}) });
  const title = t('A-13.header.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok) {
    return (
      <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/qa">
        <PageHeader title={title} />
        <Unavailable title={t('A-13.unavailable')} retryHref={path} supportHref="/qa" />
      </OpsSurfaceShell>
    );
  }

  const { sets, selected, disputedCount } = result.value;

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/qa">
      <PageHeader title={title} lede={t('A-13.header.lede')} />

      <div className="pa-q-stack">
        {disputedCount > 0 ? <p className="pa-q-meta">{t('A-13.disputed', { n: disputedCount })}</p> : null}

        <Card title={title} headingLevel={2}>
          {sets.length === 0 ? (
            <EmptyState title={t('A-13.empty')} headingLevel={3} />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={title} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('A-13.col.name')}</Th>
                    <Th>{t('A-13.col.field')}</Th>
                    <Th>{t('A-13.col.purpose')}</Th>
                    <Th>{t('A-13.col.status')}</Th>
                    <Th>{t('A-13.versions.title')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {sets.map((s) => (
                    <tr key={s.goldSetId}>
                      <Td>{s.name}</Td>
                      <Td>
                        <code className="pa-mono">{s.fieldId.slice(0, 8)}</code>
                      </Td>
                      <Td>{s.purpose.replace(/_/g, ' ')}</Td>
                      <Td>
                        <StatusChip tone={s.status === 'active' ? 'standing' : 'review'}>{s.status.replace(/_/g, ' ')}</StatusChip>
                      </Td>
                      <Td>
                        <ul className="pa-q-list">
                          {s.versions.map((v) => (
                            <li key={v.goldSetVersionId}>
                              <Link href={`${path}?version=${v.goldSetVersionId}`}>{t('A-13.version', { no: v.versionNo })}</Link>{' '}
                              · {v.itemCount} · {v.status.replace(/_/g, ' ')}
                              {v.publishedAt === null ? '' : ' · '}
                              {v.publishedAt === null ? null : <time dateTime={v.publishedAt}>{when(v.publishedAt)}</time>}
                            </li>
                          ))}
                        </ul>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        {selected === null ? null : (
          <Card title={t('A-13.items.title')} headingLevel={2}>
            {selected.items.length === 0 ? (
              <EmptyState title={t('A-13.items.empty')} headingLevel={3} />
            ) : (
              <div className="pa-q-scroll">
                <Table caption={t('A-13.items.title')} captionHidden density="compact">
                  <thead>
                    <tr>
                      <Th>{t('A-13.item.col.item')}</Th>
                      <Th>{t('A-13.item.col.status')}</Th>
                      <Th>{t('A-13.item.col.adjudicators')}</Th>
                      <Th>{t('A-13.item.col.agreement')}</Th>
                      <Th>{t('A-13.item.col.exposures')}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.items.map((item) => (
                      <tr key={item.goldItemId}>
                        <Td>
                          <code className="pa-mono">{item.itemId.slice(0, 8)}</code>
                        </Td>
                        <Td>
                          <StatusChip tone={item.status === 'active' ? 'standing' : item.status === 'disputed' ? 'notice' : 'review'}>
                            {t(ITEM_LABEL[item.status] ?? 'A-13.item.active')}
                          </StatusChip>
                        </Td>
                        <Td>{item.adjudicatorCount}</Td>
                        <Td>
                          {item.adjudicationAgreementBps === null
                            ? t('L-12.cellHidden')
                            : `${(item.adjudicationAgreementBps / 100).toFixed(1)}%`}
                        </Td>
                        <Td>{t('A-13.item.exposures', { n: item.exposureCount })}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            )}
          </Card>
        )}
      </div>
    </OpsSurfaceShell>
  );
}
