import type { Metadata } from 'next';
import { Banner, Button, Card, EmptyState } from '@pantheons/ui';
import { GetEmptyState } from '@pantheons/contracts/work';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { t } from '@/i18n/messages';
import { WorkspaceSurfaceShell } from '@/shells/surface-shells';

/** W-07 No briefs available: the honest empty state. Server-rendered, works with JavaScript off. */
export const pageId = 'W-07';
export const metadata: Metadata = { title: t('W-07.header.title') };

type Params = Promise<Record<string, string | string[] | undefined>>;

const REASON_KEYS = ['no_items', 'all_reserved', 'paused', 'not_eligible', 'restricted', 'protected_cap', 'no_engagement'] as const;
type Reason = (typeof REASON_KEYS)[number];

export default async function Page({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const engagementParam = params['engagement'];
  const engagementId = typeof engagementParam === 'string' ? engagementParam : null;
  const { actor } = await requireActor(engagementId ? `/w/empty?engagement=${engagementId}` : '/w/empty');
  const state = await runQuery(GetEmptyState, actor, { engagementId });
  const reason: Reason = state.ok && (REASON_KEYS as readonly string[]).includes(state.value.reason) ? (state.value.reason as Reason) : 'no_items';
  const headline = engagementId ? t('W-07.headlineEngagement') : t('W-07.headline');
  return (
    <WorkspaceSurfaceShell title={t('W-07.header.title')} briefRef="">
      <div className="pa-ws-centered pa-ws-centered--wide">
        <EmptyState title={headline} icon="clock">{t(`W-07.reason.${reason}`)}</EmptyState>
        <Card title={t('W-07.outlook.title')}>
          <p>{t('W-07.outlook.unknown')}</p>
        </Card>
        <Banner tone="standing" title={t('W-07.terms.title')}>
          {t('W-07.terms.body')}
        </Banner>
        <Card title={t('W-07.notify.title')}>
          <p>{t('W-07.notify.body')}</p>
        </Card>
        <div className="pa-ws-worklog">
          {engagementId ? (
            <Button href={`/engagements/${engagementId}`} variant="secondary">
              {t('component.workspace.back')}
            </Button>
          ) : null}
          <Button href="/home" variant="tertiary">
            {t('W-07.actions.home')}
          </Button>
        </div>
      </div>
    </WorkspaceSurfaceShell>
  );
}
