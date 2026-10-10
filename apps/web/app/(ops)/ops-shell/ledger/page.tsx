import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Card, EmptyState, PageHeader, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { GetFreezePanel, GetMetricsConsole } from '@pantheons/contracts/ledger';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t } from '../../../(marketing)/ledger/_lib/messages';

/**
 * A-26 Ledger metrics console: every metric with its definition version, computation and data-quality checks, and the
 * quarter-freeze panel (checklist, sign-offs, hashes). `ledger_metrics:read` (aal2 staff); the query returns empty
 * when the grant is missing.
 */
export const pageId = 'A-26';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-26.header.title') };

const STATUS_TONE = { draft: 'neutral', live_internal: 'review', published: 'standing', retired: 'restricted' } as const;

export default async function Page({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const sp = await searchParams;
  const { actor, view } = await requireActor('/ledger');
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent('/ledger')}`);
  const console = await runQuery(GetMetricsConsole, actor, sp.m ? { slugOrKey: sp.m } : {});
  const freeze = await runQuery(GetFreezePanel, actor, {});
  const title = t('A-26.header.title');
  const metrics = console.ok ? console.value.metrics : [];
  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/ledger">
      <PageHeader title={title} lede={t('A-26.header.lede')} />
      {metrics.length === 0 ? (
        <EmptyState title={t('A-26.noAccess')} icon="lock" />
      ) : (
        <Card title={title}>
          <Table caption={title} captionHidden>
            <thead><tr><Th>{t('A-26.col.key')}</Th><Th>{t('A-26.col.name')}</Th><Th>{t('A-26.col.status')}</Th><Th>{t('A-26.col.current')}</Th></tr></thead>
            <tbody>
              {metrics.map((m) => (
                <tr key={m.metricId}>
                  <Td><span className="pa-mono">{m.key}</span></Td>
                  <Td>{m.name}</Td>
                  <Td><StatusChip tone={STATUS_TONE[m.status as keyof typeof STATUS_TONE] ?? 'neutral'}>{m.status}</StatusChip></Td>
                  <Td className="pa-mono">{m.currentValue ?? '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      {console.ok && console.value.detail ? (
        <Card title={`${console.value.detail.key} · ${t('A-26.detail.versions')}`}>
          <Table caption={`${console.value.detail.key} versions`} captionHidden>
            <thead><tr><Th>v</Th><Th>status</Th><Th>computation_ref</Th><Th>query_sha256</Th></tr></thead>
            <tbody>
              {console.value.detail.versions.map((v) => (
                <tr key={v.versionId}><Td>{v.versionNo}</Td><Td>{v.status}</Td><Td className="pa-mono">{v.computationRef}</Td><Td className="pa-mono">{v.querySha256.slice(0, 12)}…</Td></tr>
              ))}
            </tbody>
          </Table>
          {console.value.detail.dataQuality.length > 0 ? (
            <>
              <h3>{t('A-26.detail.dq')}</h3>
              <ul>{console.value.detail.dataQuality.map((d, i) => <li key={i}>{d.checkKey}: <StatusChip tone={d.result === 'fail' ? 'restricted' : d.result === 'warn' ? 'review' : 'standing'}>{d.result}</StatusChip> {d.observed ?? ''}</li>)}</ul>
            </>
          ) : null}
        </Card>
      ) : null}

      {freeze.ok && freeze.value ? (
        <Card title={`${t('A-26.freeze.title')} · ${freeze.value.quarter}`}>
          <p><StatusChip tone="review">{freeze.value.status}</StatusChip> settle {freeze.value.settleOn} · due {freeze.value.dueOn}</p>
          <h3>{t('A-26.freeze.checklist')}</h3>
          <ul>
            {Object.entries(freeze.value.checklist).map(([k, ok]) => <li key={k}>{ok ? '✓' : '✗'} {k}</li>)}
          </ul>
          {freeze.value.signoffs.length > 0 ? (
            <>
              <h3>{t('A-26.freeze.signoffs')}</h3>
              <ul>{freeze.value.signoffs.map((s, i) => <li key={i}>{s.role}: {s.decision}</li>)}</ul>
            </>
          ) : null}
          {freeze.value.snapshotSha256 ? <p className="pa-mono pa-muted">snapshot {freeze.value.snapshotSha256.slice(0, 16)}…</p> : null}
        </Card>
      ) : null}
    </OpsSurfaceShell>
  );
}
