import type { Metadata } from 'next';
import Link from 'next/link';
import { ListApplications } from '@pantheons/contracts/vetting';
import { Card, EmptyState, PageHeader, Table, Td, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { AppStatusChip, Outcome } from '../_vetting/parts';
import { t, tDynamic } from '../_vetting/messages';

/** E-05 (list) My applications, `/applications`. Owner-only: RLS returns only this practitioner's rows. */
export const pageId = 'E-05';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-05.list.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor('/applications');
  const query = await searchParams;
  const result = await runQuery(ListApplications, actor, {});
  const rows = result.ok ? result.value : [];
  const when = (iso: string | null) => (iso ? formatDate(iso, { timeZone: actor.timeZone }) : '—');
  const title = t('E-05.list.title');

  return (
    <AppSurfaceShell title={title} currentHref="/applications">
      <PageHeader title={title} lede={t('E-05.list.deck')} />
      <Outcome params={query} />
      <Card title={title} headingLevel={2}>
        {rows.length === 0 ? (
          <EmptyState title={t('E-05.list.empty')} next={t('E-05.list.emptyNext')} action={<Link className="pa-button" href="/briefs">{t('E-05.list.emptyAction')}</Link>} />
        ) : (
          <Table caption={title} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('E-05.list.ref')}</Th>
                <Th>{t('E-05.list.target')}</Th>
                <Th>{t('E-05.list.status')}</Th>
                <Th>{t('E-05.list.next')}</Th>
                <Th>{t('E-05.list.due')}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.applicationId}>
                  <Td><Link href={`/applications/${a.applicationId}`}>{a.ref}</Link></Td>
                  <Td>{a.targetTitle ?? a.fieldLabel ?? '—'}</Td>
                  <Td><AppStatusChip status={a.status} /></Td>
                  <Td>{a.nextStepKind ? tDynamic(`component.vettingStep.${a.nextStepKind}`, 'component.vettingStep.decision') : '—'}</Td>
                  <Td>{when(a.decisionDueOn)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </AppSurfaceShell>
  );
}
