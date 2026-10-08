import type { Metadata } from 'next';
import { Placeholder } from '@/components/placeholder';
import { t } from '@/i18n/messages';

/** E-15 Home (dashboard), `/home` on the app host. Placeholder. */
export const pageId = 'E-15';

export const metadata: Metadata = { title: t('E-15.header.title') };

export default function Page() {
  return <Placeholder title={t('E-15.header.title')} />;
}
