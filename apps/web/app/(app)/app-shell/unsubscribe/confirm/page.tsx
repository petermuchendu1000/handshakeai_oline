import type { Metadata } from 'next';
import { Banner, Button } from '@pantheons/ui';
import { AuthShell } from '../../../../(auth)/_components/AuthShell';
import { t, tDynamic } from '../../_comms/messages';

/**
 * The human half of one-click unsubscribe, `/unsubscribe/confirm` (22 §4.9 item 3).
 *
 * Signed out, no JavaScript, no personal data: the signed token in the link is the whole authority, and the page
 * shows only the category it names. A GET changes nothing — the form posts back to `/unsubscribe`, which is the
 * URL RFC 8058 requires the provider's own button to POST to as well.
 *
 * What the page is careful to say: turning off an email never turns off the message. It still appears in the app,
 * and messages about someone's rights or security cannot be switched off at all (C3).
 */
export const pageId = 'E-48';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('component.unsubscribe.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (name: string): string | null => (typeof sp[name] === 'string' ? (sp[name] as string) : null);
  const token = one('token');
  const state = one('state');
  const category = one('category');

  const categoryLabel = category !== null ? tDynamic(`E-48.category.${category}`, 'E-48.matrix.category') : t('E-48.matrix.category');
  const title = t('component.unsubscribe.title');

  if (state === 'done')
    return (
      <AuthShell title={t('component.unsubscribe.done', { category: categoryLabel })}>
        <p>{t('component.unsubscribe.stillInApp')}</p>
        <Button href="/settings/notifications" variant="secondary">
          {t('E-55.settings.action')}
        </Button>
      </AuthShell>
    );

  if (state === 'invalid' || token === null)
    return (
      <AuthShell title={title} lead={t('component.unsubscribe.invalid')}>
        <Button href="/settings/notifications" variant="secondary">
          {t('E-55.settings.action')}
        </Button>
      </AuthShell>
    );

  if (state === 'refused')
    return (
      <AuthShell title={t('component.unsubscribe.rights')} lead={t('E-48.matrix.lockedWhy')}>
        <Button href="/settings/notifications" variant="secondary">
          {t('E-55.settings.action')}
        </Button>
      </AuthShell>
    );

  return (
    <AuthShell title={title}>
      <Banner tone="notice">{t('component.unsubscribe.body', { category: categoryLabel })}</Banner>
      <form action="/unsubscribe" method="post">
        <input type="hidden" name="token" value={token} />
        <Button type="submit">{t('component.unsubscribe.confirm', { category: categoryLabel })}</Button>
      </form>
      <p>{t('component.unsubscribe.stillInApp')}</p>
    </AuthShell>
  );
}
