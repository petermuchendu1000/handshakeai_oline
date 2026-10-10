import type { Metadata } from 'next';
import { Button } from '@pantheons/ui';
import { t } from '@/i18n/messages';
import { ListResultPage, one } from '../../../_lib/lists';

/**
 * The human half of one-click unsubscribe for the M-19 waitlist, `/waitlist/unsubscribe/confirm`.
 *
 * Signed out, no JavaScript, no personal data: the signed token in the link is the whole authority, and the page
 * never names the address or the panel. The form posts back to `/waitlist/unsubscribe`, which is the same URL a
 * mailbox provider's own unsubscribe button posts to (RFC 8058), so there is exactly one place that acts.
 */
export const pageId = 'M-19';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('component.leaveList.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const token = one(sp, 'token');
  const state = one(sp, 'state');

  if (state === 'done') {
    return (
      <ListResultPage title={t('component.leaveList.done')} tone="standing">
        <p>{t('component.leaveList.doneBody')}</p>
      </ListResultPage>
    );
  }
  if (state === 'invalid' || token === null) {
    return (
      <ListResultPage
        title={t('component.leaveList.invalid')}
        tone="review"
        action={{ href: '/help/practitioners', label: t('component.leaveList.contact') }}
      >
        <p>{t('component.leaveList.invalidBody')}</p>
      </ListResultPage>
    );
  }
  return (
    <ListResultPage title={t('component.leaveList.title')} tone="notice">
      <p>{t('component.leaveList.body')}</p>
      <form action="/waitlist/unsubscribe" method="post" className="mk-form__actions">
        <input type="hidden" name="token" value={token} />
        <Button type="submit">{t('component.leaveList.confirm')}</Button>
      </form>
    </ListResultPage>
  );
}
