import type { Metadata } from 'next';
import { t } from '../../../_lib/messages';
import { LinkExpiredPage } from '../../../_pages/LinkExpiredPage';
import type { SearchParams } from '../../../_pages/shared';

/** S-03 Link expired or already used. `/auth/link-expired` on the labs host (rewritten to /labs-shell/auth/link-expired by the middleware). */
export const pageId = 'S-03';

export const metadata: Metadata = { title: t('S-03.expired.title'), robots: { index: false } };

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <LinkExpiredPage searchParams={searchParams} />;
}
