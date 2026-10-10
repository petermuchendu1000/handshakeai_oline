import { safeNextPath } from '@pantheons/iam';
import { redirect } from 'next/navigation';
import { currentActor } from '@/server/actor';
import { AuthShell } from '../_components/AuthShell';
import { SetupWizard } from '../_components/SetupWizard';
import { t } from '../_lib/messages';
import { param, type SearchParams } from './shared';

/**
 * S-04 setup: choose method → connect → save recovery codes. The QR, key and codes exist once, in the response
 * to the step that created them (Server Actions through useActionState), never in a URL or a stored page.
 *
 * An account that already has an authenticator is not offered the wizard's first step: Supabase refuses a
 * second TOTP enrolment, so "Set up an authenticator app" was a button that could never finish — it returned
 * an error the person could do nothing with and the page sat on step one.
 *
 * `alreadyEnrolled` is handed to the wizard rather than used to replace it, and the wizard applies it only on
 * step one. It must not short-circuit the later steps: the moment the factor is confirmed this page re-renders
 * with `mfaEnrolled` true, and a guard here would replace step three — the one render in which the recovery
 * codes exist. Losing those silently leaves someone with a factor and no way back in if the device is lost.
 */
export async function MfaSetupPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const next = safeNextPath(param(params, 'next')) ?? '/';
  const resolved = await currentActor();
  if (resolved.status !== 'active') redirect(`/auth?next=${encodeURIComponent('/auth/mfa/setup')}`);
  const required = resolved.view.mfaRequirement === 'required';
  // E-50 is the practitioner app's security page, where a factor can be removed and codes regenerated. The
  // other hosts have no equivalent personal page yet, so they get the honest exit and nothing invented.
  const securityHref = resolved.view.kind === 'practitioner' ? '/settings/security' : null;
  return (
    <AuthShell title={t('S-04.setup.title')} lead={required && resolved.view.kind === 'staff' ? t('S-04.setup.requiredStaff') : t('S-04.setup.body')} wide>
      <SetupWizard
        next={next}
        alreadyEnrolled={resolved.view.mfaEnrolled}
        alreadyOn={{
          title: t('S-04.setup.alreadyOn.title'),
          body: t('S-04.setup.alreadyOn.body'),
          security: t('S-04.setup.alreadyOn.security'),
          securityHref,
          continueLabel: t('S-04.setup.alreadyOn.continue'),
        }}
      />
    </AuthShell>
  );
}
