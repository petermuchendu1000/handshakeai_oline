import type { Metadata } from 'next';
import { GetPayOverview } from '@pantheons/contracts/pay';
import { Card, EmptyState, Gate, MoneyAmount, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { holdTone, nextPayTone } from './_lib/tones';
import { t } from './_lib/messages';

/**
 * E-29 Pay overview, `/pay` (17 §9, §5.2 GetPayOverview; C5, C6). What is pending, held and paid, the next pay date
 * and the method/tax action strip. Trust is the product: money is never lost, holds name their basis and a date, and
 * pay waits for setup rather than blocking earning. Read page; works with JavaScript off.
 */
export const pageId = 'E-29';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-29.header.title') };

export default async function Page() {
  const { actor } = await requireActor('/pay');
  const r = await runQuery(GetPayOverview, actor, {});
  const d = r.ok ? r.value : null;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const title = t('E-29.header.title');

  return (
    <AppSurfaceShell title={title} currentHref="/pay">
      <PageHeader title={title} lede={t('E-29.header.lede')} />

      {d?.action ? (
        <Card title={t('E-29.action.title')} headingLevel={2}>
          <StatusChip tone={d.action.tone}>{t(`E-29.action.${d.action.kind}` as never)}</StatusChip>
          <p><a href={d.action.href}>{t('E-29.action.resolve')}</a></p>
        </Card>
      ) : null}

      <Card title={t('E-29.balances.title')} headingLevel={2}>
        {!d || d.balances.length === 0 ? (
          <EmptyState title={t('E-29.balances.empty')}>{t('E-29.balances.emptyBody')}</EmptyState>
        ) : (
          <Table caption={t('E-29.balances.title')} captionHidden density="compact">
            <thead><tr><Th>{t('E-29.balances.currency')}</Th><Th>{t('E-29.balances.pending')}</Th><Th>{t('E-29.balances.held')}</Th><Th>{t('E-29.balances.inPayment')}</Th></tr></thead>
            <tbody>
              {d.balances.map((b) => (
                <tr key={b.currency}>
                  <Td>{b.currency}</Td>
                  <Td><MoneyAmount amountMinor={b.acceptedMinor} currency={b.currency} font="mono" /></Td>
                  <Td><MoneyAmount amountMinor={b.heldMinor} currency={b.currency} font="mono" /></Td>
                  <Td><MoneyAmount amountMinor={b.inPaymentMinor} currency={b.currency} font="mono" /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p>{t('E-29.balances.neverLost')}</p>
      </Card>

      {d?.nextPay ? (
        <Card title={t('E-29.next.title')} headingLevel={2}>
          <p>{t('E-29.next.on', { date: when(d.nextPay.scheduledPayOn) })}</p>
          {d.nextPay.amountMinor && d.nextPay.currency ? <p><MoneyAmount amountMinor={d.nextPay.amountMinor} currency={d.nextPay.currency} font="mono" /></p> : null}
          <StatusChip tone={nextPayTone(d.nextPay.status)}>{t(`E-29.next.${d.nextPay.status}` as never)}</StatusChip>
        </Card>
      ) : null}

      {d && d.holds.length > 0 ? (
        <Card title={t('E-29.holds.title')} headingLevel={2}>
          <Gate commitment="C5" live={t('E-29.holds.gate')} prelive={t('E-29.holds.gatePre')} as="div" />
          <Table caption={t('E-29.holds.title')} captionHidden density="compact">
            <thead><tr><Th>{t('E-29.holds.amount')}</Th><Th>{t('E-29.holds.basis')}</Th><Th>{t('E-29.holds.status')}</Th></tr></thead>
            <tbody>
              {d.holds.map((h) => (
                <tr key={h.holdId}>
                  <Td><MoneyAmount amountMinor={h.amountMinor} currency={h.currency} font="mono" /></Td>
                  <Td>{t(`E-29.holds.basis.${h.basisType}` as never)}</Td>
                  <Td><StatusChip tone={holdTone(h.status)}>{h.status}</StatusChip></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}

      <Card title={t('E-29.statements.title')} headingLevel={2}>
        {!d || d.recentStatements.length === 0 ? (
          <EmptyState title={t('E-29.statements.empty')} />
        ) : (
          <Table caption={t('E-29.statements.title')} captionHidden density="compact">
            <thead><tr><Th>{t('E-29.statements.ref')}</Th><Th>{t('E-29.statements.payOn')}</Th><Th>{t('E-29.statements.net')}</Th></tr></thead>
            <tbody>
              {d.recentStatements.map((s) => (
                <tr key={s.statementId}>
                  <Td><a href={`/pay/statements/${s.cycleId ?? s.statementId}`}>{s.ref}</a></Td>
                  <Td>{when(s.scheduledPayOn)}</Td>
                  <Td><MoneyAmount amountMinor={s.netMinor} currency={s.currency} font="mono" /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p><a href="/pay/statements">{t('E-29.statements.all')}</a> · <a href="/pay/late">{t('E-29.statements.late')}</a> · <a href="/pay/setup">{t('E-29.statements.setup')}</a></p>
      </Card>
    </AppSurfaceShell>
  );
}
