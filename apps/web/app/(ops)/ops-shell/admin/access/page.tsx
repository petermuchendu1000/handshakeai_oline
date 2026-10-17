import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ListStaffGrants } from '@pantheons/iam';
import { Card, EmptyState, PageHeader, StatusChip, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { t } from '../../../../(auth)/_lib/messages';

/**
 * A-29 Staff access and audit (thin, M1: people and the grants this session may see). Staff sessions need
 * two-step sign-in (10 §4.2 item 3): an aal1 session is sent to S-04 first. Requests, roles matrix, access log
 * and quarterly reviews arrive with their commands.
 */
export const pageId = 'A-29';

export const metadata: Metadata = { title: t('A-29.header.title') };

const STATE_TONE = { active: 'standing', scheduled: 'review', expired: 'neutral', revoked: 'restricted' } as const;

export default async function Page() {
  const { actor, view } = await requireActor('/admin/access');
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent('/admin/access')}`);
  const result = await runQuery(ListStaffGrants, actor, { limit: 100 });
  const data = result.ok ? result.value : { staff: [], grants: [] };
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const title = t('A-29.header.title');
  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/admin/access">
      <PageHeader title={title} lede={t('A-29.mfa.status')} />
      <Card title={t('A-29.people.title')}>
        <Table caption={t('A-29.people.title')} captionHidden density="compact">
          <thead>
            <tr>
              <Th>{t('A-29.people.name')}</Th>
              <Th>{t('A-29.people.team')}</Th>
              <Th>{t('A-29.people.external')}</Th>
              <Th>{t('A-29.people.status')}</Th>
            </tr>
          </thead>
          <tbody>
            {data.staff.map((s) => (
              <tr key={s.staffMemberId}>
                <Td>{s.displayName}</Td>
                <Td>{s.team}</Td>
                <Td>{s.isExternal ? t('A-29.yes') : t('A-29.no')}</Td>
                <Td>{s.status}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
      <Card title={t('A-29.grants.title')}>
        {data.grants.length === 0 ? (
          <EmptyState title={t('A-29.grants.empty')} />
        ) : (
          <Table caption={t('A-29.grants.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('A-29.grants.person')}</Th>
                <Th>{t('A-29.grants.role')}</Th>
                <Th>{t('A-29.grants.clients')}</Th>
                <Th>{t('A-29.grants.fields')}</Th>
                <Th>{t('A-29.grants.expires')}</Th>
                <Th>{t('A-29.grants.state')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.grants.map((g) => (
                <tr key={g.grantId}>
                  <Td>{g.displayName ?? '–'}</Td>
                  <Td>{g.roleName}</Td>
                  <Td>{g.clientScope === 'all' ? t('A-29.grants.allClients') : t('A-29.grants.listedClients', { count: g.clientCount })}</Td>
                  <Td>{g.fieldScope === 'all' ? t('A-29.grants.allFields') : t('A-29.grants.listedFields')}</Td>
                  <Td>{when(g.expiresAt)}</Td>
                  <Td>
                    <StatusChip tone={STATE_TONE[g.state]}>{t(`A-29.state.${g.state}`)}</StatusChip>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </OpsSurfaceShell>
  );
}
