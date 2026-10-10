/**
 * Shared pieces of module 11's practitioner pages (Server Components, no client JavaScript): the "Why we ask, what we
 * keep, for how long" box (C15), the step rail (E §0.2; unpaid, effort on every row, C1), the outcome banner for
 * `?notice=` / `?error=` and the credential status chip (E-07 vocabulary).
 */
import type { ReactNode } from 'react';
import { Banner, Card, StatusChip, Stepper, formatDate, type Step } from '@pantheons/ui';
import { errorText, t, tDynamic } from './messages';
import type { Progress, StepKey } from './server';
import './profile.css';

export function WhyBox({ why, what, howLong }: { why: ReactNode; what: ReactNode; howLong: ReactNode }) {
  return (
    <Card variant="sunk" title={t('component.whyBox.title')} headingLevel={2}>
      <dl className="pa-profile-why">
        <dt>{t('component.whyBox.why')}</dt>
        <dd>{why}</dd>
        <dt>{t('component.whyBox.what')}</dt>
        <dd>{what}</dd>
        <dt>{t('component.whyBox.howLong')}</dt>
        <dd>{howLong}</dd>
      </dl>
    </Card>
  );
}

const STEPS: readonly { key: StepKey; href: string }[] = [
  { key: 'profile', href: '/onboarding/profile' },
  { key: 'credentials', href: '/onboarding/credentials' },
  { key: 'availability', href: '/onboarding/availability' },
  { key: 'identity', href: '/verify/identity' },
  { key: 'workAuthorisation', href: '/verify/work-authorisation' },
];

export function ProfileSteps({ progress, current, timeZone }: { progress: Progress; current: StepKey; timeZone: string }) {
  const steps: Step[] = STEPS.map(({ key, href }) => {
    const at = progress.doneAt[key];
    return {
      id: key,
      name: t(`component.profileWizard.step.${key}`),
      status: progress.states[key],
      required: true,
      effort: t(`component.profileWizard.effort.${key}`),
      pay: { paid: false, label: t('component.profileWizard.unpaid') },
      ...(at ? { reuse: t('component.profileWizard.doneOn', { date: formatDate(at, { timeZone }) }) } : {}),
      href,
      current: key === current,
    };
  });
  const done = steps.filter((s) => s.status === 'done').length;
  return (
    <div className="pa-profile-steps">
      <Stepper steps={steps} title={t('component.profileWizard.title')} headingLevel={2} label={t('component.profileWizard.label')} summary={t('component.profileWizard.summary', { done, total: steps.length })} />
    </div>
  );
}

type Params = Readonly<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined): string | null => (typeof v === 'string' ? v : null);

/** `?error=CODE&ref=…` → the error banner; `?notice=saved` → the saved banner; anything else renders nothing. */
export function Outcome({ params, notices = {} }: { params: Params; notices?: Readonly<Record<string, string>> }) {
  const error = one(params['error']);
  if (error) {
    return (
      <Banner tone="restricted" title={t('component.profileError.title')} live="assertive">
        {errorText(error, one(params['ref']))}
      </Banner>
    );
  }
  const notice = one(params['notice']);
  if (!notice) return null;
  return (
    <Banner tone="standing" live="polite">
      {notices[notice] ?? t('component.profileForm.saved')}
    </Banner>
  );
}

export const CREDENTIAL_TONE = {
  submitted: 'neutral',
  checking: 'review',
  needs_attention: 'notice',
  verified: 'standing',
  unverifiable: 'restricted',
  expired: 'notice',
  withdrawn: 'neutral',
} as const;

const STATUS_KEY = {
  submitted: 'not_yet_checked',
  checking: 'checking',
  needs_attention: 'needs_attention',
  verified: 'verified',
  unverifiable: 'could_not_verify',
  expired: 'expired',
  withdrawn: 'withdrawn',
} as const;

export function CredentialStatus({ status }: { status: keyof typeof STATUS_KEY }) {
  return <StatusChip tone={CREDENTIAL_TONE[status]}>{t(`component.profileStatus.${STATUS_KEY[status]}`)}</StatusChip>;
}

export function methodLabel(method: string | null): string {
  return method ? tDynamic(`component.profileMethod.${method}`, 'component.profileForm.notSet') : t('component.profileForm.notSet');
}
