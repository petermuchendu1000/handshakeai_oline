import type { Metadata } from 'next';
import Link from 'next/link';
import { ListNotifications } from '@pantheons/contracts/comms';
import { Banner, Button, Card, EmptyState, PageHeader, StatusChip, TabNav } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference, runQuery } from '@/server/composition';
import { hostOfSurface } from '@/server/request';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { headers } from 'next/headers';
import '../_comms/comms.css';
import { dateTime } from '../_comms/format';
import { errorText, t, tDynamic } from '../_comms/messages';
import { markAllNotificationsReadAction, markNotificationReadAction } from './_actions';

/**
 * E-55 Notifications centre, `/notifications` (22 §2.2 `in_app_notifications`, §3.3). One list of what has
 * happened, grouped as the blueprint specifies: Needs your action · Pay · Standing · Engagements · Other.
 *
 * Action-needed items stay pinned until the resolving event arrives, so "Mark all as read" never covers them and
 * the page offers no way to dismiss one (22 §3.3). A withdrawn item says it is no longer available and why
 * (`withdrawn_reason`), rather than disappearing. Times are absolute in the reader's time zone, never countdowns
 * (P5). Every string comes from the catalogue; no counts or figures are invented — they come from the query.
 */
export const pageId = 'E-55';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-55.header.title') };

const GROUPS = ['action_needed', 'pay', 'standing', 'engagements', 'other'] as const;
type Group = (typeof GROUPS)[number];

const NOTICES: Readonly<Record<string, string>> = { read: 'E-55.markedRead', all_read: 'E-55.markedAllRead' };

const TONES: Readonly<Record<string, 'standing' | 'notice' | 'review' | 'restricted' | 'neutral'>> = {
  standing: 'standing',
  notice: 'notice',
  review: 'review',
  restricted: 'restricted',
  neutral: 'neutral',
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor('/notifications');
  const sp = await searchParams;
  const host = hostOfSurface((await headers()).get('x-pa-surface')) ?? 'app';
  const groupParam = typeof sp['group'] === 'string' ? sp['group'] : '';
  const group: Group | null = (GROUPS as readonly string[]).includes(groupParam) ? (groupParam as Group) : null;
  const notice = typeof sp['notice'] === 'string' ? sp['notice'] : null;
  const errorCode = typeof sp['error'] === 'string' ? sp['error'] : null;
  const errorRef = typeof sp['ref'] === 'string' ? sp['ref'] : null;

  const result = await runQuery(ListNotifications, actor, group === null ? { host } : { host, group });
  const data = result.ok ? result.value : null;
  const loadRef = result.ok ? null : await errorReference(result.error, actor.correlationId, 'E-55');
  const title = t('E-55.header.title');
  const when = (iso: string) => dateTime(iso, actor.timeZone);

  const noticeKey = notice !== null ? NOTICES[notice] : undefined;

  return (
    <AppSurfaceShell title={title} currentHref="/notifications">
      <PageHeader title={title} lede={t('E-55.header.lede')} />

      {noticeKey !== undefined ? <Banner tone="standing">{tDynamic(noticeKey, 'E-55.markedRead')}</Banner> : null}
      {errorCode !== null ? <Banner tone="restricted">{errorText(errorCode, errorRef)}</Banner> : null}
      {!result.ok ? <Banner tone="notice">{errorText(result.error.code, loadRef)}</Banner> : null}

      <TabNav
        label={title}
        items={[
          { href: '/notifications', label: t('E-55.tabs.all'), current: group === null, ...(data ? { count: data.counts.unread } : {}) },
          ...GROUPS.map((key) => ({
            href: `/notifications?group=${key}`,
            label: t(`E-55.group.${key}`),
            current: key === group,
            ...(data ? { count: data.counts.byGroup[key] ?? 0 } : {}),
          })),
        ]}
      />

      {data !== null && data.counts.actionNeeded > 0 ? (
        <Banner tone="notice">{t('E-55.actionNeeded.pinned', { count: data.counts.actionNeeded })}</Banner>
      ) : null}

      <Card title={group === null ? t('E-55.tabs.all') : t(`E-55.group.${group}`)} headingLevel={2}>
        {data === null || data.items.length === 0 ? (
          <EmptyState title={t('E-55.empty')} />
        ) : (
          <ul className="pa-feed" aria-label={title}>
            {data.items.map((item) => (
              <li key={item.id} className="pa-feed__item">
                <p className="pa-feed__meta">
                  <StatusChip tone={TONES[item.tone] ?? 'neutral'}>{t(`E-55.group.${item.group}`)}</StatusChip>
                  {item.status === 'unread' ? <StatusChip tone="notice">{t('E-55.unread')}</StatusChip> : null}
                  {item.isActionNeeded ? <StatusChip tone="review">{t('E-55.group.action_needed')}</StatusChip> : null}
                  <span>{when(item.createdAt)}</span>
                  <span>{item.messageRef}</span>
                </p>
                <p className="pa-feed__title">
                  {item.status === 'withdrawn' ? (
                    item.title
                  ) : (
                    <Link href={item.targetRoute}>{item.title}</Link>
                  )}
                </p>
                {item.summary !== null ? <p>{item.summary}</p> : null}
                {item.status === 'withdrawn' ? (
                  <p>
                    {t('E-55.withdrawn')}{' '}
                    {item.withdrawnReason !== null ? tDynamic(`E-55.withdrawn.${item.withdrawnReason}`, 'E-55.withdrawn') : ''}
                  </p>
                ) : null}
                {item.status === 'unread' && !item.isActionNeeded ? (
                  <form action={markNotificationReadAction}>
                    <input type="hidden" name="notificationId" value={item.id} />
                    <input type="hidden" name="group" value={group ?? ''} />
                    <Button type="submit" variant="tertiary" size="sm">
                      {t('E-55.markRead')}
                    </Button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {data !== null && data.items.some((i) => i.status === 'unread' && !i.isActionNeeded) ? (
        <form action={markAllNotificationsReadAction}>
          <input type="hidden" name="group" value={group !== null && group !== 'action_needed' ? group : ''} />
          <Button type="submit" variant="secondary">
            {t('E-55.markAllRead')}
          </Button>
          <p>{t('E-55.markAllRead.exceptAction')}</p>
        </form>
      ) : null}

      <Card title={t('E-55.settings.title')} headingLevel={2}>
        <p>{t('E-55.settings.body')}</p>
        <Button href="/settings/notifications" variant="secondary">
          {t('E-55.settings.action')}
        </Button>
      </Card>
    </AppSurfaceShell>
  );
}
