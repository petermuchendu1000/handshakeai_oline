import type { Metadata } from 'next';
import { Banner, Button, Card, EmptyState } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t } from '../../_lib/messages';
import '../../_lib/standing.css';

/**
 * E-40 Engagement ending notice (`/standing/notices/:id`). The notice body (end date, notice days, wind-down pay)
 * is produced with the engagement record (module 14); Standing contributes the performance-ending review route
 * (C4). Until the engagement-notice query is wired here, this page states that honestly and keeps the two routes
 * the practitioner needs: back to Standing, and (for a performance ending) ask for a review.
 */
export const pageId = 'E-40';

export const metadata: Metadata = { title: t('E-40.header.title') };

type Params = Promise<{ id: string }>;

export default async function Page({ params }: { params: Params }) {
  const { id } = await params;
  await requireActor(`/standing/notices/${id}`);
  return (
    <AppSurfaceShell title={t('E-40.header.title')} currentHref="/standing">
      <div className="pa-page-header">
        <div className="pa-page-header__row">
          <div>
            <p className="pa-eyebrow">{t('E-40.header.eyebrow')}</p>
            <h1 className="pa-h1">{t('E-40.header.title')}</h1>
            <p className="pa-page-header__lede">{t('E-40.header.lede')}</p>
          </div>
        </div>
      </div>
      <Banner tone="standing">{t('E-40.pay.body')}</Banner>
      <Card title={t('E-40.unavailable.title')}>
        <EmptyState
          title={t('E-40.unavailable.title')}
          action={<Button href="/standing" variant="primary">{t('E-40.unavailable.action')}</Button>}
        >
          {t('E-40.unavailable.body')}
        </EmptyState>
      </Card>
      <Card title={t('E-40.performance.title')}>
        <p>{t('E-40.performance.body')}</p>
        <Button href={`/standing/reviews/${id}/appeal`} variant="secondary">{t('E-40.performance.action')}</Button>
      </Card>
    </AppSurfaceShell>
  );
}
