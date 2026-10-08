import type { Metadata } from 'next';
import { Placeholder } from '@/components/placeholder';
import { t } from '@/i18n/messages';

/** W-01 Brief workspace: general shell, `/w/:briefId` on the app host. Placeholder. */
export const pageId = 'W-01';

export const metadata: Metadata = { title: t('W-01.header.title') };

export default function Page() {
  return <Placeholder title={t('W-01.header.title')} />;
}
