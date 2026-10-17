import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GetAppealsQueue } from '@pantheons/contracts/standing';
import { Banner, Button, Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t } from './_lib/messages';
import { appealClockTone } from './_lib/tones';
import { takeNextAction } from './actions';
import './_lib/standing.css';

/**
 * A-24 Appeals queue (`/appeals`): every request for a review within the reviewer's grant scope, held pay first,
 * with the per-viewer eligibility (excluded cases show as existence and rule only). Independent reviewers and the
 * appeals lead; staff two-step sign-in required (18 §5.2, A-24).
 */
export const pageId = 'A-24';

export const metadata: Metadata = { title: t('A-24.header.title') };

type Search = Promise<Record<string, string | string[] | undefined>>;
const FILTERS = ['all', 'mine', 'unassigned', 'at_risk', 'escalated'] as const;

export default async function Page({ searchParams }: { searchParams: Search }) {
  const { actor, view } = await requireActor('/appeals');
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent('/appeals')}`);
  const sp = await searchParams;
  const filter = (FILTERS as readonly string[]).includes(String(sp['filter'])) ? (sp['filter'] as (typeof FILTERS)[number]) : 'all';
  const result = await runQuery(GetAppealsQueue, actor, { filter });
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const title = t('A-24.header.title');

  if (!result.ok) {
    return (
      <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/appeals">
        <PageHeader title={title} lede={t('A-24.header.lede')} />
        <Banner tone="notice">{t('component.standing.unavailable')}</Banner>
      </OpsSurfaceShell>
    );
  }
  const { counts, rows, excluded } = result.value;

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/appeals">
      <PageHeader
        title={title}
        lede={t('A-24.header.lede')}
        action={<form action={takeNextAction}><Button type="submit" variant="primary">{t('A-24.take')}</Button></form>}
      />

      <div className="pa-counts">
        <Card title={t('A-24.counts.open')}><p className="pa-kpi">{counts.open}</p></Card>
        <Card title={t('A-24.counts.unassigned')}><p className="pa-kpi">{counts.unassigned}</p></Card>
        <Card title={t('A-24.counts.atRisk')}><p className="pa-kpi">{counts.atRisk}</p></Card>
        <Card title={t('A-24.counts.breached')}><p className="pa-kpi">{counts.breached}</p></Card>
        <Card title={t('A-24.counts.escalated')}><p className="pa-kpi">{counts.escalated}</p></Card>
      </div>

      <nav className="pa-filters" aria-label={t('A-24.header.title')}>
        {FILTERS.map((f) => (
          <a key={f} href={`/appeals?filter=${f}`} aria-current={f === filter ? 'page' : undefined}>{t(`A-24.filter.${f}`)}</a>
        ))}
      </nav>

      {rows.length === 0 ? (
        <EmptyState title={t('A-24.empty.title')}>{t('A-24.empty.body')}</EmptyState>
      ) : (
        <Table caption={title} captionHidden density="compact">
          <thead>
            <tr>
              <Th>{t('A-24.table.ref')}</Th>
              <Th>{t('A-24.table.type')}</Th>
              <Th>{t('A-24.table.level')}</Th>
              <Th>{t('A-24.table.submitted')}</Th>
              <Th>{t('A-24.table.due')}</Th>
              <Th>{t('A-24.table.clock')}</Th>
              <Th>{t('A-24.table.held')}</Th>
              <Th>{t('A-24.table.assigned')}</Th>
              <Th>{t('A-24.table.eligibility')}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.appealId}>
                <Td>{row.ref}</Td>
                <Td>{row.subjectType}</Td>
                <Td>{row.reviewLevel}</Td>
                <Td>{when(row.submittedAt)}</Td>
                <Td>{when(row.decisionDueAt)}</Td>
                <Td><StatusChip tone={appealClockTone(row.clockState)}>{t(`A-24.clock.${row.clockState}`)}</StatusChip></Td>
                <Td>{row.heldAmountMinor !== null && row.heldCurrency !== null ? <StatusChip tone="notice"><MoneyAmount amountMinor={row.heldAmountMinor} currency={row.heldCurrency as 'USD'} /></StatusChip> : '–'}</Td>
                <Td>{row.assignedToMe ? t('A-24.assigned.me') : row.assigned ? t('A-24.assigned.yes') : t('A-24.assigned.no')}</Td>
                <Td><a href={`/appeals/${row.appealId}`}>{t('A-24.eligibility.open')}</a></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {excluded.length > 0 ? (
        <Card title={t('A-24.excluded.title')}>
          <p className="pa-muted">{t('A-24.excluded.body', { n: excluded.length })}</p>
        </Card>
      ) : null}
    </OpsSurfaceShell>
  );
}
