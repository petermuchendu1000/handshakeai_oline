import { Button } from '@pantheons/ui';
import { requestFacts } from '@/server/request';
import { AuthShell } from '../_components/AuthShell';
import { t } from '../_lib/messages';

/** S-05 "ask your organisation admin" state: signed in, but this host is not open to the account (10 §4.1 step 8). */
export async function NoAccessPage() {
  const req = await requestFacts();
  return (
    <AuthShell title={t('S-05.noAccess.title')} lead={req?.host === 'ops' ? t('S-05.noAccess.ops') : t('S-05.noAccess.labs')}>
      <Button href="/auth" variant="secondary" fullWidth>
        {t('S-05.noAccess.back')}
      </Button>
    </AuthShell>
  );
}
