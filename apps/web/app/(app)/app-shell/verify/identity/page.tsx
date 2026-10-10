import type { Metadata } from 'next';
import { GetVerificationStatus } from '@pantheons/contracts/profile';
import { Banner, Button, Card, PageHeader, StatusChip, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { parameterNumber, runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { requestIdentityReviewAction, startIdentityAction } from '../../_profile/actions';
import { Outcome, ProfileSteps } from '../../_profile/components';
import { t, tDynamic } from '../../_profile/messages';
import { loadProgress } from '../../_profile/server';

/**
 * E-06 Identity verification (11 §2.4, §4.5; blueprint 03). The vendor (Didit, named in config and the subprocessors
 * notice) processes the ID and selfie; we keep only the result, date and the ID's country, and the vendor deletes the
 * images after the published period (C15). Verification is open only once that period is published; otherwise the page
 * shows "not set yet". The desktop card reflects the current status on each load (the Didit webhook advances it).
 */
export const pageId = 'E-06';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-06.header.title') };

const VENDOR = 'Didit';
type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: Params }) {
  const { actor } = await requireActor('/verify/identity');
  const params = await searchParams;
  const [status, progress, retentionDays, maxAttempts] = await Promise.all([
    runQuery(GetVerificationStatus, actor, {}),
    loadProgress(actor),
    parameterNumber('C15.idv_vendor_retention_days', actor.correlationId),
    parameterNumber('profile.idv_max_attempts', actor.correlationId),
  ]);
  const idv = status.ok ? status.value.identity : null;
  const open = retentionDays !== null;
  const when = (iso: string | null) => (iso ? formatDate(iso, { timeZone: actor.timeZone }) : '');
  const title = t('E-06.header.title');
  const state = idv?.status ?? 'not_started';

  return (
    <AppSurfaceShell title={title} currentHref="/settings/profile">
      <div className="pa-profile-layout pa-profile-layout--rail">
        <div className="pa-profile-main">
          <PageHeader title={title} lede={t('E-06.header.facts')} />
          <Outcome params={params} notices={{ phone: t('E-06.phone.body'), review_requested: t('E-06.state.inReview', { date: '—' }) }} />

          <Card title={t('component.whyBox.title')} headingLevel={2}>
            <dl className="pa-profile-why">
              <dt>{t('component.whyBox.why')}</dt>
              <dd>{t('E-06.why.why')}</dd>
              <dt>{t('component.whyBox.what')}</dt>
              <dd>{t('E-06.why.what', { vendor: VENDOR })}</dd>
              <dt>{t('component.whyBox.howLong')}</dt>
              <dd>{open ? t('E-06.why.howLong', { vendor: VENDOR, days: retentionDays }) : t('E-06.why.unset')}</dd>
            </dl>
          </Card>

          {state === 'passed' ? (
            <Card headingLevel={2} title={t('E-06.state.passed', { date: when(idv?.passedAt ?? null) })}>
              <StatusChip tone="standing">{t('component.profileStatus.verified')}</StatusChip>
              <p>{t('E-06.state.reused')}</p>
            </Card>
          ) : state === 'processing' || state === 'started' ? (
            <Banner tone="review" live="polite" title={t(`E-06.state.${state}`)}>{t(`E-06.state.${state}`)}</Banner>
          ) : state === 'in_review' ? (
            <Banner tone="notice" title={t('E-06.state.inReview', { date: when(idv?.manualReview?.dueAt ?? null) })}>
              {idv?.manualReview?.requestedCheckCode ? t('E-06.state.requestedCheck', { check: tDynamic(`E-06.check.${idv.manualReview.requestedCheckCode}`, 'E-06.check.live_video_check') }) : t('E-06.state.referred')}
            </Banner>
          ) : (
            <Card title={t('E-06.need.title')} headingLevel={2}>
              {state === 'failed' && idv ? (
                <Banner tone="restricted" title={t('E-06.state.failed', { reason: idv.failureCode ? tDynamic(`E-06.failure.${idv.failureCode}`, 'E-06.failure.vendor_error') : t('E-06.failure.vendor_error') })}>
                  {maxAttempts ? t('E-06.state.attempt', { n: idv.attemptNo, max: maxAttempts }) : null}
                </Banner>
              ) : null}
              <p>{t('E-06.need.body')}</p>
              {open ? (
                <>
                  <form action={startIdentityAction} className="pa-profile-actions">
                    <Button type="submit" variant="primary">{state === 'failed' ? t('E-06.state.tryAgain') : t('E-06.start')}</Button>
                  </form>
                  <form action={startIdentityAction} className="pa-profile-actions">
                    <input type="hidden" name="handoff" value="qr_shown" />
                    <Button type="submit" variant="secondary">{t('E-06.phone')}</Button>
                  </form>
                  <form action={requestIdentityReviewAction} className="pa-profile-actions">
                    <Button type="submit" variant="tertiary" size="sm">{t('E-06.accessibility.button')}</Button>
                  </form>
                  <p className="pa-profile-muted">{t('E-06.accessibility')}</p>
                </>
              ) : (
                <Banner tone="notice">{t('errors.PROFILE.IDV_UNAVAILABLE')}</Banner>
              )}
            </Card>
          )}
        </div>
        <aside className="pa-profile-side">
          <ProfileSteps progress={progress} current="identity" timeZone={actor.timeZone} />
        </aside>
      </div>
    </AppSurfaceShell>
  );
}
