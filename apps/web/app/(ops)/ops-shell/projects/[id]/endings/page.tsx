import type { Metadata } from 'next';
import { Badge, Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { GetWindDownPlan } from '@pantheons/contracts/staffing';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t } from '@/i18n/staffing';
import { endingBatchTone, endingNoticeTone, placementTone } from '../../_lib/tones';

/** A-10 Wind-down and endings: live placements and ending batches with wind-down pay (C2); counts/pseudonyms only. */
export const pageId = 'A-10';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-10.header.title') };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const { actor } = await requireActor(`/projects/${projectId}/endings`);
  const r = await runQuery(GetWindDownPlan, actor, { projectId });
  const title = t('A-10.header.title');
  if (!r.ok) {
    return (
      <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/projects">
        <PageHeader title={title} />
        <EmptyState title={t('A-10.noAccess')} icon="lock" />
      </OpsSurfaceShell>
    );
  }
  const plan = r.value;
  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/projects">
      <PageHeader title={title} lede={t('A-10.header.lede')} />

      <Card title={t('A-10.live.title')}>
        {plan.livePlacements.length === 0 ? (
          <p>{t('A-10.live.none')}</p>
        ) : (
          <Table caption={t('A-10.live.title')} captionHidden>
            <thead>
              <tr><Th>{t('A-10.col.pseudonym')}</Th><Th>{t('A-10.col.status')}</Th><Th>{t('A-10.col.start')}</Th><Th>{t('A-10.col.plannedEnd')}</Th><Th numeric>{t('A-10.col.notice')}</Th><Th>{t('A-10.col.earliestFull')}</Th><Th>{t('A-10.col.rate')}</Th></tr>
            </thead>
            <tbody>
              {plan.livePlacements.map((p) => (
                <tr key={p.placementId}>
                  <Td>{p.pseudonym ?? '–'}</Td>
                  <Td><StatusChip tone={placementTone(p.status)}>{p.status}</StatusChip></Td>
                  <Td>{p.startOn}</Td>
                  <Td>{p.plannedEndOn ?? '–'}</Td>
                  <Td numeric>{p.noticeDays}</Td>
                  <Td>{p.earliestFullNoticeOn}</Td>
                  <Td><MoneyAmount amountMinor={p.lockedRate.amountMinor} currency={p.lockedRate.currency as 'USD'} per={p.rateUnit} /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {plan.batches.length === 0 ? (
        <Card title={t('A-10.batches.title')}><p>{t('A-10.batches.none')}</p></Card>
      ) : (
        plan.batches.map((batch) => (
          <Card key={batch.batchId} title={`${t('A-10.batch.scope')}: ${batch.scope}`}>
            <p className="pa-small">
              {t('A-10.batch.reason')}: {batch.reasonCode} · <StatusChip tone={endingBatchTone(batch.status)}>{batch.status}</StatusChip>
              {batch.requiresSecondApprover ? <> <Badge>{t('A-10.batch.secondApprover')}</Badge></> : null}
            </p>
            <p>{t('A-10.batch.windDown')}: <MoneyAmount amountMinor={batch.totalWindDown.amountMinor} currency={batch.totalWindDown.currency as 'USD'} /> · {t('A-10.batch.proposedEnd')}: {batch.proposedEndOn}</p>
            {batch.notices.length > 0 ? (
              <Table caption={t('A-10.batch.scope')} captionHidden>
                <thead>
                  <tr><Th>{t('A-10.col.ref')}</Th><Th>{t('A-10.col.pseudonym')}</Th><Th>{t('A-10.col.status')}</Th><Th>{t('A-10.col.endOn')}</Th><Th>{t('A-10.col.windDown')}</Th></tr>
                </thead>
                <tbody>
                  {batch.notices.map((n) => (
                    <tr key={n.endingNoticeId}>
                      <Td><span className="pa-mono">{n.ref}</span></Td>
                      <Td>{n.pseudonym ?? '–'}</Td>
                      <Td><StatusChip tone={endingNoticeTone(n.status)}>{n.blockedErrorCode ?? n.status}</StatusChip></Td>
                      <Td>{n.endOn}</Td>
                      <Td><MoneyAmount amountMinor={n.windDown.amountMinor} currency={n.windDown.currency as 'USD'} /></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            ) : null}
          </Card>
        ))
      )}
    </OpsSurfaceShell>
  );
}
