import type { Metadata } from 'next';
import { Card, EmptyState, PageHeader, StatusChip, formatDate } from '@pantheons/ui';
import { GetServiceStatus, ListIncidents, SERVICE_COMPONENTS } from '@pantheons/contracts/platform';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';
import { MarketingSite } from '../_components/site';
import { t, tDynamic } from '../../_platform/messages';

/**
 * S-12 Service status, `/status` (26 §4.12, §5.2 `GetServiceStatus`).
 *
 * The hosted Better Stack page at `status.pantheonsai.com` stays the canonical status page, because it is off
 * our own stack and so survives us being down. This page is the same facts from our own data, for the component
 * list and the incident history the hosted page cannot render with our wording.
 *
 * The pay-runs panel of §4.12 item 3 is NOT rendered here: it needs 17's `pay.ListPayRuns` and 20's
 * `GetLedgerFigure`, and 25 has not marked C5 live, so stating a share paid on time would be a commitment claim
 * we are not entitled to make. The panel says so rather than showing a figure.
 */
export const pageId = 'S-12';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('S-12.header.title'), description: t('S-12.header.lede') };

const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

export default async function Page() {
  const actor = anon();
  const [status, history] = await Promise.all([
    runQuery(GetServiceStatus, actor, {}),
    runQuery(ListIncidents, actor, { limit: 10, includeResolved: true }),
  ]);
  const when = (iso: string) => formatDate(iso, { timeZone: 'UTC' });

  if (!status.ok) {
    return (
      <MarketingSite audience="practitioners">
        <div className="mk-page" data-page-id={pageId}>
          <PageHeader title={t('S-12.header.title')} />
          <EmptyState title={t('S-12.unavailable')} icon="info" headingLevel={2} />
        </div>
      </MarketingSite>
    );
  }

  const v = status.value;
  const affected = new Set(v.openIncidents.flatMap((i) => i.affectedComponents));

  return (
    <MarketingSite audience="practitioners">
      <div className="mk-page" data-page-id={pageId}>
        <PageHeader title={t('S-12.header.title')} lede={t('S-12.header.lede')} />

        <Card title={t('S-12.components.title')} headingLevel={2}>
          {/*
            * A component is shown as unaffected because no incident is open against it, not because anything has
            * just checked it. `tone="standing"` on that absence of evidence put a green tick beside every part of
            * the service on the strength of nobody having reported a problem — a reassurance we had not measured.
            * The neutral chip and "No incident open" say exactly what the data supports; `restricted` still marks
            * a component an open incident names, because that one IS measured.
            */}
          <ul className="mk-list">
            {SERVICE_COMPONENTS.map((component) => (
              <li key={component}>
                <span>{tDynamic(`S-12.component.${component}`, 'S-12.components.title')}</span>{' '}
                <StatusChip tone={affected.has(component) ? 'restricted' : 'neutral'}>
                  {t(affected.has(component) ? 'S-12.components.affected' : 'S-12.components.noIncident')}
                </StatusChip>
              </li>
            ))}
          </ul>
          <p className="mk-form__note">{t('S-12.components.basis')}</p>
        </Card>

        <Card title={t('S-12.incidents.title')} headingLevel={2}>
          {v.openIncidents.length === 0 ? (
            <EmptyState title={t('S-12.incidents.none')} icon="check" headingLevel={3} />
          ) : (
            <ul className="mk-list">
              {v.openIncidents.map((i) => (
                <li key={i.incidentId}>
                  <h3 className="mk-card__title">{i.title}</h3>
                  <p className="mk-meta">
                    <code className="pa-mono">{i.ref}</code> · {tDynamic(`S-12.incident.status.${i.status}`, 'S-12.incidents.title')} ·{' '}
                    {tDynamic(`S-12.incident.impact.${i.impact}`, 'S-12.incidents.title')} ·{' '}
                    {t('S-12.incident.started', { time: when(i.startedAt) })}
                  </p>
                  <p>
                    <strong>{t('S-12.incident.whatItMeans')}:</strong> {i.whatItMeans}
                  </p>
                  {i.workLogCredit ? <p className="mk-meta">{t('S-12.incident.workLogCredit')}</p> : null}
                  {i.updates.length > 0 ? (
                    <ul className="mk-list">
                      {i.updates.map((u) => (
                        <li key={u.recordedAt}>
                          <time dateTime={u.recordedAt}>{when(u.recordedAt)}</time> — {u.body}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t('S-12.maintenance.title')} headingLevel={2}>
          {v.activeMaintenance.length === 0 && v.upcomingMaintenance.length === 0 ? (
            <EmptyState title={t('S-12.maintenance.none')} icon="info" headingLevel={3} />
          ) : (
            <ul className="mk-list">
              {[...v.activeMaintenance, ...v.upcomingMaintenance].map((w) => (
                <li key={w.windowId}>
                  <strong>{w.title}</strong> · {tDynamic(`S-08.status.${w.status}`, 'S-12.maintenance.title')} ·{' '}
                  <time dateTime={w.startsAt}>{when(w.startsAt)}</time> → <time dateTime={w.expectedEndAt}>{when(w.expectedEndAt)}</time>
                  <br />
                  <a href="/maintenance" className="pa-link pa-link--arrow">
                    {t('S-08.header.title')}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t('S-12.payRuns.title')} headingLevel={2}>
          {/* C5 is not claimable yet (25's register), so no on-time share is shown here. Saying the panel is not
              available is honest; showing a figure would be a commitment claim we have not earned. */}
          <p>{t('S-12.payRuns.unavailable')}</p>
        </Card>

        <Card title={t('S-12.incidents.recent')} headingLevel={2}>
          {!history.ok || history.value.length === 0 ? (
            <EmptyState title={t('S-12.incidents.noneRecent')} icon="info" headingLevel={3} />
          ) : (
            <ul className="mk-list">
              {history.value.map((i) => (
                <li key={i.incidentId}>
                  <code className="pa-mono">{i.ref}</code> {i.title} ·{' '}
                  {tDynamic(`S-12.incident.status.${i.status}`, 'S-12.incidents.recent')}
                  {i.resolvedAt === null ? null : <> · {t('S-12.incident.resolved', { time: when(i.resolvedAt) })}</>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <p className="mk-meta">{t('S-12.asOf', { time: when(v.asOf) })}</p>
      </div>
    </MarketingSite>
  );
}
