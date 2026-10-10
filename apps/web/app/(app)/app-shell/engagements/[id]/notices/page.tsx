import type { Metadata } from 'next';
import Link from 'next/link';
import { Banner, Button, Card, EmptyState, Gate, Heading, PageHeader, StatusChip, TabNav, formatDate } from '@pantheons/ui';
import { GetEngagementTerms, ListEngagementNotices } from '@pantheons/contracts/labs';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { acknowledgeNoticeAction } from '../../../../../(labs)/labs-shell/_labs/actions';
import { t, tDynamic } from '../../../../../(labs)/labs-shell/_labs/messages';
import { Money, Outcome, Unavailable, type Search } from '../../../../../(labs)/labs-shell/_labs/parts';

/**
 * E-25 Engagement changelog and notices, `/engagements/:id/notices` (13 §4.10). One permanent, dated record of
 * every change to the engagement's rules, rates, hours, timeline and contacts, each with what changes, why, when
 * it takes effect, the notice given and what the practitioner can do. Nothing here is ever edited or removed: a
 * withdrawn notice stays, marked with its reason.
 */
export const pageId = 'E-25';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-25.header.title') };

const FILTERS = ['all', 'standards', 'rate', 'hours_timeline', 'staffing', 'pauses', 'unacknowledged'] as const;
type Filter = (typeof FILTERS)[number];

