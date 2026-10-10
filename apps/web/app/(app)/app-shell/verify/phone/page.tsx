import type { Metadata } from 'next';
import { Banner, Button, Card, PageHeader } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { WhyBox } from '../../_profile/components';
import { t } from '../../_profile/messages';

/**
 * E-09 Phone verification (blueprint 03). The phone contact point and its verification belong to IAM (10, E-09
 * `AddContactPoint`/`VerifyContactPoint`), which module 11 does not own. Until that lands, the page renders the
 * unavailable state honestly: adding a phone is optional, and nothing a practitioner applies for needs it today.
 * [decided in build: E-09 shows the unavailable state because its commands are IAM's and not built. Reported.]
 */
export const pageId = 'E-09';
export const metadata: Metadata = { title: t('E-09.header.title') };

export default async function Page() {
  await requireActor('/verify/phone');
  const title = t('E-09.header.title');
  return (
    <AppSurfaceShell title={title} currentHref="/settings/profile">
      <div className="pa-profile-layout">
        <PageHeader title={title} lede={t('E-09.header.facts')} />
        <Banner tone="notice" title={t('E-09.header.title')}>{t('E-09.unavailable')}</Banner>
        <WhyBox why={t('E-09.why.why')} what={t('E-09.why.what')} howLong={t('E-09.why.howLong')} />
        <Card>
          <Button href="/settings/profile" variant="secondary">{t('E-09.back')}</Button>
        </Card>
      </div>
    </AppSurfaceShell>
  );
}
