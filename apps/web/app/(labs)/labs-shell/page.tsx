import type { Metadata } from 'next';
import { Placeholder } from '@/components/placeholder';
import { t } from '@/i18n/messages';

/** L-01 Organisation home, `/` on the labs host. Placeholder. */
export const pageId = 'L-01';

export const metadata: Metadata = { title: t('L-01.header.title') };

export default function Page() {
  return <Placeholder title={t('L-01.header.title')} />;
}
