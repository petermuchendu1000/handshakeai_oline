import type { Metadata } from 'next';
import { Placeholder } from '@/components/placeholder';
import { t } from '@/i18n/messages';

/** M-01 Home (audience fork), `/` on the marketing host. Placeholder. */
export const pageId = 'M-01';

export const metadata: Metadata = { title: t('M-01.header.title') };

export default function Page() {
  return <Placeholder title={t('M-01.header.title')} />;
}
