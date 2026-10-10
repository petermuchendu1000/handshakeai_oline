import type { Metadata } from 'next';
import { GetPaySetup } from '@pantheons/contracts/pay';
import { Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t } from '../_lib/messages';

/** E-33 Pay setup, `/pay/setup` (17 §4.13, §5.2 GetPaySetup; C15, C20, D-29). Pick a rail, add a payout method and
 *  the tax form. Setup is never a precondition for earning — pay waits for you. The method and tax forms post to the
 *  pay.SetupPayoutMethod / pay.SubmitTaxForm server actions (wired by the web-integration owner). Works JS-off. */
export const pageId = 'E-33';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-33.header.title') };

export default async function Page() {
  const { actor } = await requireActor('/pay/setup');
  const r = await runQuery(GetPaySetup, actor, {});
  const d = r.ok ? r.value : null;
  return (
    <AppSurfaceShell title={t('E-33.header.title')} currentHref="/pay">
      <PageHeader title={t('E-33.header.title')} lede={t('E-33.header.lede')} />
      <Card title={t('E-33.readiness.title')} headingLevel={2}>
        {!d ? <EmptyState title={t('E-33.readiness.loading')} /> : (
          <>
            <StatusChip tone={d.readiness.ready ? 'standing' : 'notice'}>{d.readiness.ready ? t('E-33.readiness.ready') : t('E-33.readiness.incomplete')}</StatusChip>
            {d.readiness.missing.length > 0 ? <ul>{d.readiness.missing.map((m) => <li key={m}>{t(`E-33.readiness.missing.${m}` as never)}</li>)}</ul> : null}
            <p>{t('E-33.readiness.waits')}</p>
          </>
        )}
      </Card>
      <Card title={t('E-33.rails.title')} headingLevel={2}>
        {!d || d.rails.length === 0 ? (
          <EmptyState title={t('E-33.rails.empty')}>{t('E-33.rails.emptyBody')}</EmptyState>
        ) : (
          <Table caption={t('E-33.rails.title')} captionHidden density="compact">
            <thead><tr><Th>{t('E-33.rails.rail')}</Th><Th>{t('E-33.rails.currency')}</Th><Th>{t('E-33.rails.speed')}</Th></tr></thead>
            <tbody>
              {d.rails.map((rail) => (
                <tr key={rail.payRailId}><Td>{rail.rail}</Td><Td>{rail.payoutCurrency}</Td><Td>{rail.speedMinBusinessDays}–{rail.speedMaxBusinessDays}d</Td></tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Card title={t('E-33.method.title')} headingLevel={2}>
        {d?.methods.length ? (
          <Table caption={t('E-33.method.title')} captionHidden density="compact">
            <thead><tr><Th>{t('E-33.method.hint')}</Th><Th>{t('E-33.method.status')}</Th></tr></thead>
            <tbody>{d.methods.map((m) => <tr key={m.payoutMethodId}><Td>{m.displayHint ?? `${m.rail} · ${m.payoutCurrency}`}</Td><Td><StatusChip tone={m.status === 'ready' ? 'standing' : 'notice'}>{m.status}</StatusChip></Td></tr>)}</tbody>
          </Table>
        ) : <EmptyState title={t('E-33.method.empty')} />}
        {d?.methodChangeHoldHours ? <p>{t('E-33.method.hold', { hours: d.methodChangeHoldHours })}</p> : null}
      </Card>
      <Card title={t('E-33.tax.title')} headingLevel={2}>
        {d?.taxProfile ? (
          <p>{d.taxProfile.formType.toUpperCase()} · <StatusChip tone={d.taxProfile.status === 'valid' ? 'standing' : 'notice'}>{d.taxProfile.status}</StatusChip></p>
        ) : d?.taxFormNeeded ? (
          <p>{t('E-33.tax.needed', { form: d.taxFormNeeded.formType.toUpperCase() })}</p>
        ) : <EmptyState title={t('E-33.tax.empty')} />}
        <p>{t('E-33.tax.note')}</p>
      </Card>
    </AppSurfaceShell>
  );
}
