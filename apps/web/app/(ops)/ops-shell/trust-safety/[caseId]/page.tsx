import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { GetCase } from '@pantheons/contracts/ops';
import { Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t } from '../../../_lib/messages';

/**
 * A-22 Case, `/trust-safety/[caseId]` (25 §5.3). The full record for one T&S case: the signals that opened it, the
 * findings and the evidence locker, any proposed actions with their C4 preview checklist, fraud findings (the only
 * exception to C5, needing a two-person human decision), and prior cases. A restriction needs at least one finding
 * backed by evidence that is not a rule output (C16), and the propose action stays blocked until every C4 guard
 * passes. A viewer excluded by separation of duties sees the case but cannot act on it.
 */
export const pageId = 'A-22';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-22.header.title', { ref: '' }).trim() };

export default async function Page({ params }: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await params;
  const path = `/trust-safety/${caseId}`;
  const { actor, view } = await requireActor(path);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(path)}`);

  const result = await runQuery(GetCase, actor, { caseId });
  const data = result.ok ? result.value : null;
  if (!data) {
    return (
      <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/trust-safety">
        <PageHeader title={caseId} breadcrumbs={[{ href: '/trust-safety', label: t('A-22.header.back') }]} linkAs={Link} />
        <EmptyState title={t('A-22.notFound')} />
      </OpsSurfaceShell>
    );
  }

  const { header } = data;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const ticks = (checklist: Readonly<Record<string, boolean>>) => {
    const entries = Object.entries(checklist);
    return `${entries.filter(([, v]) => v).length}/${entries.length}`;
  };

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/trust-safety">
      <PageHeader
        title={t('A-22.header.title', { ref: header.ref })}
        lede={`${t('A-22.header.type')}: ${header.caseType} · ${t('A-22.header.stage')}: ${header.stage}`}
        breadcrumbs={[{ href: '/trust-safety', label: t('A-22.header.back') }]}
        linkAs={Link}
      />

      {data.viewer.excluded ? <p>{t('A-22.excluded')}</p> : null}

      {/* Signals that opened or were attached to the case. */}
      <Card title={t('A-21.tabs.signals')} headingLevel={2}>
        {data.signals.length === 0 ? (
          <EmptyState title={t('A-21.signals.empty')} />
        ) : (
          <ul>
            {data.signals.map((s) => (
              <li key={s.id}>
                {s.signalType} · {s.ruleKey ? t('A-21.signals.rule', { key: s.ruleKey, version: s.ruleVersion ?? 0 }) : s.sourceKind} ·{' '}
                {t(`component.severity.${s.severity}`)}
                {s.isIndependent ? '' : ` · ${t('A-22.findings.rule')}`}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Findings. */}
      <Card title={t('A-22.findings.title')} headingLevel={2}>
        {data.findings.length === 0 ? (
          <EmptyState title={t('A-22.findings.empty')} />
        ) : (
          <Table caption={t('A-22.findings.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>#</Th>
                <Th>{t('A-21.cases.type')}</Th>
                <Th>{t('A-22.findings.rule')}</Th>
                <Th>{t('A-22.findings.evidence')}</Th>
                <Th>{t('A-22.proposals.status')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.findings.map((f) => (
                <tr key={f.id}>
                  <Td>{f.findingNo}</Td>
                  <Td>{f.category}</Td>
                  <Td>{f.ruleRef ?? '—'}</Td>
                  <Td>
                    {f.evidenceCount} ({f.nonRuleOutputEvidenceCount})
                  </Td>
                  <Td>{f.withdrawn ? <StatusChip tone="notice">{t('A-22.findings.withdrawn')}</StatusChip> : when(f.recordedAt)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Evidence locker: detector output can never advance a case on its own (C16). */}
      <Card title={t('A-22.evidence.title')} headingLevel={2}>
        {data.evidence.length === 0 ? (
          <EmptyState title={t('A-22.evidence.empty')} />
        ) : (
          <Table caption={t('A-22.evidence.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-22.evidence.role')}</Th>
                <Th>{t('A-22.evidence.visible')}</Th>
                <Th>{t('A-22.findings.rule')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.evidence.map((e) => (
                <tr key={e.evidenceItemId}>
                  <Td>{e.role}</Td>
                  <Td>
                    {e.isPractitionerVisible
                      ? t('A-22.evidence.visible')
                      : t('A-22.evidence.hidden', { reason: e.redactionReasonCode ?? '—' })}
                  </Td>
                  <Td>{e.isDetectorOutput ? t('A-22.evidence.detector') : '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Proposed actions with their C4 preview checklist. */}
      <Card title={t('A-22.proposals.title')} headingLevel={2}>
        {data.proposals.length === 0 ? (
          <EmptyState title={t('A-22.proposals.empty')} />
        ) : (
          <Table caption={t('A-22.proposals.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-22.proposals.scope')}</Th>
                <Th>{t('A-22.proposals.status')}</Th>
                <Th>{t('A-22.proposals.review')}</Th>
                <Th>{t('A-22.proposals.pay')}</Th>
                <Th>{t('A-22.proposals.checklist')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.proposals.map((p) => (
                <tr key={p.id}>
                  <Td>{p.scope}</Td>
                  <Td>{p.status}</Td>
                  <Td>{p.reviewOn}</Td>
                  <Td>{p.payEffect}</Td>
                  <Td>{ticks(p.previewChecklist)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p>{t('A-22.preview.note')}</p>
      </Card>

      {/* Fraud findings: the only exception to C5. */}
      <Card title={t('A-22.fraud.title')} headingLevel={2}>
        {data.fraudFindings.length === 0 ? (
          <EmptyState title={t('A-22.fraud.empty')} />
        ) : (
          <Table caption={t('A-22.fraud.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-22.fraud.amount')}</Th>
                <Th>{t('A-22.fraud.status')}</Th>
                <Th>{t('A-22.proposals.review')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.fraudFindings.map((f) => (
                <tr key={f.id}>
                  <Td>
                    <MoneyAmount amountMinor={f.amountMinor} currency={f.currency as 'USD'} />
                  </Td>
                  <Td>{f.status}</Td>
                  <Td>{f.approvedAt ? when(f.approvedAt) : '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Propose readiness (every C4 guard). */}
      <Card title={t('A-22.proposals.checklist')} headingLevel={2}>
        {data.guards.canPropose ? (
          <StatusChip tone="standing">{t('A-22.guards.ready')}</StatusChip>
        ) : (
          <p>{t('A-22.guards.blocked', { missing: data.guards.missing.join(', ') })}</p>
        )}
      </Card>

      {/* Prior cases for this practitioner. */}
      <Card title={t('A-22.context.title')} headingLevel={2}>
        {data.priorCases.length === 0 ? (
          <EmptyState title={t('A-22.context.empty')} />
        ) : (
          <ul>
            {data.priorCases.map((c) => (
              <li key={c.id}>
                {c.ref} · {c.caseType}
                {c.outcome ? ` · ${c.outcome}` : ''}
                {c.closedAt ? ` · ${when(c.closedAt)}` : ''}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </OpsSurfaceShell>
  );
}
