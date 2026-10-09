import type { Metadata } from 'next';
import { t } from '../../../_lib/messages';
import { NoAccessPage } from '../../../_pages/NoAccessPage';

/** S-05 gated route, "ask your organisation admin" state. `/auth/no-access` on the labs host (rewritten to /labs-shell/auth/no-access by the middleware). */
export const pageId = 'S-05';

export const metadata: Metadata = { title: t('S-05.noAccess.title'), robots: { index: false } };

export default function Page() {
  return <NoAccessPage  />;
}
