import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ListSignalsAndCases } from '@pantheons/contracts/ops';
import { Card, EmptyState, PageHeader, StatusChip, TabNav, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t } from '../../_lib/messages';

/**
 * A-21 Trust & safety, `/trust-safety` (25 §5.3). The T&S console: untriaged signals, open cases, active
 * restrictions, protective locks and recently closed cases. A rule never restricts, locks or dismisses anyone — it
 * only raises a signal for a person to review (AP4). Practitioners and labs are pseudonymous here; a report's text
 * stays hidden until a staff member reveals it for a stated purpose (C9, C16). Nothing restricted is invisible.
 */
export const pageId = 'A-21';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-21.header.title') };

const TABS = ['signals', 'cases', 'restrictions', 'locks', 'closed'] as const;
const SEV_TONE = { low: 'neutral', medium: 'notice', high: 'review', critical: 'restricted' } as const;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor, view } = await requireActor('/trust-safety');
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent('/trust-safety')}`);

  const sp = await searchParams;
  const tabParam = typeof sp['tab'] === 'string' ? sp['tab'] : 'signals';
  const tab = (TABS as readonly string[]).includes(tabParam) ? (tabParam as (typeof TABS)[number]) : 'signals';

  const result = await runQuery(ListSignalsAndCases, actor, {});
  const data = result.ok ? result.value : null;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const title = t('A-21.header.title');
  const sev = (s: 'low' | 'medium' | 'high' | 'critical') => t(`component.severity.${s}`);

  const counts = {
    signals: data?.signals.filter((s) => s.status === 'new').length ?? 0,
    cases: data?.openCases.length ?? 0,
    restrictions: data && data.restrictions.available ? data.restrictions.value.length : 0,
    locks: data?.locks.length ?? 0,
    closed: data?.closedCases.length ?? 0,
  };

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/trust-safety">
      <PageHeader title={title} lede={t('A-21.header.lede')} />
      <p>{t('A-21.states.note')}</p>

      <TabNav
        label={title}
        items={TABS.map((key) => ({ href: `/trust-safety?tab=${key}`, label: t(`A-21.tabs.${key}`), current: key === tab, count: counts[key] }))}
      />

      {tab === 'signals' ? (
        <Card title={t('A-21.tabs.signals')} headingLevel={2}>
          {!data || data.signals.length === 0 ? (
            <EmptyState title={t('A-21.signals.empty')} />
          ) : (
            <Table caption={t('A-21.tabs.signals')} captionHidden density="compact">
              <thead>
                <tr>
                  <Th>{t('A-21.signals.signal')}</Th>
                  <Th>{t('A-21.signals.source')}</Th>
                  <Th>{t('A-21.signals.severity')}</Th>
                  <Th>{t('A-21.signals.subject')}</Th>
                  <Th>{t('A-21.signals.related')}</Th>
                  <Th>{t('A-21.signals.age')}</Th>
                </tr>
              </thead>
              <tbody>
                {data.signals.map((s) => (
                  <tr key={s.id}>
                    <Td>
                      {s.caseId ? <Link href={`/trust-safety/${s.caseId}`}>{s.signalType}</Link> : s.signalType}
                      {s.reportTextMasked ? <> · {t('A-21.signals.reportMasked')}</> : null}
                    </Td>
                    <Td>{s.ruleKey ? t('A-21.signals.rule', { key: s.ruleKey, version: s.ruleVersion ?? 0 }) : s.sourceKind}</Td>
                    <Td>
                      <StatusChip tone={SEV_TONE[s.severity]}>{sev(s.severity)}</StatusChip>
                    </Td>
                    <Td>{s.subjectPseudonym}</Td>
                    <Td>{s.relatedSignals}</Td>
                    <Td>{when(s.detectedAt)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      ) : null}

      {tab === 'cases' || tab === 'closed' ? (
        <Card title={t(tab === 'closed' ? 'A-21.tabs.closed' : 'A-21.tabs.cases')} headingLevel={2}>
          {(() => {
            const cases = tab === 'closed' ? data?.closedCases ?? [] : data?.openCases ?? [];
            return cases.length === 0 ? (
              <EmptyState title={t('A-21.cases.empty')} />
            ) : (
              <Table caption={t('A-21.tabs.cases')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('A-21.cases.ref')}</Th>
                    <Th>{t('A-21.cases.type')}</Th>
                    <Th>{t('A-21.cases.stage')}</Th>
                    <Th>{t('A-21.signals.subject')}</Th>
                    <Th>{t('A-21.cases.informed')}</Th>
                    <Th>{t('A-21.cases.payHeld')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {cases.map((c) => (
                    <tr key={c.id}>
                      <Td>
                        <Link href={`/trust-safety/${c.id}`}>{c.ref}</Link>
                      </Td>
                      <Td>{c.caseType}</Td>
                      <Td>{c.stage}</Td>
                      <Td>{c.subjectPseudonym}</Td>
                      <Td>{c.practitionerInformed ? t('A-21.cases.yes') : t('A-21.cases.no')}</Td>
                      <Td>{c.payHeld ? t('A-21.cases.yes') : t('A-21.cases.no')}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            );
          })()}
        </Card>
      ) : null}

      {tab === 'restrictions' ? (
        <Card title={t('A-21.tabs.restrictions')} headingLevel={2}>
          {!data || !data.restrictions.available ? (
            <EmptyState title={t('A-21.restrictions.unavailable')} />
          ) : data.restrictions.value.length === 0 ? (
            <EmptyState title={t('A-21.restrictions.empty')} />
          ) : (
            <Table caption={t('A-21.tabs.restrictions')} captionHidden density="compact">
              <thead>
                <tr>
                  <Th>{t('A-21.restrictions.scope')}</Th>
                  <Th>{t('A-21.restrictions.kind')}</Th>
                  <Th>{t('A-21.restrictions.review')}</Th>
                  <Th>{t('A-21.cases.ref')}</Th>
                </tr>
              </thead>
              <tbody>
                {data.restrictions.value.map((r) => (
                  <tr key={r.restrictionId}>
                    <Td>{r.scope}</Td>
                    <Td>{r.kind}</Td>
                    <Td>{r.reviewOn ?? '—'}</Td>
                    <Td>{r.caseRef ?? '—'}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      ) : null}

      {tab === 'locks' ? (
        <Card title={t('A-21.tabs.locks')} headingLevel={2}>
          {!data || data.locks.length === 0 ? (
            <EmptyState title={t('A-21.locks.empty')} />
          ) : (
            <Table caption={t('A-21.tabs.locks')} captionHidden density="compact">
              <thead>
                <tr>
                  <Th>{t('A-21.locks.subject')}</Th>
                  <Th>{t('A-21.locks.trigger')}</Th>
                  <Th>{t('A-21.locks.status')}</Th>
                  <Th>{t('A-21.locks.reviewDue')}</Th>
                  <Th>{t('A-21.locks.notified')}</Th>
                </tr>
              </thead>
              <tbody>
                {data.locks.map((l) => (
                  <tr key={l.id}>
                    <Td>{l.subjectPseudonym}</Td>
                    <Td>{l.trigger}</Td>
                    <Td>{l.status}</Td>
                    <Td>{l.reviewDueAt ? when(l.reviewDueAt) : '—'}</Td>
                    <Td>{l.notified ? t('A-21.cases.yes') : t('A-21.cases.no')}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      ) : null}
    </OpsSurfaceShell>
  );
}
