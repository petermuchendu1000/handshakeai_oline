import type { Metadata } from 'next';
import { Button } from '@pantheons/ui';
import { t } from '@/i18n/messages';
import { ListResultPage, one } from '../../../_lib/lists';

/**
 * The human half of one-click unsubscribe for visitor lists, `/updates/unsubscribe/confirm`.
 *
 * Signed out, no JavaScript, no personal data on the page: the signed link is the whole authority, and the form
 * posts back to `/updates/unsubscribe`, the same URL a mailbox provider's own unsubscribe button posts to
 * (RFC 8058). Whichever link form arrived is carried through as hidden fields, so the POST sees exactly what the
 * GET did.
 */
export const pageId = 'M-41';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('component.leaveList.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const state = one(sp, 'state');
  const subscriptionId = one(sp, 's');
  const contentToken = one(sp, 't');
  const visitorToken = one(sp, 'token');
  const hasLink = (subscriptionId !== null && contentToken !== null) || visitorToken !== null;

  if (state === 'done') {
    return (
      <ListResultPage title={t('component.leaveList.done')} tone="standing">
        <p>{t('component.leaveList.doneBody')}</p>
      </ListResultPage>
    );
  }
  if (state === 'invalid' || !hasLink) {
    return (
      <ListResultPage title={t('component.leaveList.invalid')} tone="review" action={{ href: '/help/practitioners', label: t('component.leaveList.contact') }}>
        <p>{t('component.leaveList.invalidBody')}</p>
      </ListResultPage>
    );
  }
  return (
    <ListResultPage title={t('component.leaveList.title')} tone="notice">
      <p>{t('component.leaveList.body')}</p>
      <form action="/updates/unsubscribe" method="post" className="mk-form__actions">
        {subscriptionId !== null && contentToken !== null ? (
          <>
            <input type="hidden" name="s" value={subscriptionId} />
            <input type="hidden" name="t" value={contentToken} />
          </>
        ) : (
          <input type="hidden" name="token" value={visitorToken ?? ''} />
        )}
        <Button type="submit">{t('component.leaveList.confirm')}</Button>
      </form>
    </ListResultPage>
  );
}
