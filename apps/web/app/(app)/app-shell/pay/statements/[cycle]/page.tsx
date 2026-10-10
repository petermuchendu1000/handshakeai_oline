import type { Metadata } from 'next';
import { GetStatement } from '@pantheons/contracts/pay';
import { Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th, formatDate, formatDuration } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { lineTone, statementTone } from '../../_lib/tones';
import { t } from '../../_lib/messages';

/** E-30 Statement, `/pay/statements/[cycle]` (17 §4.4, §5.2 GetStatement; C5 statement before money, C6
 *  re-derivation). Shows paid, held-aside and pending lines, the document hash and the contracting entity. Rendered
 *  server-side and still works with the PDF absent. */
export const pageId = 'E-30';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-30.detail.title') };

export default async function Page({ params }: { params: Promise<{ cycle: string }> }) {
  const { cycle } = await params;
  const { actor } = await requireActor(`/pay/statements/${cycle}`);
  const isCycle = /^[0-9a-f-]{36}$/.test(cycle);
  const r = await runQuery(GetStatement, actor, isCycle ? { cycleId: cycle } : { statementId: cycle });
  const d = r.ok ? r.value : null;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const title = t('E-30.detail.title');
  if (!d || d.mode === 'none' || !d.statement) {
    return (
      <AppSurfaceShell title={title} currentHref="/pay">
        <PageHeader title={title} />
        <EmptyState title={t('E-30.detail.none')}>{t('E-30.detail.noneBody')}</EmptyState>
      </AppSurfaceShell>
    );
  }
  const s = d.statement;
  return (
    <AppSurfaceShell title={title} currentHref="/pay">
      <PageHeader title={`${title} · ${s.ref}`} lede={t('E-30.detail.payOn', { date: when(s.scheduledPayOn) })} />
      <Card title={t('E-30.detail.summary')} headingLevel={2}>
        <p>{t('E-30.detail.gross')}: <MoneyAmount amountMinor={s.grossMinor} currency={s.currency} font="mono" /></p>
        <p>{t('E-30.detail.credits')}: <MoneyAmount amountMinor={s.creditsMinor} currency={s.currency} font="mono" /></p>
        <p>{t('E-30.detail.held')}: <MoneyAmount amountMinor={s.heldMinor} currency={s.currency} font="mono" /></p>
        <p>{t('E-30.detail.net')}: <MoneyAmount amountMinor={s.netMinor} currency={s.currency} font="mono" /></p>
        <p><StatusChip tone={statementTone(s.status)}>{s.status}</StatusChip></p>
        <p>{t('E-30.detail.entity', { name: s.contractingEntity.legalName })}</p>
        <p>{t('E-30.detail.hash', { hash: s.documentSha256.slice(0, 16) })}</p>
      </Card>
      <Card title={t('E-30.detail.lines')} headingLevel={2}>
        {d.lines.length === 0 ? <EmptyState title={t('E-30.detail.noLines')} /> : (
          <Table caption={t('E-30.detail.lines')} captionHidden density="compact">
            <thead><tr><Th>{t('E-30.detail.type')}</Th><Th>{t('E-30.detail.time')}</Th><Th>{t('E-30.detail.amount')}</Th><Th>{t('E-30.detail.lineStatus')}</Th></tr></thead>
            <tbody>
              {d.lines.map((l) => (
                <tr key={l.payLineId}>
                  <Td>{l.lineType}</Td>
                  <Td>{l.paidSeconds != null ? formatDuration(l.paidSeconds) : '—'}</Td>
                  <Td><MoneyAmount amountMinor={l.amountMinor} currency={s.currency} font="mono" /></Td>
                  <Td><StatusChip tone={lineTone(l.status)}>{l.status}</StatusChip></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </AppSurfaceShell>
  );
}
