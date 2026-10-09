import type { Metadata } from 'next';
import { t } from '../../../_lib/messages';
import { MfaChallengePage } from '../../../_pages/MfaChallengePage';
import type { SearchParams } from '../../../_pages/shared';

/** S-04 MFA challenge. `/auth/mfa` on the labs host (rewritten to /labs-shell/auth/mfa by the middleware). */
export const pageId = 'S-04';

export const metadata: Metadata = { title: t('S-04.challenge.title'), robots: { index: false } };

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <MfaChallengePage searchParams={searchParams} />;
}
