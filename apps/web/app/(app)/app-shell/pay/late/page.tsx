import type { Metadata } from 'next';
import { GetLateCompensationLog } from '@pantheons/contracts/pay';
import { Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t } from '../_lib/messages';

/** E-34 Late pay log, `/pay/late` (17 §4.7, §5.2 GetLateCompensationLog; C5, D-28). When pay is late through our
 *  fault or the rail's, a credit is due and accrues daily until it is paid. Read page; works with JavaScript off. */
export const pageId = 'E-34';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-34.header.title') };

export default async function Page() {
  const { actor } = await requireActor('/pay/late');
  const r = await runQuery(GetLateCompensationLog, actor, {});
  const d = r.ok ? r.value : null;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  return (
    <AppSurfaceShell title={t('E-34.header.title')} currentHref="/pay">
      <PageHeader title={t('E-34.header.title')} lede={t('E-34.header.lede')} />
      <Card title={t('E-34.log.title')} headingLevel={2}>
        {!d || d.incidents.length === 0 ? (
          <EmptyState title={t('E-34.log.empty')}>{t('E-34.log.emptyBody')}</EmptyState>
        ) : (
          <Table caption={t('E-34.log.title')} captionHidden density="compact">
            <thead><tr><Th>{t('E-34.log.payOn')}</Th><Th>{t('E-34.log.daysLate')}</Th><Th>{t('E-34.log.affected')}</Th><Th>{t('E-34.log.credit')}</Th><Th>{t('E-34.log.status')}</Th></tr></thead>
            <tbody>
              {d.incidents.map((i) => (
                <tr key={i.incidentId}>
                  <Td>{when(i.scheduledPayOn)}</Td>
                  <Td>{i.businessDaysLate}</Td>
                  <Td><MoneyAmount amountMinor={i.affectedAmountMinor} currency={i.currency} font="mono" /></Td>
                  <Td>{i.creditMinor ? <MoneyAmount amountMinor={i.creditMinor} currency={i.currency} font="mono" /> : <MoneyAmount amountMinor={i.accruedCreditMinor} currency={i.currency} font="mono" />}</Td>
                  <Td><StatusChip tone={i.status === 'credited' ? 'standing' : i.status === 'not_compensable' ? 'notice' : 'standing'}>{i.status}</StatusChip></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p>{t('E-34.log.accrues')}</p>
      </Card>
    </AppSurfaceShell>
  );
}
