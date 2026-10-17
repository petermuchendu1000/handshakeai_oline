import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GetPractitionerPayLedger } from '@pantheons/contracts/pay';
import { Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { holdTone } from '../../_lib/tones';
import { t } from '../../_lib/messages';

/** A-18 Practitioner pay ledger, `/pay/practitioners/[id]` (17 §5.2 GetPractitionerPayLedger; C16). Pay read
 *  pseudonymously; full detail needs pay:read_full. Lines, holds, methods and adjustments with their decision
 *  records. Staff with pay:read. */
export const pageId = 'A-18';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-18.header.title') };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { actor, view } = await requireActor(`/pay/practitioners/${id}`);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(`/pay/practitioners/${id}`)}`);
  const r = await runQuery(GetPractitionerPayLedger, actor, { practitionerId: id });
  const d = r.ok ? r.value : null;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  if (!d) return <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/pay/runs"><EmptyState title={t('A-18.none')} /></OpsSurfaceShell>;
  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/pay/runs">
      <PageHeader title={t('A-18.header.title')} lede={d.masked ? t('A-18.header.masked') : t('A-18.header.full')} />
      <Card title={t('A-18.balances.title')} headingLevel={2}>
        {d.balances.length === 0 ? <EmptyState title={t('A-18.balances.empty')} /> : (
          <Table caption={t('A-18.balances.title')} captionHidden density="compact">
            <thead><tr><Th>{t('A-18.balances.currency')}</Th><Th>{t('A-18.balances.accepted')}</Th><Th>{t('A-18.balances.held')}</Th></tr></thead>
            <tbody>{d.balances.map((b) => <tr key={b.currency}><Td>{b.currency}</Td><Td><MoneyAmount amountMinor={b.acceptedMinor} currency={b.currency} font="mono" /></Td><Td><MoneyAmount amountMinor={b.heldMinor} currency={b.currency} font="mono" /></Td></tr>)}</tbody>
          </Table>
        )}
      </Card>
      <Card title={t('A-18.holds.title')} headingLevel={2}>
        {d.holds.length === 0 ? <EmptyState title={t('A-18.holds.empty')} /> : (
          <Table caption={t('A-18.holds.title')} captionHidden density="compact">
            <thead><tr><Th>{t('A-18.holds.amount')}</Th><Th>{t('A-18.holds.reason')}</Th><Th>{t('A-18.holds.status')}</Th></tr></thead>
            <tbody>{d.holds.map((h) => <tr key={h.holdId}><Td><MoneyAmount amountMinor={h.amountMinor} currency={h.currency} font="mono" /></Td><Td>{h.reasonCode}</Td><Td><StatusChip tone={holdTone(h.status)}>{h.status}</StatusChip></Td></tr>)}</tbody>
          </Table>
        )}
      </Card>
      <Card title={t('A-18.lines.title')} headingLevel={2}>
        {d.lines.length === 0 ? <EmptyState title={t('A-18.lines.empty')} /> : (
          <Table caption={t('A-18.lines.title')} captionHidden density="compact">
            <thead><tr><Th>{t('A-18.lines.date')}</Th><Th>{t('A-18.lines.type')}</Th><Th>{t('A-18.lines.amount')}</Th><Th>{t('A-18.lines.status')}</Th></tr></thead>
            <tbody>{d.lines.slice(0, 100).map((l) => <tr key={l.payLineId}><Td>{when(l.workDateOn)}</Td><Td>{l.lineType}</Td><Td><MoneyAmount amountMinor={l.amountMinor} currency={l.currency} font="mono" /></Td><Td>{l.status ?? '–'}</Td></tr>)}</tbody>
          </Table>
        )}
      </Card>
    </OpsSurfaceShell>
  );
}