const GROUP_OF: Record<string, Filter> = {
  standard_release: 'standards',
  rate_increase: 'rate',
  hours_change: 'hours_timeline',
  timeline_change: 'hours_timeline',
  pause: 'pauses',
  resume: 'pauses',
  review_process: 'standards',
  staffing_contact: 'staffing',
  general: 'staffing',
};

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const sp = await searchParams;
  const path = `/engagements/${id}/notices`;
  const { actor } = await requireActor(path);
  const [result, termsResult] = await Promise.all([
    runQuery(ListEngagementNotices, actor, { engagementId: id }),
    runQuery(GetEngagementTerms, actor, { engagementId: id }),
  ]);
  const currency = termsResult.ok ? termsResult.value.currency : null;
  const title = t('E-25.header.title');

  if (!result.ok) {
    return (
      <AppSurfaceShell title={title} currentHref="/home">
        <PageHeader title={title} />
        <Unavailable
          title={t('E-25.unavailable.title')}
          primary={<Button href={`/engagements/${id}`}>{t('E-25.header.backEngagement')}</Button>}
          secondary={<Link href="/home">{t('E-25.header.backHome')}</Link>}
        />
      </AppSurfaceShell>
    );
  }

  const requested = typeof sp['filter'] === 'string' ? sp['filter'] : 'all';
  const filter: Filter = (FILTERS as readonly string[]).includes(requested) ? (requested as Filter) : 'all';
  const all = result.value.notices;
  const notices = all.filter((n) =>
    filter === 'all' ? true : filter === 'unacknowledged' ? n.requiresAcknowledgement && n.acknowledgedAt === null : GROUP_OF[n.noticeType] === filter,
  );
  const needingAck = all.filter((n) => n.requiresAcknowledgement && n.acknowledgedAt === null && n.status === 'issued');

  return (
    <AppSurfaceShell title={title} currentHref="/home">
      <PageHeader title={title} lede={t('E-25.header.deck')} />
      <Outcome sp={sp} />

      {needingAck.length > 0 ? (
        <Banner tone="notice" title={t('E-25.ack.bannerTitle')}>
          {t('E-25.ack.bannerBody', { count: needingAck.length })}
        </Banner>
      ) : null}

      <TabNav
        label={title}
        items={FILTERS.map((f) => ({ href: `${path}?filter=${f}`, label: tDynamic(`E-25.filter.${f}`, 'E-25.filter.all'), current: f === filter }))}
      />

      {notices.length === 0 ? (
        <EmptyState
          title={t('E-25.empty.title')}
          next={t('E-25.empty.next')}
          action={<Button href={`/engagements/${id}`} variant="tertiary">{t('E-25.header.backEngagement')}</Button>}
          icon="clock"
        />
      ) : (
        notices.map((n) => (
          <Card as="article" key={n.noticeId} title={n.title} headingLevel={2}>
            <p className="pa-labs-meta">
              <time dateTime={n.issuedAt}>{formatDate(n.issuedAt)}</time> ·{' '}
              <StatusChip tone={n.status === 'withdrawn' ? 'review' : 'notice'}>
                {tDynamic(`component.noticeType.${n.noticeType}`, 'component.noticeType.general')}
              </StatusChip>{' '}
              · {n.authorRoleLabel}
            </p>

            {n.status === 'withdrawn' ? (
              <Banner tone="review" title={t('E-25.withdrawn.title')}>
                {n.withdrawalReason ?? t('E-25.withdrawn.noReason')}
              </Banner>
            ) : null}

            <Heading level={3}>{t('E-25.entry.whatChanges')}</Heading>
            <p>{n.whatChanges}</p>

            <Heading level={3}>{t('E-25.entry.why')}</Heading>
            <p>{n.why}</p>

            <Heading level={3}>{t('E-25.entry.when')}</Heading>
            <p>{t('E-25.entry.whenBody', { date: formatDate(n.effectiveAt), days: n.noticeGivenDays })}</p>

            {n.previousRateMinor !== null && n.newRateMinor !== null && currency !== null ? (
              <>
                <Heading level={3}>{t('E-25.entry.rate')}</Heading>
                <p>
                  {t('E-25.entry.rateFrom')} <Money minor={n.previousRateMinor} currency={currency} /> {t('E-25.entry.rateTo')}{' '}
                  <Money minor={n.newRateMinor} currency={currency} />
                </p>
                <Gate
                  commitment="C3"
                  gateKey="c3.rate_lock"
                  live={t('E-25.entry.rateLockLive')}
                  prelive={t('E-25.entry.rateLockPrelive')}
                />
              </>
            ) : null}

            {n.previousEndOn !== null && n.newEndOn !== null ? (
              <>
                <Heading level={3}>{t('E-25.entry.endDate')}</Heading>
                <p>{t('E-25.entry.endDateBody', { from: formatDate(n.previousEndOn), to: formatDate(n.newEndOn) })}</p>
              </>
            ) : null}

            <Heading level={3}>{t('E-25.entry.options')}</Heading>
            <ul>
              <li>{t('E-25.entry.optionAsk')}</li>
              {n.standardReleaseId !== null ? (
                <li>
                  <Link href={`/engagements/${id}/standards`}>{t('E-25.entry.optionDiff')}</Link>
                </li>
              ) : null}
              <li>
                <Link href="/standing">{t('E-25.entry.optionStanding')}</Link>
              </li>
            </ul>

            {n.requiresAcknowledgement ? (
              n.acknowledgedAt !== null ? (
                <p className="pa-labs-meta">{t('E-25.ack.done', { date: formatDate(n.acknowledgedAt) })}</p>
              ) : n.status === 'issued' ? (
                <form action={acknowledgeNoticeAction}>
                  <input type="hidden" name="engagementId" value={id} />
                  <input type="hidden" name="engagementNoticeId" value={n.noticeId} />
                  <Button type="submit" variant="primary">
                    {t('E-25.ack.submit')}
                  </Button>
                  <p className="pa-labs-meta">{t('E-25.ack.note')}</p>
                </form>
              ) : null
            ) : (
              <p className="pa-labs-meta">{t('E-25.ack.notRequired')}</p>
            )}
          </Card>
        ))
      )}

      <Card title={t('E-25.endings.title')} headingLevel={2}>
        <p>{t('E-25.endings.body')}</p>
        <Button href="/standing" variant="tertiary">
          {t('E-25.endings.link')}
        </Button>
      </Card>
    </AppSurfaceShell>
  );
}
