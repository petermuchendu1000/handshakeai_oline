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
 */
export async function MfaSetupPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const next = safeNextPath(param(params, 'next')) ?? '/';
  const resolved = await currentActor();
  if (resolved.status !== 'active') redirect(`/auth?next=${encodeURIComponent('/auth/mfa/setup')}`);
  const required = resolved.view.mfaRequirement === 'required';
  return (
    <AuthShell title={t('S-04.setup.title')} lead={required && resolved.view.kind === 'staff' ? t('S-04.setup.requiredStaff') : t('S-04.setup.body')} wide>
      <SetupWizard next={next} />
    </AuthShell>
  );
}
