import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GetPayRun } from '@pantheons/contracts/pay';
import { Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { exceptionTone, runTone } from '../../_lib/tones';
import { t } from '../../_lib/messages';

/** A-17 Pay run, `/pay/runs/[id]` (17 §4.3, §4.4, §5.2 GetPayRun; C5, two-person). Items, exceptions and the
 *  approval state. Exceptions cannot be dropped — each is resolved before the run is ready. Staff with pay:read. */
export const pageId = 'A-17';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-17.header.title') };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { actor, view } = await requireActor(`/pay/runs/${id}`);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(`/pay/runs/${id}`)}`);
  const r = await runQuery(GetPayRun, actor, { payRunId: id });
  const d = r.ok ? r.value : null;
  if (!d) return <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/pay/runs"><EmptyState title={t('A-17.none')} /></OpsSurfaceShell>;
  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/pay/runs">
      <PageHeader title={t('A-17.header.title')} lede={t('A-17.header.lede')} />
      <Card title={t('A-17.run.title')} headingLevel={2}>
        <StatusChip tone={runTone(d.run.status)}>{d.run.status}</StatusChip>
        <p>{t('A-17.run.statements', { n: d.statementsPublished })}</p>
      </Card>
      <Card title={t('A-17.exceptions.title')} headingLevel={2}>
        {d.exceptions.length === 0 ? <EmptyState title={t('A-17.exceptions.empty')} /> : (
          <Table caption={t('A-17.exceptions.title')} captionHidden density="compact">
            <thead><tr><Th>{t('A-17.exceptions.type')}</Th><Th>{t('A-17.exceptions.severity')}</Th><Th>{t('A-17.exceptions.status')}</Th><Th>{t('A-17.exceptions.resolution')}</Th></tr></thead>
            <tbody>{d.exceptions.map((e) => <tr key={e.exceptionId}><Td>{e.type}</Td><Td><StatusChip tone={exceptionTone(e.severity, e.status)}>{e.severity}</StatusChip></Td><Td>{e.status}</Td><Td>{e.resolution ?? '—'}</Td></tr>)}</tbody>
          </Table>
        )}
      </Card>
      <Card title={t('A-17.items.title')} headingLevel={2}>
        {d.items.length === 0 ? <EmptyState title={t('A-17.items.empty')} /> : (
          <Table caption={t('A-17.items.title')} captionHidden density="compact">
            <thead><tr><Th>{t('A-17.items.practitioner')}</Th><Th>{t('A-17.items.net')}</Th><Th>{t('A-17.items.status')}</Th><Th>{t('A-17.items.attempt')}</Th></tr></thead>
            <tbody>{d.items.map((i) => <tr key={i.payRunItemId}><Td>{i.practitionerRef}</Td><Td><MoneyAmount amountMinor={i.netMinor} currency={i.currency} font="mono" /></Td><Td>{i.status}</Td><Td>{i.attemptStatus ?? '—'}</Td></tr>)}</tbody>
          </Table>
        )}
      </Card>
    </OpsSurfaceShell>
  );
}
