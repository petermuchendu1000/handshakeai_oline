import type { Metadata } from 'next';
import { PageHeader } from '@pantheons/ui';
import { t } from '@/i18n/messages';
import { LabSurfaceShell } from '@/shells/surface-shells';

/** L-01 Organisation home, `/` on the labs host. Placeholder. */
export const pageId = 'L-01';

export const metadata: Metadata = { title: t('L-01.header.title') };

export default function Page() {
  const title = t('L-01.header.title');
  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader title={title} eyebrow={t('component.shell.productName')} />
    </LabSurfaceShell>
  );
}
