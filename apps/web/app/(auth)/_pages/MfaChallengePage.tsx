import { safeNextPath } from '@pantheons/iam';
import { Button, Field, Input } from '@pantheons/ui';
import { challengeAction } from '../_actions';
import { AuthShell } from '../_components/AuthShell';
import { t } from '../_lib/messages';
import { ErrorNotice, param, type SearchParams } from './shared';

/** S-04 challenge: the code from the enrolled authenticator app raises this session to aal2. */
export async function MfaChallengePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const next = safeNextPath(param(params, 'next'));
  return (
    <AuthShell title={t('S-04.challenge.title')} lead={t('S-04.challenge.body')}>
      <ErrorNotice code={param(params, 'error')} retryAt={null} refCode={param(params, 'ref')} />
      <form className="pa-auth__form" action={challengeAction}>
        {next ? <input type="hidden" name="next" value={next} /> : null}
        <Field label={t('S-04.challenge.codeLabel')} required>
          <Input name="code" className="pa-auth__code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} />
        </Field>
        <Button type="submit" variant="primary" fullWidth>
          {t('S-04.challenge.submit')}
        </Button>
      </form>
      <p className="pa-auth__consent">{t('S-04.challenge.lost')}</p>
    </AuthShell>
  );
}
