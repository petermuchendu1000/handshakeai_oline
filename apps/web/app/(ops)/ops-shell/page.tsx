import type { Metadata } from 'next';
import { Placeholder } from '@/components/placeholder';
import { t } from '@/i18n/messages';

/** A-01 Ops home (queues overview), `/` on the ops host. Placeholder. */
export const pageId = 'A-01';

export const metadata: Metadata = { title: t('A-01.header.title') };

export default function Page() {
  return <Placeholder title={t('A-01.header.title')} />;
}
