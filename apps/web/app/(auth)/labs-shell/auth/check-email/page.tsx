import type { Metadata } from 'next';
import { t } from '../../../_lib/messages';
import { CheckEmailPage } from '../../../_pages/CheckEmailPage';
import type { SearchParams } from '../../../_pages/shared';

/** S-02 Magic link / code sent. `/auth/check-email` on the labs host (rewritten to /labs-shell/auth/check-email by the middleware). */
export const pageId = 'S-02';

export const metadata: Metadata = { title: t('S-02.header.title'), robots: { index: false } };

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <CheckEmailPage searchParams={searchParams} />;
}
