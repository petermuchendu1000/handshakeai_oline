import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ListDisputesAndHolds } from '@pantheons/contracts/pay';
import { Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { holdTone, payQueryTone } from '../_lib/tones';
import { t } from '../_lib/messages';

/** A-19 Pay queries and holds, `/pay/disputes` (17 §4.8, §4.9, §5.2 ListDisputesAndHolds; C4, C5). The finance queue:
 *  open pay queries and active/proposed holds, each naming its basis. A hold needs two people and a date; forfeiture
 *  waits for an upheld appeal with a fraud finding. Staff with pay:read. */
export const pageId = 'A-19';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-19.header.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const tab = sp['tab'] === 'holds' ? 'holds' : 'disputes';
  const { actor, view } = await requireActor('/pay/disputes');
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent('/pay/disputes')}`);
  const r = await runQuery(ListDisputesAndHolds, actor, { tab });
  const d = r.ok ? r.value : null;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/pay/disputes">
      <PageHeader title={t('A-19.header.title')} lede={t('A-19.header.lede')} />
      {d ? <p>{t('A-19.counts', { disputes: d.counts.openDisputes, active: d.counts.activeHolds, proposed: d.counts.proposedHolds })}</p> : null}
      <p><a href="/pay/disputes?tab=disputes">{t('A-19.tab.disputes')}</a> · <a href="/pay/disputes?tab=holds">{t('A-19.tab.holds')}</a></p>
      {tab === 'disputes' ? (
        <Card title={t('A-19.disputes.title')} headingLevel={2}>
          {!d || d.disputes.length === 0 ? <EmptyState title={t('A-19.disputes.empty')} /> : (
            <Table caption={t('A-19.disputes.title')} captionHidden density="compact">
              <thead><tr><Th>{t('A-19.disputes.ref')}</Th><Th>{t('A-19.disputes.category')}</Th><Th>{t('A-19.disputes.status')}</Th><Th>{t('A-19.disputes.decideBy')}</Th></tr></thead>
              <tbody>{d.disputes.map((q) => <tr key={q.disputeId}><Td>{q.ref}</Td><Td>{q.category}</Td><Td><StatusChip tone={payQueryTone(q.status)}>{q.status}</StatusChip></Td><Td>{q.decideByOn ? when(q.decideByOn) : '—'}</Td></tr>)}</tbody>
            </Table>
          )}
        </Card>
      ) : (
        <Card title={t('A-19.holds.title')} headingLevel={2}>
          {!d || d.holds.length === 0 ? <EmptyState title={t('A-19.holds.empty')} /> : (
            <Table caption={t('A-19.holds.title')} captionHidden density="compact">
              <thead><tr><Th>{t('A-19.holds.amount')}</Th><Th>{t('A-19.holds.basis')}</Th><Th>{t('A-19.holds.reason')}</Th><Th>{t('A-19.holds.status')}</Th></tr></thead>
              <tbody>{d.holds.map((h) => <tr key={h.holdId}><Td><MoneyAmount amountMinor={h.amountMinor} currency={h.currency} font="mono" /></Td><Td>{h.basisType}</Td><Td>{h.reasonCode}</Td><Td><StatusChip tone={holdTone(h.status)}>{h.status}</StatusChip></Td></tr>)}</tbody>
            </Table>
          )}
        </Card>
      )}
    </OpsSurfaceShell>
  );
}
