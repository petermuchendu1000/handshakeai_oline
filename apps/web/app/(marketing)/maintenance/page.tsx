import type { Metadata } from 'next';
import { Card, EmptyState, PageHeader, StatusChip, formatDate } from '@pantheons/ui';
import { GetServiceStatus } from '@pantheons/contracts/platform';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';
import { MarketingSite } from '../_components/site';
import { previewServiceStatus } from '../_lib/status-preview';
import { t, tDynamic } from '../../_platform/messages';

/**
 * S-08 Maintenance, `/maintenance` (26 §4.12 item 5, §5.2 `GetServiceStatus`).
 *
 * In a window the edge serves this page for the affected hosts; outside one it is the advance notice, readable
 * from `announce_from` (72 h by `platform.maintenance_notice_hours`). It states facts and only facts: the window,
 * the hosts affected, and whether brief deadlines inside it have moved, because `deadline_shift_seconds` is a
 * number on the window, not a promise in copy. Marketing, help and legal pages are never in a window (S-08), and
 * `ScheduleMaintenanceWindow` refuses a window that overlaps a pay run, so this page never has to explain one.
 */
export const pageId = 'S-08';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('S-08.header.title'), description: t('S-08.header.lede') };

/**
 * The tone of a maintenance window. The previous nested ternary fell through to `standing` for everything that was
 * neither overrunning nor in progress, which put the success tick on a window labelled "Upcoming": a planned outage
 * that has not happened yet was being coloured as though it had gone well. Each status now names its own tone, and
 * an unknown one is neutral rather than a success.
 *
 * `scheduled` is pending, so it reads as a clock. `overrunning` is the plan having failed, so it reads as an alert.
 * Only `completed` has actually gone well. This list renders active and upcoming windows, so `completed` and
 * `cancelled` are here for completeness rather than because they appear.
 */
const WINDOW_TONE: Readonly<Record<string, 'standing' | 'notice' | 'review' | 'restricted' | 'neutral'>> = {
  scheduled: 'notice',
  in_progress: 'review',
  overrunning: 'restricted',
  completed: 'standing',
  cancelled: 'neutral',
};

const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

/**
 * Run a query, or answer null when it cannot run at all. `runQuery` throws while it is being called, inside
 * `getDb()`, rather than from the promise it returns, so this page 500ed instead of reaching the "no window is
 * scheduled" state below. The call has to sit inside a `try`.
 */
async function attempt<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch {
    return null;
  }
}

export default async function Page() {
  const answer = await attempt(() => runQuery(GetServiceStatus, anon(), {}));
  // With no database there is no window to report, so a preview build answers from the seeded quarter.
  const preview = previewServiceStatus();
  const result = answer?.ok === true ? { ok: true as const, value: answer.value } : preview === null ? { ok: false as const } : { ok: true as const, value: preview };
  const when = (iso: string) => formatDate(iso, { timeZone: 'UTC' });

  if (!result.ok) {
    return (
      <MarketingSite audience="practitioners">
        <div className="mk-page" data-page-id={pageId}>
          <PageHeader title={t('S-08.header.title')} />
          <EmptyState title={t('S-08.unavailable')} icon="info" headingLevel={2} />
        </div>
      </MarketingSite>
    );
  }

  const windows = [...result.value.activeMaintenance, ...result.value.upcomingMaintenance];

  return (
    <MarketingSite audience="practitioners">
      <div className="mk-page" data-page-id={pageId}>
        <PageHeader title={t('S-08.header.title')} lede={t('S-08.header.lede')} />

        {windows.length === 0 ? (
          <Card title={t('S-08.upcoming.title')} headingLevel={2}>
            <EmptyState title={t('S-08.upcoming.none')} icon="info" headingLevel={3} />
          </Card>
        ) : (
          windows.map((w) => (
            <Card key={w.windowId} title={w.title} headingLevel={2}>
              <StatusChip tone={WINDOW_TONE[w.status] ?? 'neutral'}>
                {tDynamic(`S-08.status.${w.status}`, 'S-08.status.scheduled')}
              </StatusChip>
              <dl className="pa-facts">
                {/* A window that has not begun has not started: "Started 25 Oct" above an "Upcoming" chip
                    read as though the outage were already running. */}
                <dt>{t(w.status === 'scheduled' ? 'S-08.facts.starts' : 'S-08.facts.started')}</dt>
                <dd>
                  <time dateTime={w.startsAt}>{when(w.startsAt)}</time>
                </dd>
                <dt>{t('S-08.facts.expectedBack')}</dt>
                <dd>
                  <time dateTime={w.expectedEndAt}>{when(w.expectedEndAt)}</time>
                </dd>
                <dt>{t('S-08.facts.announced')}</dt>
                <dd>
                  <time dateTime={w.announceFrom}>{when(w.announceFrom)}</time>
                </dd>
                <dt>{t('S-08.facts.affected')}</dt>
                <dd>{w.affectedHosts.map((h) => tDynamic(`S-08.hosts.${h}`, 'S-08.facts.affected')).join(', ')}</dd>
              </dl>
              {w.status === 'overrunning' ? <p>{t('S-08.overrunning.estimate', { time: when(w.expectedEndAt) })}</p> : null}
              {/* The deadline shift is read from the window, so the sentence can never disagree with what 15 did. */}
              <p>{w.deadlineShiftSeconds > 0 ? t('S-08.safety.deadlines', { minutes: Math.round(w.deadlineShiftSeconds / 60) }) : t('S-08.safety.noDeadlineShift')}</p>
              <p className="mk-meta">{t('S-08.safety.publicPages')}</p>
            </Card>
          ))
        )}

        <p>
          <a href="/status" className="pa-link pa-link--arrow">
            {t('S-08.statusPage')}
          </a>
        </p>
      </div>
    </MarketingSite>
  );
}
