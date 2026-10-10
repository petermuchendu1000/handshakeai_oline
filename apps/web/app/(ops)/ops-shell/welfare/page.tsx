import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GetWelfareOverview } from '@pantheons/contracts/ops';
import { Card, EmptyState, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t } from '../../_lib/messages';
import { welfareRequestTone } from '../../_lib/tones';

/**
 * A-23 Protected Assignments welfare, `/welfare` (25 §4.9, §5.3; C14, C15). Sensitive work stays opt-in,
 * premium-paid, capped and supported, and stepping away carries no penalty. Individual welfare data is visible only
 * to the Welfare lead (C15, D-54); everyone else sees aggregates, and a project with fewer than the small-number
 * threshold of practitioners is suppressed. Cap overrides can only lower a cap, never raise it.
 */
export const pageId = 'A-23';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-23.header.title') };

const hours = (sec: number): string => `${Math.round((sec / 3600) * 10) / 10}`;
const capLabel = (daily: number | null, weekly: number | null): string =>
  [daily != null ? `${hours(daily)}/d` : null, weekly != null ? `${hours(weekly)}/wk` : null].filter(Boolean).join(' · ') || '—';

export default async function Page() {
  const { actor, view } = await requireActor('/welfare');
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent('/welfare')}`);

  const result = await runQuery(GetWelfareOverview, actor, {});
  const data = result.ok ? result.value : null;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const title = t('A-23.header.title');

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/welfare">
      <PageHeader title={title} lede={t('A-23.header.lede')} />
      {!data || !data.individual ? <p>{t('A-23.aggregateOnly')}</p> : null}

      {/* Welfare requests (individual view only; the lead acknowledges within the SLA). */}
      {data?.individual ? (
        <Card title={t('A-23.requests.title')} headingLevel={2}>
          {data.requests.length === 0 ? (
            <EmptyState title={t('A-23.requests.empty')} />
          ) : (
            <Table caption={t('A-23.requests.title')} captionHidden density="compact">
              <thead>
                <tr>
                  <Th>{t('A-23.requests.ref')}</Th>
                  <Th>{t('A-23.requests.kind')}</Th>
                  <Th>{t('A-23.requests.subject')}</Th>
                  <Th>{t('A-23.requests.status')}</Th>
                  <Th>{t('A-23.requests.due')}</Th>
                </tr>
              </thead>
              <tbody>
                {data.requests.map((r) => (
                  <tr key={r.id}>
                    <Td>{r.ref}</Td>
                    <Td>{r.kind}</Td>
                    <Td>{r.subjectPseudonym}</Td>
                    <Td><StatusChip tone={welfareRequestTone(r.status)}>{r.status}</StatusChip></Td>
                    <Td>{r.dueAt ? when(r.dueAt) : '—'}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      ) : null}

      {/* Exposure monitor (aggregated; small projects suppressed). */}
      <Card title={t('A-23.exposure.title')} headingLevel={2}>
        {!data || data.exposureByProject.length === 0 ? (
          <EmptyState title={t('A-23.exposure.empty')} />
        ) : (
          <Table caption={t('A-23.exposure.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-23.exposure.project')}</Th>
                <Th>{t('A-23.exposure.practitioners')}</Th>
                <Th>{t('A-23.exposure.hours')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.exposureByProject.map((e) => (
                <tr key={e.engagementId}>
                  <Td>{e.engagementId}</Td>
                  <Td>{e.practitionerCount}</Td>
                  <Td>{hours(e.exposureSeconds)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        {data ? <p>{t('A-23.exposure.suppressed', { n: data.smallN })}</p> : null}
      </Card>

      {/* Engagement cap overrides (only-lower). */}
      <Card title={t('A-23.overrides.title')} headingLevel={2}>
        {!data || data.overrides.length === 0 ? (
          <EmptyState title={t('A-23.overrides.empty')} />
        ) : (
          <Table caption={t('A-23.overrides.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-23.overrides.engagement')}</Th>
                <Th>{t('A-23.overrides.caps')}</Th>
                <Th>{t('A-23.overrides.status')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.overrides.map((o) => (
                <tr key={o.id}>
                  <Td>{o.engagementId}</Td>
                  <Td>{capLabel(o.dailyCapSeconds, o.weeklyCapSeconds)}</Td>
                  <Td>{o.status}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* No-penalty audit. */}
      <Card title={t('A-23.audit.title')} headingLevel={2}>
        {!data || data.audits.length === 0 ? (
          <EmptyState title={t('A-23.audit.empty')} />
        ) : (
          <Table caption={t('A-23.audit.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-23.audit.period')}</Th>
                <Th>{t('A-23.audit.result')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.audits.map((a, i) => (
                <tr key={i}>
                  <Td>
                    {a.periodStartOn} – {a.periodEndOn}
                  </Td>
                  <Td>{a.result}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </OpsSurfaceShell>
  );
}
