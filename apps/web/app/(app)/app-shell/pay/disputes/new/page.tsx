import type { Metadata } from 'next';
import { GetPayOverview } from '@pantheons/contracts/pay';
import { Card, PageHeader } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t } from '../../_lib/messages';

/** E-32 Open a pay query, `/pay/disputes/new` (17 §4.9 OpenPayDispute). The form posts to the pay.OpenPayDispute
 *  server action (wired by the web-integration owner); it works with JavaScript off. A query never holds the lines. */
export const pageId = 'E-32';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-32.new.title') };

export default async function Page() {
  const { actor } = await requireActor('/pay/disputes/new');
  const r = await runQuery(GetPayOverview, actor, {});
  void r;
  return (
    <AppSurfaceShell title={t('E-32.new.title')} currentHref="/pay">
      <PageHeader title={t('E-32.new.title')} lede={t('E-32.new.lede')} />
      <Card title={t('E-32.new.title')} headingLevel={2}>
        <form method="post" action="/pay/disputes/new">
          <label>{t('E-32.new.category')}
            <select name="category">
              <option value="time_wrong">{t('E-32.new.cat.time_wrong')}</option>
              <option value="rate_wrong">{t('E-32.new.cat.rate_wrong')}</option>
              <option value="work_missing">{t('E-32.new.cat.work_missing')}</option>
              <option value="held_amount">{t('E-32.new.cat.held_amount')}</option>
              <option value="other">{t('E-32.new.cat.other')}</option>
            </select>
          </label>
          <label>{t('E-32.new.detail')}<textarea name="detail" required minLength={10} maxLength={4000} /></label>
          <button type="submit">{t('E-32.new.submit')}</button>
        </form>
        <p>{t('E-32.new.note')}</p>
      </Card>
    </AppSurfaceShell>
  );
}
