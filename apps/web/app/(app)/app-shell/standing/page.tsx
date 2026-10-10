import type { Metadata } from 'next';
import { GetStandingCentre } from '@pantheons/contracts/standing';
import { Banner, Button, Card, EmptyState, Gate, PageHeader, StandingBadge, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { StandingTimeline } from './_lib/components';
import { t, tDynamic } from './_lib/messages';

/**
 * E-39 Standing centre (`/standing`): the status hero, open items (account reviews first) with a mini timeline, the
 * rights and contact rail, and the practitioner's own history. Server-rendered; the hero always arrives (18 §5.2).
 */
export const pageId = 'E-39';

export const metadata: Metadata = { title: t('E-39.header.title') };

type Params = Promise<Record<string, string | string[] | undefined>>;
const NEXT_DATE_KEY = { respond_by: 'E-39.open.respond_by', decision_due: 'E-39.open.decision_due', end_on: 'E-39.open.end_on' } as const;

export default async function Page({ searchParams }: { searchParams: Params }) {
  const { actor } = await requireActor('/standing');
  const params = await searchParams;
  const result = await runQuery(GetStandingCentre, actor, { historyLimit: 50 });
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const title = t('E-39.header.title');

  if (!result.ok) {
    return (
      <AppSurfaceShell title={title} currentHref="/standing">
        <PageHeader title={title} lede={t('E-39.header.lede')} />
        <Banner tone="notice">{t('component.standing.unavailable')}</Banner>
      </AppSurfaceShell>
    );
  }

  const { status, openItems, history, unavailable } = result.value;
  const state = status.status;
  const mostUrgent = openItems[0];

  return (
    <AppSurfaceShell title={title} currentHref="/standing">
      <PageHeader
        title={title}
        lede={t('E-39.header.lede')}
        action={mostUrgent ? <Button href={mostUrgent.link} variant="primary">{t('E-39.open.action')}</Button> : <Button href="/good-standing" variant="secondary">{t('E-39.empty.action')}</Button>}
      />

      {status.accessMode === 'limited_shell' && mostUrgent ? (
        <Banner tone="restricted">
          {t('component.standing.restrictedBanner', { ref: mostUrgent.ref ?? '' })} <a href={mostUrgent.link}>{t('component.standing.restrictedBanner.link')}</a>
        </Banner>
      ) : null}

      <Card>
        <div className="pa-standing-hero">
          <StandingBadge status={state} variant="hero" />
          <div>
            <h2 className="pa-h2">{t(`component.standing.state.${state}` as 'component.standing.state.good_standing')}</h2>
            <p>{t(`E-39.hero.subline.${state}` as 'E-39.hero.subline.good_standing')}</p>
          </div>
        </div>
      </Card>

      <div className="pa-two-col">
        <section className="pa-two-col__main">
          <h2 className="pa-h2">{t('E-39.open.title')}</h2>
          {openItems.length === 0 ? (
            <EmptyState title={t('E-39.empty.title')} action={<Button href="/good-standing" variant="secondary">{t('E-39.empty.action')}</Button>}>{t('E-39.empty.body')}</EmptyState>
          ) : (
            openItems.map((item) => (
              <Card key={item.id} title={t(`E-39.open.type.${item.type}`)}>
                <p className="pa-muted">
                  {item.ref ? <strong>{item.ref}</strong> : null} {item.category ? `· ${item.category}` : null} · {t('E-39.open.openedOn', { date: when(item.openedAt) })}
                </p>
                {item.nextDate && item.nextDateKind ? <p><StatusChip tone="review">{t(NEXT_DATE_KEY[item.nextDateKind], { date: item.nextDate })}</StatusChip></p> : null}
                <StandingTimeline nodes={item.timeline} timeZone={actor.timeZone} />
                <Button href={item.link} variant="primary">{t('E-39.open.action')}</Button>
              </Card>
            ))
          )}
        </section>

        <aside className="pa-two-col__rail">
          <Card title={t('component.standing.rights.title')}>
            <ul className="pa-rights">
              <li><Gate commitment="C2" live={t('component.standing.rights.notice')} prelive={t('component.standing.rights.noticePrelive')} /></li>
              <li><Gate commitment="C4" live={t('component.standing.rights.reasons')} prelive={t('component.standing.rights.reasonsPrelive')} /></li>
              <li><Gate commitment="C4" live={t('component.standing.rights.review')} prelive={t('component.standing.rights.reviewPrelive')} /></li>
              <li><Gate commitment="C5" live={t('component.standing.rights.paid')} prelive={t('component.standing.rights.paidPrelive')} /></li>
            </ul>
          </Card>
          <Card title={t('component.standing.contact.title')}>
            <p>{t('component.standing.contact.body')}</p>
            <Button href="/help" variant="secondary">{t('component.standing.contact.action')}</Button>
          </Card>
          {unavailable.includes('pay') ? <Banner tone="notice">{t('component.standing.pay.unavailable')}</Banner> : null}
        </aside>
      </div>

      <h2 className="pa-h2">{t('E-39.history.title')}</h2>
      {history.length === 0 ? (
        <p className="pa-muted">{t('E-39.history.empty')}</p>
      ) : (
        <Table caption={t('E-39.history.title')} captionHidden>
          <thead>
            <tr>
              <Th>{t('E-39.history.date')}</Th>
              <Th>{t('E-39.history.event')}</Th>
              <Th>{t('E-39.history.outcome')}</Th>
              <Th>{t('E-39.history.ref')}</Th>
              <Th><span className="pa-visually-hidden">{t('E-39.history.link')}</span></Th>
            </tr>
          </thead>
          <tbody>
            {history.map((h, i) => (
              <tr key={`${h.occurredAt}-${i}`}>
                <Td>{when(h.occurredAt)}</Td>
                <Td>{tDynamic(`E-39.history.event.${h.eventType}`, 'E-39.history.event')}</Td>
                <Td>{h.outcomeCode ?? '—'}</Td>
                <Td>{h.drRef ?? '—'}</Td>
                <Td>{h.link ? <a href={h.link}>{t('E-39.history.link')}</a> : null}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {params['notice'] ? null : null}
    </AppSurfaceShell>
  );
}
