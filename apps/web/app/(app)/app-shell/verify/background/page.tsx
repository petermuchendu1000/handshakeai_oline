import type { Metadata } from 'next';
import { GetVerificationStatus } from '@pantheons/contracts/profile';
import { Banner, Button, Card, Checkbox, EmptyState, PageHeader, StatusChip, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { consentBackgroundCheckAction, declineBackgroundCheckAction } from '../../_profile/actions';
import { Outcome, WhyBox } from '../../_profile/components';
import { t, tDynamic } from '../../_profile/messages';

/**
 * E-10 Background check (v1; 11 §2.5, §4.9; blueprint 03). Shown only when an engagement's client requires it — the
 * requirement was on the listing before the practitioner applied. Three named consents (disclosure, local notices,
 * authorisation), each recorded with the hash of the copy shown; a "needs review" result never ends anything by
 * itself (C4). Declining affects only this engagement.
 */
export const pageId = 'E-10';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-10.header.title') };

const STATUS_TONE = { required: 'notice', consented: 'review', submitted: 'review', in_progress: 'review', clear: 'standing', needs_review: 'notice', declined: 'restricted', expired: 'notice' } as const;
const CONSENT = ['disclosure', 'local_notices', 'authorisation'] as const;
type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: Params }) {
  const { actor } = await requireActor('/verify/background');
  const params = await searchParams;
  const status = await runQuery(GetVerificationStatus, actor, {});
  const checks = status.ok ? status.value.backgroundChecks : [];
  const title = t('E-10.header.title');
  const key = (s: string) => (s === 'needs_review' ? 'needs_review' : s);

  return (
    <AppSurfaceShell title={title} currentHref="/settings/profile">
      <div className="pa-profile-layout pa-profile-layout--rail">
        <div className="pa-profile-main">
          <PageHeader title={title} lede={t('E-10.header.deck')} />
          <Outcome params={params} notices={{ consented: t('E-10.status.consented'), declined: t('E-10.status.declined') }} />

          {checks.length === 0 ? (
            <Card headingLevel={2}><EmptyState title={t('E-10.empty')} /></Card>
          ) : (
            checks.map((b) => (
              <Card key={b.backgroundCheckId} headingLevel={2} title={t('E-10.header.title')}>
                <StatusChip tone={STATUS_TONE[b.status as keyof typeof STATUS_TONE] ?? 'neutral'}>{tDynamic(`E-10.status.${key(b.status)}`, 'E-10.status.required')}</StatusChip>
                {b.validUntil ? <p className="pa-profile-muted">{formatDate(b.validUntil, { timeZone: actor.timeZone })}</p> : null}

                {b.status === 'required' ? (
                  <>
                    <Card variant="sunk" title={t('E-10.rights.title')} headingLevel={3}><p>{t('E-10.rights.body')}</p></Card>
                    {CONSENT.map((s) => (
                      <Card key={s} variant="sunk" title={t(`E-10.consent.${s}`)} headingLevel={3}><p>{t(`E-10.consent.${s}.body`)}</p></Card>
                    ))}
                    <form action={consentBackgroundCheckAction} className="pa-profile-form">
                      <input type="hidden" name="backgroundCheckId" value={b.backgroundCheckId} />
                      <Checkbox name="consented" required label={t('E-10.consent.checkbox')} />
                      <div className="pa-profile-actions"><Button type="submit" variant="primary">{t('E-10.consent.start')}</Button></div>
                    </form>
                    <form action={declineBackgroundCheckAction} className="pa-profile-form">
                      <input type="hidden" name="backgroundCheckId" value={b.backgroundCheckId} />
                      <p className="pa-profile-muted">{t('E-10.declineNote')}</p>
                      <div className="pa-profile-actions"><Button type="submit" variant="tertiary" size="sm">{t('E-10.decline')}</Button></div>
                    </form>
                  </>
                ) : b.status === 'needs_review' ? (
                  <Banner tone="notice">{t('E-10.status.needs_review')}</Banner>
                ) : null}
              </Card>
            ))
          )}
        </div>
        <aside className="pa-profile-side">
          <WhyBox why={t('E-10.why.why')} what={t('E-10.why.what')} howLong={t('E-10.why.howLong')} />
        </aside>
      </div>
    </AppSurfaceShell>
  );
}
