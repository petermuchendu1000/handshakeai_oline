import type { Metadata } from 'next';
import { GetLabIssue, ListLabIssues } from '@pantheons/contracts/quality';
import { Card, EmptyState, Link, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { MetaList, Unavailable, one, type Search } from '../../../../../_quality/parts';
import { t, tDynamic } from '../../../../../_quality/messages';

/**
 * L-14 Issues, `/projects/:id/issues` (16 §5.2 `quality.ListLabIssues` + `quality.GetLabIssue`), with the open
 * issue in `?issue=`. An issue is routed to a Referee, the delivery lead or the Standards Author; the lab sees
 * the owner's role and the lab-visible thread. Internal messages stay internal, and no practitioner identity
 * ever appears (C9, C20) — the page states that owners and authors are roles.
 */
export const pageId = 'L-14';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-14.header.title') };

const OWNER_LABEL = {
  referee: 'L-14.owner.referee',
  delivery_lead: 'L-14.owner.delivery_lead',
  standards_author: 'L-14.owner.standards_author',
} as const;

const STATUS_TONE: Record<string, 'standing' | 'notice' | 'review'> = {
  open: 'notice',
  awaiting_lab: 'notice',
  in_progress: 'review',
  resolved: 'standing',
};

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const path = `/projects/${id}/issues`;
  const { actor } = await requireActor(path);
  const issueId = one(sp, 'issue');

  const [list, detail] = await Promise.all([
    runQuery(ListLabIssues, actor, { projectId: id }),
    issueId === null ? Promise.resolve(null) : runQuery(GetLabIssue, actor, { labIssueId: issueId }),
  ]);
  const title = t('L-14.header.title');
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!list.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/">
        <PageHeader title={title} />
        <Unavailable title={t('L-14.unavailable')} retryHref={path} supportHref="/support" />
      </LabSurfaceShell>
    );
  }

  const issues = list.value;
  const issue = detail !== null && detail.ok ? detail.value : null;

  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader title={title} lede={t('L-14.header.lede')} />

      <div className="pa-q-stack">
        <p className="pa-q-meta">{t('L-14.noNames')}</p>

        <Card title={title} headingLevel={2}>
          {issues.length === 0 ? (
            <EmptyState title={t('L-14.empty')} headingLevel={3} icon="inbox" />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={title} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-14.col.ref')}</Th>
                    <Th>{t('L-14.col.title')}</Th>
                    <Th>{t('L-14.col.category')}</Th>
                    <Th>{t('L-14.col.owner')}</Th>
                    <Th>{t('L-14.col.status')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {issues.map((row) => (
                    <tr key={row.labIssueId}>
                      <Td>
                        <Link href={`${path}?issue=${row.labIssueId}`}>{row.ref}</Link>
                      </Td>
                      <Td>{row.title}</Td>
                      <Td>{row.category.replace(/_/g, ' ')}</Td>
                      <Td>{t(OWNER_LABEL[row.ownerRole])}</Td>
                      <Td>
                        <StatusChip tone={STATUS_TONE[row.status] ?? 'review'}>
                          {tDynamic(`L-14.status.${row.status}`, 'L-14.status.open')}
                        </StatusChip>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('L-14.detail.title')} headingLevel={2}>
          {issue === null ? (
            <EmptyState title={t('L-14.detail.empty')} headingLevel={3} />
          ) : (
            <>
              <MetaList
                label={t('L-14.detail.title')}
                rows={[
                  [t('L-14.col.ref'), issue.ref],
                  [t('L-14.col.owner'), t(OWNER_LABEL[issue.ownerRole])],
                  [t('L-14.col.status'), tDynamic(`L-14.status.${issue.status}`, 'L-14.status.open')],
                  [
                    t('L-14.label.firstResponseDue'),
                    issue.firstResponseDueAt === null ? '' : (
                      <time dateTime={issue.firstResponseDueAt} key="due">
                        {when(issue.firstResponseDueAt)}
                      </time>
                    ),
                  ],
                ]}
              />

              <p className="pa-q-tile__label">{t('L-14.detail.description')}</p>
              <p>{issue.description}</p>

              {issue.resolutionNote === null ? null : (
                <>
                  <p className="pa-q-tile__label">{t('L-14.detail.resolution')}</p>
                  <p>{issue.resolutionNote}</p>
                </>
              )}

              <p className="pa-q-tile__label">{t('L-14.detail.items')}</p>
              <p>
                {issue.itemIds.length === 0
                  ? '—'
                  : issue.itemIds.map((i) => i.slice(0, 8)).join(', ')}
              </p>

              <p className="pa-q-tile__label">{t('L-14.thread.title')}</p>
              {issue.messages.length === 0 ? (
                <p className="pa-q-meta">{t('L-14.detail.empty')}</p>
              ) : (
                <ul className="pa-q-list">
                  {issue.messages.map((m, i) => (
                    <li key={`${m.recordedAt}-${i}`}>
                      <p className="pa-q-meta">
                        {m.authorRole.replace(/_/g, ' ')} · <time dateTime={m.recordedAt}>{when(m.recordedAt)}</time>
                        {m.visibility === 'internal' ? ` · ${t('L-14.thread.internal')}` : ''}
                      </p>
                      {m.body === null ? null : <p>{m.body}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Card>
      </div>
    </LabSurfaceShell>
  );
}
