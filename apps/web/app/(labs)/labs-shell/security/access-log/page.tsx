import type { Metadata } from 'next';
import { Card, EmptyState, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { GetAuditLog, GetAuditSummary, GetConfigParameter } from '@pantheons/contracts/platform';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { t, tDynamic } from '../../../../_platform/messages';

/**
 * L-19 Access log, `/security/access-log` (26 §4.6, §5.2 `GetAuditLog` / `GetAuditSummary`; C16).
 *
 * Every time our staff or a system job touched this tenant's data, with the reason they gave. Practitioner
 * activity appears only as aggregated counts (D-19), never as individual lines, because a lab may see what we
 * did with its data and how much work happened — not watch individuals.
 *
 * Read-only and server-rendered, so it works with JavaScript off; the filters are a plain GET form.
 */
export const pageId = 'L-19';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-19.header.title'), description: t('L-19.header.lede', { years: 7 }) };

type Params = Promise<{ action?: string; result?: string }>;

export default async function Page({ searchParams }: { searchParams: Params }) {
  const sp = await searchParams;
  const path = '/security/access-log';
  const { actor } = await requireActor(path);
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  const [log, summary, retentionYears] = await Promise.all([
    runQuery(GetAuditLog, actor, {
      limit: 50,
      ...(sp.action ? { action: sp.action } : {}),
      ...(sp.result === 'denied' || sp.result === 'success' ? { result: sp.result } : {}),
    }),
    runQuery(GetAuditSummary, actor, {}),
    runQuery(GetConfigParameter, actor, { key: 'platform.audit_retention_years' }),
  ]);

  const years = retentionYears.ok && retentionYears.value && typeof retentionYears.value.value === 'number' ? retentionYears.value.value : null;
  const title = t('L-19.header.title');

  if (!log.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/security">
        <PageHeader title={title} />
        <EmptyState title={t('L-19.unavailable')} icon="info" headingLevel={2} />
      </LabSurfaceShell>
    );
  }

  return (
    <LabSurfaceShell title={title} currentHref="/security">
      <div data-page-id={pageId}>
        {/* The retention period is a parameter, never a literal in copy (00 §12.3); with no value the sentence
            that would state it is left out rather than guessed. */}
        <PageHeader title={title} {...(years === null ? {} : { lede: t('L-19.header.lede', { years }) })} />

        {summary.ok ? (
          <Card title={t('L-19.summary.title')} headingLevel={2}>
            <dl className="pa-facts">
              <dt>{t('L-19.summary.exports')}</dt>
              <dd>{summary.value.exportCount}</dd>
              <dt>{t('L-19.summary.permissionChanges')}</dt>
              <dd>{summary.value.permissionChangeCount}</dd>
              <dt>{t('L-19.summary.denied')}</dt>
              <dd>{summary.value.deniedCount}</dd>
              {summary.value.staffAccessByPurpose.map((p) => (
                <span key={p.purposeCode} className="pa-facts__pair">
                  <dt>{`${t('L-19.summary.staffAccess')}: ${p.purposeCode}`}</dt>
                  <dd>{p.eventCount}</dd>
                </span>
              ))}
            </dl>
            <p className="pa-meta">{t('L-19.summary.asOf', { time: when(summary.value.asOf) })}</p>
          </Card>
        ) : null}

        <Card title={t('L-19.rows.title')} headingLevel={2}>
          <form method="get" action={path} className="pa-filters">
            <label htmlFor="l19-result">{t('L-19.col.result')}</label>
            <select id="l19-result" name="result" defaultValue={sp.result ?? ''}>
              <option value="">—</option>
              <option value="success">{t('L-19.result.success')}</option>
              <option value="denied">{t('L-19.result.denied')}</option>
            </select>
            <button type="submit">{t('L-19.col.action')}</button>
          </form>
          {log.value.rows.length === 0 ? (
            <EmptyState title={t('L-19.empty')} icon="check" headingLevel={3} />
          ) : (
            <div className="pa-scroll">
              <Table caption={t('L-19.rows.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-19.col.when')}</Th>
                    <Th>{t('L-19.col.who')}</Th>
                    <Th>{t('L-19.col.action')}</Th>
                    <Th>{t('L-19.col.object')}</Th>
                    <Th>{t('L-19.col.reason')}</Th>
                    <Th>{t('L-19.col.result')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {log.value.rows.map((row) => (
                    <tr key={row.id}>
                      <Td>
                        <time dateTime={row.recordedAt}>{when(row.recordedAt)}</time>
                      </Td>
                      {/* A staff role, never a name: D-82 shows the role and the purpose, not the person. */}
                      <Td>{row.actorRole ?? tDynamic(`L-19.actor.${row.actorKind}`, 'L-19.actor.system')}</Td>
                      <Td>{row.action}</Td>
                      <Td>{row.objectType}</Td>
                      <Td>{row.purposeCode ?? '—'}</Td>
                      <Td>
                        <StatusChip tone={row.result === 'denied' ? 'restricted' : 'standing'}>
                          {t(row.result === 'denied' ? 'L-19.result.denied' : 'L-19.result.success')}
                        </StatusChip>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('L-19.aggregated.title')} headingLevel={2}>
          <p className="pa-meta">{t('L-19.aggregated.lede')}</p>
          {log.value.aggregated.length === 0 ? (
            <EmptyState title={t('L-19.emptyAggregated')} icon="info" headingLevel={3} />
          ) : (
            <div className="pa-scroll">
              <Table caption={t('L-19.aggregated.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-19.aggregated.col.day')}</Th>
                    <Th>{t('L-19.aggregated.col.action')}</Th>
                    <Th>{t('L-19.aggregated.col.count')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {log.value.aggregated.map((line) => (
                    <tr key={`${line.dayOn}-${line.actorKind}-${line.action}`}>
                      <Td>{line.dayOn}</Td>
                      <Td>{line.action}</Td>
                      <Td>{line.eventCount}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>
      </div>
    </LabSurfaceShell>
  );
}
