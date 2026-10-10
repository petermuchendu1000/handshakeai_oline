import type { Metadata } from 'next';
import { Badge, Card, EmptyState, MoneyAmount, PageHeader, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { GetOnboarding } from '@pantheons/contracts/staffing';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t, tDynamic } from '@/i18n/staffing';

/** E-20 Onboarding: the checklist that gets a practitioner to their first paid brief, with the locked terms (C3). */
export const pageId = 'E-20';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-20.header.title') };

const STEP_TONE = { done: 'standing', in_progress: 'review', reused: 'standing', not_started: 'neutral', locked: 'neutral', not_required: 'neutral' } as const;
const GROUPS = ['before_first_brief', 'before_first_payout'] as const;

export default async function Page({ params }: { params: Promise<{ placementId: string }> }) {
  const { placementId } = await params;
  const { actor } = await requireActor(`/placements/${placementId}`);
  const r = await runQuery(GetOnboarding, actor, { placementId });
  const title = t('E-20.header.title');
  if (!r.ok) {
    return (
      <AppSurfaceShell title={title} currentHref="/home">
        <PageHeader title={title} />
        <EmptyState title={t('E-20.notFound')} icon="info" />
      </AppSurfaceShell>
    );
  }
  const o = r.value;
  return (
    <AppSurfaceShell title={title} currentHref="/home">
      <PageHeader title={o.title} lede={t('E-20.summary', { done: o.summary.done, total: o.summary.total })} />

      <Card title={o.sectorLabel}>
        <Table caption={o.sectorLabel} captionHidden>
          <tbody>
            <tr><Th scope="row">{t('E-20.rate')}</Th><Td><MoneyAmount amountMinor={o.lockedRate.amountMinor} currency={o.lockedRate.currency as 'USD'} per={o.rateUnit} /></Td></tr>
            <tr><Th scope="row">{t('E-20.notice')}</Th><Td>{o.noticeDays}</Td></tr>
            <tr><Th scope="row">{t('E-20.start')}</Th><Td>{o.startOn}</Td></tr>
          </tbody>
        </Table>
      </Card>

      {GROUPS.map((group) => {
        const steps = o.steps.filter((s) => s.stepGroup === group);
        if (steps.length === 0) return null;
        return (
          <Card key={group} title={t(`E-20.group.${group}` as 'E-20.group.before_first_brief')}>
            <ul className="pa-steplist">
              {steps.map((s) => (
                <li key={s.kind}>
                  <StatusChip tone={STEP_TONE[s.status]}>{t(`E-20.status.${s.status}` as 'E-20.status.done')}</StatusChip>{' '}
                  {tDynamic(`E-20.step.${s.kind}`, 'E-20.step.generic')}
                  {s.isPaid ? <> <Badge variant="seal">{t('E-20.step.paid')}</Badge></> : null}
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
      <p className="pa-small">{t('E-20.paidNote')}</p>
    </AppSurfaceShell>
  );
}
