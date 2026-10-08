import type { Metadata } from 'next';
import { t } from '@/i18n/messages';
import { WorkspaceSurfaceShell } from '@/shells/surface-shells';

/** W-01 Brief workspace: general shell, `/w/:briefId` on the app host. Placeholder. */
export const pageId = 'W-01';

export const metadata: Metadata = { title: t('W-01.header.title') };

export default async function Page({ params }: { params: Promise<{ briefId: string }> }) {
  const { briefId } = await params;
  const title = t('W-01.header.title');
  return (
    <WorkspaceSurfaceShell title={title} briefRef={briefId}>
      <p className="pa-eyebrow">{t('component.shell.productName')}</p>
      <h1 className="pa-h1">{title}</h1>
    </WorkspaceSurfaceShell>
  );
}
