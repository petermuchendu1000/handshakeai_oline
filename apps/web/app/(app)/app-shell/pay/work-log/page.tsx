import type { Metadata } from 'next';
import { Card, EmptyState, PageHeader, StatusChip, Table, Td, Th, formatDate, formatDuration, formatEstimate } from '@pantheons/ui';
import { GetWorkLog } from '@pantheons/contracts/work';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { t, type MessageKey } from '@/i18n/messages';
import { AppSurfaceShell } from '@/shells/surface-shells';

/** E-31 Work log: estimate vs actual per brief, with pauses and corrections. Read page, works with JavaScript off. */
export const pageId = 'E-31';
export const metadata: Metadata = { title: t('E-31.header.title') };

type Search = Promise<Record<string, string | string[] | undefined>>;

const STATUS_KEY: Record<string, MessageKey> = {
  submitted: 'E-31.status.submitted',
  accepted: 'E-31.status.accepted',
  in_review: 'E-31.status.in_review',
};

export default async function Page({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const overEstimateOnly = sp['over'] === '1';
  const { actor } = await requireActor('/pay/work-log');
  const r = await runQuery(GetWorkLog, actor, { overEstimateOnly });
  const title = t('E-31.header.title');
  const rows = r.ok ? r.value.rows : [];
  return (
    <AppSurfaceShell title={title} currentHref="/pay">
      <PageHeader title={title} />
      <p>{t('E-31.lede')}</p>

      {r.ok ? (
        <Card title={t('E-31.summary.hours')}>
          <p className="pa-mono">{formatDuration(r.value.summary.totalSeconds)}</p>
          <p>{t('E-31.summary.overPaid')}: <span className="pa-mono">{formatDuration(r.value.summary.overEstimateSeconds)}</span></p>
          {r.value.summary.medianRatioBps !== null ? (
            <p>
              {t('E-31.summary.ratio', { ratio: (r.value.summary.medianRatioBps / 10000).toFixed(1) })}
              <br />
              <span className="pa-ws-report-tile__help">{t('E-31.summary.ratioNote')}</span>
            </p>
          ) : null}
        </Card>
      ) : null}

      {rows.length === 0 ? (
        <EmptyState title={t('E-31.empty')} icon="clock" />
      ) : (
        <Table caption={t('E-31.table.caption')}>
          <thead>
            <tr>
              <Th>{t('E-31.table.date')}</Th>
              <Th>{t('E-31.table.item')}</Th>
              <Th>{t('E-31.table.meter')}</Th>
              <Th>{t('E-31.table.logged')}</Th>
              <Th>{t('E-31.table.pauses')}</Th>
              <Th>{t('E-31.table.status')}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const est = row.estimate;
              const over = est && row.totalSeconds > est.maxSeconds ? row.totalSeconds - est.maxSeconds : 0;
              const meterText = est
                ? t('E-31.meterText', { range: formatEstimate(est.minSeconds, est.maxSeconds), logged: formatDuration(row.totalSeconds), over: over > 0 ? t('E-31.over', { over: formatDuration(over) }) : '' })
                : formatDuration(row.totalSeconds);
              return (
                <tr key={row.sessionId}>
                  <Td>{formatDate(row.openedAt, { timeZone: actor.timeZone })}</Td>
                  <Td><code className="pa-mono">{row.briefRef ?? '–'}</code></Td>
                  <Td>{meterText}</Td>
                  <Td className="pa-mono">{formatDuration(row.totalSeconds)}</Td>
                  <Td>{row.pauseCount}</Td>
                  <Td>{row.briefStatus && STATUS_KEY[row.briefStatus] ? <StatusChip tone="review">{t(STATUS_KEY[row.briefStatus] as MessageKey)}</StatusChip> : '–'}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </AppSurfaceShell>
  );
}
