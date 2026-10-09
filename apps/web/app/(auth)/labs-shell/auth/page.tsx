import type { Metadata } from 'next';
import { t } from '../../_lib/messages';
import { SignInPage } from '../../_pages/SignInPage';
import type { SearchParams } from '../../_pages/shared';

/** S-01 Sign in / sign up; S-05 when `next` names a gated route. `/auth` on the labs host (rewritten to /labs-shell/auth by the middleware). */
export const pageId = 'S-01';

export const metadata: Metadata = { title: t('S-01.header.title'), robots: { index: false } };

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <SignInPage searchParams={searchParams} />;
}
