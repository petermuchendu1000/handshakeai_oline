import type { Metadata } from 'next';
import { t } from '../../../../_lib/messages';
import { MfaSetupPage } from '../../../../_pages/MfaSetupPage';
import type { SearchParams } from '../../../../_pages/shared';

/** S-04 MFA setup. `/auth/mfa/setup` on the labs host (rewritten to /labs-shell/auth/mfa/setup by the middleware). */
export const pageId = 'S-04';

export const metadata: Metadata = { title: t('S-04.setup.title'), robots: { index: false } };

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <MfaSetupPage searchParams={searchParams} />;
}
