import type { Metadata } from 'next';
import { connection } from 'next/server';
import { PageHeader } from '@pantheons/ui';
import { t } from '@/i18n/messages';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';

/** A-01 Ops home (queues overview), `/` on the ops host. Placeholder. */
export const pageId = 'A-01';

export const metadata: Metadata = { title: t('A-01.header.title') };

export default async function Page() {
  // Request-time only: the environment is never read during a build (DV5).
  await connection();
  const title = t('A-01.header.title');
  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/">
      <PageHeader title={title} eyebrow={t('component.shell.productName')} />
    </OpsSurfaceShell>
  );
}
