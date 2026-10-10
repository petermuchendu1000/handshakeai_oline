import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { GetApplicantQueue } from '@pantheons/contracts/vetting';
import { Card, EmptyState, PageHeader, StatusChip, TabNav, Table, Td, Th } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t, tDynamic } from '../../../(app)/app-shell/_vetting/messages';

/**
 * A-02 Applications queue, `/vetting` (ops). People waiting on a decision, field-scoped by RLS; results waiting to
 * be issued; capacity decisions to confirm; and the panels' forecast capacity (C7). Labs are pseudonymous by
 * default (P §4): the queue shows a pseudonym, never a name.
 */
export const pageId = 'A-02';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-02.header.title') };

const TABS = ['ready', 'waiting_applicant', 'in_progress', 'decided_recently'] as const;
const DEMAND_KEY = { open: 'A-02.demand.open', waitlist_only: 'A-02.demand.waitlist_only', closed: 'A-02.demand.closed' } as const;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor, view } = await requireActor('/vetting');
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent('/vetting')}`);
  const sp = await searchParams;
  const statusParam = typeof sp['status'] === 'string' ? sp['status'] : 'ready';
  const status = (TABS as readonly string[]).includes(statusParam) ? (statusParam as (typeof TABS)[number]) : 'ready';

  const result = await runQuery(GetApplicantQueue, actor, { status });
  const data = result.ok ? result.value : null;
  const title = t('A-02.header.title');

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/vetting">
      <PageHeader title={title} lede={t('A-02.header.deck')} />

      <TabNav
        label={title}
        items={TABS.map((key) => ({
          href: `/vetting?status=${key}`,
          label: t(`A-02.tabs.${key}`),
          current: key === status,
          ...(data ? { count: data.counts[key === 'waiting_applicant' ? 'waitingApplicant' : key === 'decided_recently' ? 'decidedRecently' : key === 'in_progress' ? 'inProgress' : 'ready'] } : {}),
        }))}
      />

      <Card title={t(`A-02.tabs.${status}`)} headingLevel={2}>
        {!data || data.rows.length === 0 ? (
          <EmptyState title={t('A-02.queue.empty')} />
        ) : (
          <Table caption={t(`A-02.tabs.${status}`)} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-02.queue.ref')}</Th>
                <Th>{t('A-02.queue.who')}</Th>
                <Th>{t('A-02.queue.field')}</Th>
                <Th>{t('A-02.queue.steps')}</Th>
                <Th>{t('A-02.queue.flags')}</Th>
                <Th>{t('A-02.queue.open')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.applicationId}>
                  <Td>{r.ref}</Td>
                  <Td>{r.pseudonym ?? '—'}</Td>
                  <Td>{r.fieldLabel ?? '—'}</Td>
                  <Td>{r.stepsDone}/{r.stepsTotal}</Td>
                  <Td>
                    {r.isOverdue ? <StatusChip tone="restricted">{t('A-02.queue.overdue')}</StatusChip> : null}
                    {r.isPaused ? <StatusChip tone="notice">{t('A-02.queue.paused')}</StatusChip> : null}
                  </Td>
                  <Td><Link href={`/vetting/${r.applicationId}`}>{t('A-02.queue.open')}</Link></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {data && data.resultsToIssue.length > 0 ? (
        <Card title={t('A-02.results.title')} headingLevel={2}>
          <ul>{data.resultsToIssue.map((x) => <li key={x.attemptId}>{x.qualificationName}{x.proposedBandCode ? ` · ${x.proposedBandCode}` : ''}</li>)}</ul>
        </Card>
      ) : null}

      {data && data.demand.length > 0 ? (
        <Card title={t('A-02.demand.title')} headingLevel={2}>
          <ul>
            {data.demand.map((d) => (
              <li key={d.panelId}>
                {d.fieldLabel ?? '—'} · {d.available && d.intakeStatus ? `${tDynamic(DEMAND_KEY[d.intakeStatus], 'A-02.demand.open')}${d.placesRemaining !== null ? ` · ${t('A-02.demand.places', { places: d.placesRemaining })}` : ''}` : t('A-02.demand.unavailable')}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </OpsSurfaceShell>
  );
}
