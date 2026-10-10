import { safeNextPath } from '@pantheons/iam';
import { Banner, Button } from '@pantheons/ui';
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
 * An account that already has an authenticator does not see the wizard. Supabase refuses a second TOTP
 * enrolment, so "Set up an authenticator app" was a button that could never finish: it returned an error the
 * person could do nothing with, and the page sat on step one. Offering an action we cannot complete is worse
 * than offering none, so the page now says the thing is already on and points at where it can be changed.
 */
export async function MfaSetupPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const next = safeNextPath(param(params, 'next')) ?? '/';
  const resolved = await currentActor();
  if (resolved.status !== 'active') redirect(`/auth?next=${encodeURIComponent('/auth/mfa/setup')}`);
  const required = resolved.view.mfaRequirement === 'required';

  if (resolved.view.mfaEnrolled) {
    // E-50 is the practitioner app's security page, where a factor can be removed and codes regenerated.
    // The other hosts have no equivalent personal page yet, so they get the honest exit and nothing invented.
    const securityHref = resolved.view.kind === 'practitioner' ? '/settings/security' : null;
    return (
      <AuthShell title={t('S-04.setup.title')} lead={t('S-04.setup.alreadyOn.title')} wide>
        <Banner tone="standing" title={t('S-04.setup.alreadyOn.title')}>
          {t('S-04.setup.alreadyOn.body')}
        </Banner>
        {securityHref === null ? null : (
          <Button href={securityHref} variant="secondary" fullWidth>
            {t('S-04.setup.alreadyOn.security')}
          </Button>
        )}
        <Button href={next} variant="primary" fullWidth>
          {t('S-04.setup.alreadyOn.continue')}
        </Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell title={t('S-04.setup.title')} lead={required && resolved.view.kind === 'staff' ? t('S-04.setup.requiredStaff') : t('S-04.setup.body')} wide>
      <SetupWizard next={next} />
    </AuthShell>
  );
}
