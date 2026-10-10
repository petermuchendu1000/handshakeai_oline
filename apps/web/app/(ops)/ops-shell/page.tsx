import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { GetOpsHome } from '@pantheons/contracts/ops';
import { Button, Card, EmptyState, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t } from '../_lib/messages';

/**
 * A-01 Ops home (queues overview), `/` on the ops host (25 §5.3). The console's landing page: one "open next" action,
 * a commitment-health strip (figures are hidden, never estimated, when upstream is down — AP11), the viewer's SLA
 * queues, a rail of breaches needing an explanation, incoming load and upcoming irreversible events, and the recent
 * decisions in scope. Nothing restricted is invisible: a rule never restricts, locks or dismisses (AP4).
 */
export const pageId = 'A-01';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-01.header.title') };

export default async function Page() {
  const { actor, view } = await requireActor('/');
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent('/')}`);

  const result = await runQuery(GetOpsHome, actor, {});
  const home = result.ok ? result.value : null;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const title = t('A-01.header.title');

  const openNext = home?.next ?? null;

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/">
      <PageHeader
        title={title}
        action={
          openNext && openNext.route ? (
            <Button href={openNext.route}>{t('A-01.header.openNext')}</Button>
          ) : null
        }
      />
      {openNext ? (
        <p>{t('A-01.header.openNextSub', { queue: openNext.queueKey, state: openNext.state })}</p>
      ) : (
        <p>{t('A-01.header.noNext')}</p>
      )}

      {/* Commitment health strip: hidden, not estimated, when the metrics store is unavailable (AP11). */}
      <Card title={t('A-01.tiles.title')} headingLevel={2}>
        {!home || !home.tiles.available ? (
          <EmptyState title={t('A-01.tiles.unavailable', { time: home && !home.tiles.available ? when(home.tiles.since) : '—' })} />
        ) : home.tiles.value.length === 0 ? (
          <EmptyState title={t('A-01.tiles.none')} />
        ) : (
          <ul className="pa-ops-tiles">
            {home.tiles.value.map((tile) => (
              <li key={tile.metricKey}>
                <p>{tile.name}</p>
                <p>{tile.value ?? '—'}</p>
                {tile.target !== null ? <p>{t('A-01.tiles.target', { target: tile.target })}</p> : null}
                {tile.n !== null ? <p>{t('A-01.tiles.n', { n: tile.n })}</p> : null}
                {tile.asOf !== null ? <p>{t('A-01.tiles.asOf', { time: when(tile.asOf) })}</p> : null}
                {tile.meetsTarget !== null ? (
                  <StatusChip tone={tile.meetsTarget ? 'standing' : 'notice'}>
                    {tile.meetsTarget ? t('A-01.tiles.onTrack') : t('A-01.tiles.belowTarget')}
                  </StatusChip>
                ) : null}
                <span>{tile.commitmentIds.join(' · ')}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* The viewer's SLA queues. */}
      <Card title={t('A-01.queues.title')} headingLevel={2}>
        {!home || home.queues.length === 0 ? (
          <EmptyState title={t('A-01.queues.empty')} />
        ) : (
          <Table caption={t('A-01.queues.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-01.queues.queue')}</Th>
                <Th>{t('A-01.queues.open')}</Th>
                <Th>{t('A-01.queues.mine')}</Th>
                <Th>{t('A-01.queues.unassigned')}</Th>
                <Th>{t('A-01.queues.dueToday')}</Th>
                <Th>{t('A-01.queues.breached')}</Th>
                <Th>{t('A-01.queues.oldest')}</Th>
                <Th>{t('A-01.queues.median')}</Th>
              </tr>
            </thead>
            <tbody>
              {home.queues.map((q) => (
                <tr key={q.queueKey}>
                  <Td>{q.route ? <Link href={q.route}>{q.queueKey}</Link> : q.queueKey}</Td>
                  <Td>{q.open}</Td>
                  <Td>{q.mine}</Td>
                  <Td>{q.unassigned}</Td>
                  <Td>{q.dueToday}</Td>
                  <Td>{q.breached > 0 ? <StatusChip tone="restricted">{q.breached}</StatusChip> : q.breached}</Td>
                  <Td>{q.oldestOpenedAt ? when(q.oldestOpenedAt) : '—'}</Td>
                  <Td>{q.medianDecisionSeconds7d !== null ? Math.round(q.medianDecisionSeconds7d / 60) : '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Breaches needing an explanation (a breach is never hidden; it waits for a human note). */}
      <Card title={t('A-01.rail.breaches')} headingLevel={2}>
        {!home || home.breachesNeedingExplanation.length === 0 ? (
          <EmptyState title={t('A-01.rail.breachesEmpty')} />
        ) : (
          <ul>
            {home.breachesNeedingExplanation.map((b) => (
              <li key={b.id}>
                {b.route ? <Link href={b.route}>{b.subjectRef ?? b.subjectPseudonym ?? b.id}</Link> : b.subjectRef ?? b.subjectPseudonym ?? b.id}
                {b.breachedAt ? ` · ${when(b.breachedAt)}` : ''}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Incoming load and upcoming irreversible events. */}
      <Card title={t('A-01.rail.incoming')} headingLevel={2}>
        {!home || !home.incomingLoad.available ? (
          <EmptyState title={t('A-01.tiles.unavailable', { time: home && !home.incomingLoad.available ? when(home.incomingLoad.since) : '—' })} />
        ) : home.incomingLoad.value.length === 0 ? (
          <EmptyState title={t('A-01.rail.upcomingEmpty')} />
        ) : (
          <ul>
            {home.incomingLoad.value.map((l) => (
              <li key={l.queue}>
                {l.queue} · {l.count}
                {l.breached > 0 ? ` · ${t('A-01.queues.breached')} ${l.breached}` : ''}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={t('A-01.rail.upcoming')} headingLevel={2}>
        {!home || !home.upcoming.available ? (
          <EmptyState title={t('A-01.tiles.unavailable', { time: home && !home.upcoming.available ? when(home.upcoming.since) : '—' })} />
        ) : home.upcoming.value.length === 0 ? (
          <EmptyState title={t('A-01.rail.upcomingEmpty')} />
        ) : (
          <ul>
            {home.upcoming.value.map((u, i) => (
              <li key={`${u.kind}-${i}`}>
                {u.kind} · {when(u.at)}
                {u.ref ? ` · ${u.ref}` : ''}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Welfare (count and oldest only in the strip; the individual data stays with the Welfare lead, C15). */}
      {home?.welfareOpen ? (
        <Card title={t('A-01.rail.welfare')} headingLevel={2}>
          <p>
            <Link href="/welfare">
              {t('A-01.rail.welfareOpen', {
                count: home.welfareOpen.open,
                time: home.welfareOpen.oldestOpenedAt ? when(home.welfareOpen.oldestOpenedAt) : '—',
              })}
            </Link>
          </p>
        </Card>
      ) : null}

      {/* Recent decisions in scope. */}
      <Card title={t('A-01.recent.title')} headingLevel={2}>
        {!home || !home.recentDecisions.available ? (
          <EmptyState title={t('A-01.recent.unavailable')} />
        ) : home.recentDecisions.value.recent.length === 0 ? (
          <EmptyState title={t('A-01.recent.empty')} />
        ) : (
          <ul>
            {home.recentDecisions.value.recent.map((d, i) => (
              <li key={`${d.ref}-${i}`}>
                {d.ref} · {d.action} · {d.producerModule}
                {d.commitments.length > 0 ? ` · ${d.commitments.join(', ')}` : ''} · {when(d.recordedAt)}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <p>
        <Link href="/commitments">{t('A-01.register.link')}</Link>
      </p>
    </OpsSurfaceShell>
  );
}
