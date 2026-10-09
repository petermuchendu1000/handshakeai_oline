import type { Metadata } from 'next';
import { t } from '../../../_lib/messages';
import { SignInPage } from '../../../_pages/SignInPage';
import type { SearchParams } from '../../../_pages/shared';

/** S-10 Session expired: full-page re-authentication with `next` preserved (the in-place modal over a brief is 15's workspace). `/auth/session-expired` on the labs host (rewritten to /labs-shell/auth/session-expired by the middleware). */
export const pageId = 'S-10';

export const metadata: Metadata = { title: t('S-10.header.title'), robots: { index: false } };

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <SignInPage searchParams={searchParams} variant="session-expired" />;
}
