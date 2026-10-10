import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ListTemplates } from '@pantheons/contracts/comms';
import { Banner, Card, EmptyState, PageHeader, StatusChip, TabNav, Table, Td, Th } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference, runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import '../../../../(app)/app-shell/_comms/comms.css';
import { dateTime } from '../../../../(app)/app-shell/_comms/format';
import { errorText, t, tDynamic } from '../../../../(app)/app-shell/_comms/messages';

/**
 * A-30 Notification template manager, `/admin/templates` (22 §4.5).
 *
 * Every message a person receives is a template here, with its channel, the in-app page that holds the full
 * facts, the commitments it carries, its published version and the state of the lint checks on the latest draft.
 * A rights template is marked as one, because it needs Legal to publish.
 *
 * The "Needs review" tab is the queue: versions in review waiting for a second person. The list shows the lint
 * state as the lint run found it — passing, warnings or errors — and never as a summary that flatters it.
 */
export const pageId = 'A-30';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-30.header.title') };

const PATH = '/admin/templates';
const TABS = ['all', 'needs_review', 'rights', 'unpublished'] as const;
type Tab = (typeof TABS)[number];
const NOTICES: Readonly<Record<string, string>> = { retired: 'A-30.notice.retired' };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor, view } = await requireActor(PATH);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(PATH)}`);
  const sp = await searchParams;
  const filterParam = typeof sp['filter'] === 'string' ? sp['filter'] : 'all';
  const filter: Tab = (TABS as readonly string[]).includes(filterParam) ? (filterParam as Tab) : 'all';
  const notice = typeof sp['notice'] === 'string' ? sp['notice'] : null;
  const errorCode = typeof sp['error'] === 'string' ? sp['error'] : null;
  const errorRef = typeof sp['eref'] === 'string' ? sp['eref'] : null;

  const result = await runQuery(ListTemplates, actor, { filter });
  const rows = result.ok ? result.value : [];
  const loadRef = result.ok ? null : await errorReference(result.error, actor.correlationId, 'A-30');
  const title = t('A-30.header.title');
  const noticeKey = notice !== null ? NOTICES[notice] : undefined;

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/commitments">
      <PageHeader title={title} lede={t('A-30.intro.body')} />

      {noticeKey !== undefined ? <Banner tone="standing">{tDynamic(noticeKey, 'A-30.notice.retired')}</Banner> : null}
      {errorCode !== null ? <Banner tone="restricted">{errorText(errorCode, errorRef)}</Banner> : null}
      {!result.ok ? <Banner tone="notice">{errorText(result.error.code, loadRef)}</Banner> : null}

      <TabNav
        label={title}
        items={TABS.map((tab) => ({ href: `${PATH}?filter=${tab}`, label: tDynamic(`A-30.tabs.${tab}`, 'A-30.list.status'), current: tab === filter }))}
      />

      <Card title={tDynamic(`A-30.tabs.${filter}`, 'A-30.list.status')} headingLevel={2}>
        {rows.length === 0 ? (
          <EmptyState title={t('A-30.list.empty')}>{t('A-30.list.emptyBody')}</EmptyState>
        ) : (
          <Table caption={title} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-30.list.type')}</Th>
                <Th>{t('A-30.list.channel')}</Th>
                <Th>{t('A-30.list.page')}</Th>
                <Th>{t('A-30.list.commitments')}</Th>
                <Th>{t('A-30.list.version')}</Th>
                <Th>{t('A-30.list.status')}</Th>
                <Th>{t('A-30.list.lint')}</Th>
                <Th>{t('A-30.list.lastSent')}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.templateId}>
                  <Td>
                    {row.latestVersionId !== null ? <Link href={`${PATH}/${row.latestVersionId}`}>{row.typeKey}</Link> : row.typeKey}
                    {row.isRightsTemplate ? (
                      <>
                        {' '}
                        <StatusChip tone="standing">{t('A-30.list.rights')}</StatusChip>
                      </>
                    ) : null}
                  </Td>
                  <Td>{tDynamic(`A-30.channel.${row.channel}`, 'A-30.list.channel')}</Td>
                  <Td>{row.linkedPageId}</Td>
                  <Td>{row.commitments.length === 0 ? '—' : row.commitments.join(', ')}</Td>
                  <Td numeric>{row.currentVersionNo ?? '—'}</Td>
                  <Td>
                    <StatusChip tone={row.latestStatus === 'published' ? 'standing' : row.latestStatus === 'in_review' ? 'review' : 'neutral'}>
                      {tDynamic(`A-30.status.${row.latestStatus ?? 'draft'}`, 'A-30.status.draft')}
                    </StatusChip>
                  </Td>
                  <Td>
                    {row.lintStatus === null ? (
                      '—'
                    ) : (
                      <StatusChip tone={row.lintStatus === 'errors' ? 'restricted' : row.lintStatus === 'warnings' ? 'notice' : 'standing'}>
                        {tDynamic(`A-30.lint.${row.lintStatus}`, 'A-30.lint.pass')}
                      </StatusChip>
                    )}
                  </Td>
                  <Td>{row.lastSentAt !== null ? dateTime(row.lastSentAt, actor.timeZone) : '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card title={t('A-30.rules.title')} headingLevel={2}>
        <ul>
          <li>{t('A-30.rules.lint')}</li>
          <li>{t('A-30.rules.twoPerson')}</li>
          <li>{t('A-30.rules.legal')}</li>
          <li>{t('A-30.rules.ai')}</li>
        </ul>
      </Card>
    </OpsSurfaceShell>
  );
}
