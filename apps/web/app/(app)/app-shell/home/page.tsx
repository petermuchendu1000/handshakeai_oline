import type { Metadata } from 'next';
import { PageHeader } from '@pantheons/ui';
import { t } from '@/i18n/messages';
import { AppSurfaceShell } from '@/shells/surface-shells';

/** E-15 Home (dashboard), `/home` on the app host. Placeholder. */
export const pageId = 'E-15';

export const metadata: Metadata = { title: t('E-15.header.title') };

export default function Page() {
  const title = t('E-15.header.title');
  return (
    <AppSurfaceShell title={title} currentHref="/home">
      <PageHeader title={title} eyebrow={t('component.shell.productName')} />
    </AppSurfaceShell>
  );
}
