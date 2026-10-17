import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GetModerationLog } from '@pantheons/contracts/ops';
import { Card, EmptyState, PageHeader, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t } from '../../../_lib/messages';

/**
 * A-28 Community moderation log, `/floor/moderation` (25 §5.3; C12). Criticism stays up: any removal cites a
 * published rule and appears in a public log. Open Floor moderation is a v2 feature, so the report queue is empty
 * (null) until it ships; the public log renders whatever has been published.
 */
export const pageId = 'A-28';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-28.header.title') };

export default async function Page() {
  const { actor, view } = await requireActor('/floor/moderation');
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent('/floor/moderation')}`);

  const result = await runQuery(GetModerationLog, actor, {});
  const data = result.ok ? result.value : null;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const title = t('A-28.header.title');

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/floor/moderation">
      <PageHeader title={title} lede={t('A-28.header.lede')} />
      <p>{t('A-28.v2')}</p>

      <Card title={t('A-28.queue.title')} headingLevel={2}>
        {!data || data.queue === null || data.queue.length === 0 ? (
          <EmptyState title={t('A-28.queue.empty')} />
        ) : (
          <ul>
            {data.queue.map((q) => (
              <li key={q.id}>
                {q.ruleCited} · {q.status} · {when(q.openedAt)}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={t('A-28.log.title')} headingLevel={2}>
        {!data || data.entries.length === 0 ? (
          <EmptyState title={t('A-28.log.empty')} />
        ) : (
          <Table caption={t('A-28.log.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-28.log.action')}</Th>
                <Th>{t('A-28.log.rule')}</Th>
                <Th>{t('A-28.log.when')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((e) => (
                <tr key={e.id}>
                  <Td>{e.action}</Td>
                  <Td>{e.rule ?? '–'}</Td>
                  <Td>{when(e.publishedAt)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </OpsSurfaceShell>
  );
}
