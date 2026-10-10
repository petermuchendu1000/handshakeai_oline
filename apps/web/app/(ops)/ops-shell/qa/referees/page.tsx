import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GetRefereeRoster } from '@pantheons/contracts/quality';
import { Card, EmptyState, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { Unavailable, one, type Search } from '../../../../_quality/parts';
import { qualificationTone } from '../../../../_quality/tones';
import { t } from '../../../../_quality/messages';

/**
 * A-12 Referee roster, `/qa/referees` (16 §5.2 `quality.GetRefereeRoster`). Qualifications, calibration
 * history, load and challenge outcomes by field, so a pattern in one Referee's work is visible to QA.
 *
 * A calibration flag is a signal for recalibration, never a sanction, and the page says so. Referees appear
 * under their Referee label; the practitioner id the query returns is used only as a row key, never shown.
 */
export const pageId = 'A-12';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-12.header.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const path = '/qa/referees';
  const { actor, view } = await requireActor(path);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(path)}`);

  const fieldId = one(sp, 'field');
  const result = await runQuery(GetRefereeRoster, actor, { ...(fieldId !== null ? { fieldId } : {}) });
  const title = t('A-12.header.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok) {
    return (
      <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/qa">
        <PageHeader title={title} />
        <Unavailable title={t('A-12.unavailable')} retryHref={path} supportHref="/qa" />
      </OpsSurfaceShell>
    );
  }

  const roster = result.value;
  const flagged = roster.filter((r) => r.flags.length > 0);

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/qa">
      <PageHeader title={title} lede={t('A-12.header.lede')} />

      <div className="pa-q-stack">
        <Card title={title} headingLevel={2}>
          {roster.length === 0 ? (
            <EmptyState title={t('A-12.empty')} headingLevel={3} />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={title} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('A-12.col.referee')}</Th>
                    <Th>{t('A-12.col.field')}</Th>
                    <Th>{t('A-12.col.status')}</Th>
                    <Th>{t('A-12.col.calibrated')}</Th>
                    <Th>{t('A-12.col.load')}</Th>
                    <Th>{t('A-12.col.reversed')}</Th>
                    <Th>{t('A-12.col.assignments')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {roster.map((r) => (
                    <tr key={r.qualificationId}>
                      <Td>{r.refereeLabel}</Td>
                      <Td>
                        <code className="pa-mono">{r.fieldId.slice(0, 8)}</code>
                      </Td>
                      <Td>
                        <StatusChip tone={qualificationTone(r.status)}>
                          {r.status.replace(/_/g, ' ')}
                        </StatusChip>
                      </Td>
                      <Td>{r.lastCalibratedAt === null ? '—' : <time dateTime={r.lastCalibratedAt}>{when(r.lastCalibratedAt)}</time>}</Td>
                      <Td>
                        {r.reviewsLast24h}
                        {r.loadCapPerDay === null ? '' : ` / ${r.loadCapPerDay}`}
                      </Td>
                      <Td>
                        {r.reversed90d} / {r.decidedChallenges90d}
                      </Td>
                      <Td>{r.assignments.length}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('A-12.flags.title')} headingLevel={2}>
          <p>{t('A-12.flags.note')}</p>
          {flagged.length === 0 ? (
            <EmptyState title={t('A-12.flags.empty')} headingLevel={3} icon="check" />
          ) : (
            <ul className="pa-q-list">
              {flagged.map((r) => (
                <li key={r.qualificationId}>
                  <p>{r.refereeLabel}</p>
                  <ul className="pa-q-list">
                    {r.flags.map((f) => (
                      <li key={f.flagId}>
                        <p className="pa-q-meta">
                          {f.kind.replace(/_/g, ' ')}
                          {f.n === null ? '' : ` · ${t('L-11.figure.n', { n: f.n })}`} ·{' '}
                          <time dateTime={f.recordedAt}>{when(f.recordedAt)}</time>
                        </p>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </OpsSurfaceShell>
  );
}
