import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GetRateTables } from '@pantheons/contracts/pay';
import { Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { methodVersionTone } from '../_lib/tones';
import { t } from '../_lib/messages';

/** A-20 Rate methods (v1), `/pay/rates` (17 §4.14, §5.2 GetRateTables; C3, C17, C18). Every method version and its
 *  cards, with publication status; publication needs two distinct approvers and must not lower a locked rate. Staff
 *  with pay:read. */
export const pageId = 'A-20';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-20.header.title') };

export default async function Page() {
  const { actor, view } = await requireActor('/pay/rates');
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent('/pay/rates')}`);
  const r = await runQuery(GetRateTables, actor, {});
  const d = r.ok ? r.value : null;
  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/pay/rates">
      <PageHeader title={t('A-20.header.title')} lede={t('A-20.header.lede')} />
      {!d || d.methods.length === 0 ? <EmptyState title={t('A-20.empty')}>{t('A-20.emptyBody')}</EmptyState> : d.methods.map((m) => (
        <Card key={m.rateMethodId} title={m.name} headingLevel={2}>
          {m.versions.map((v) => (
            <div key={v.rateMethodVersionId}>
              <p>v{v.versionNo} · <StatusChip tone={methodVersionTone(v.status)}>{v.status}</StatusChip></p>
              {v.cards.length > 0 ? (
                <Table caption={`v${v.versionNo}`} captionHidden density="compact">
                  <thead><tr><Th>{t('A-20.cards.subject')}</Th><Th>{t('A-20.cards.rate')}</Th><Th>{t('A-20.cards.unit')}</Th></tr></thead>
                  <tbody>{v.cards.map((c) => <tr key={c.rateCardId}><Td>{c.paySubject}</Td><Td><MoneyAmount amountMinor={c.rateMinor} currency={c.currency} font="mono" /></Td><Td>{c.rateUnit}</Td></tr>)}</tbody>
                </Table>
              ) : null}
            </div>
          ))}
        </Card>
      ))}
    </OpsSurfaceShell>
  );
}
