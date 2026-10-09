import { anonymousActor, GetGatedRouteContext, safeNextPath } from '@pantheons/iam';
import { Button, Field, Input } from '@pantheons/ui';
import { runQuery } from '@/server/composition';
import { requestFacts } from '@/server/request';
import { startSignInAction } from '../_actions';
import { AuthShell } from '../_components/AuthShell';
import { t, tDynamic } from '../_lib/messages';
import { ErrorNotice, param, type SearchParams } from './shared';

/**
 * S-01 Sign in / sign up (single entry), and S-05 when `next` names a gated route: the context tab comes from
 * `iam.GetGatedRouteContext`. One "Continue": the server decides new or returning, and the response is the
 * same either way (I-10-09). Plain form POST; works without JavaScript.
 */
export async function SignInPage({ searchParams, variant = 'sign-in' }: { searchParams: SearchParams; variant?: 'sign-in' | 'session-expired' }) {
  const params = await searchParams;
  const req = await requestFacts();
  const next = safeNextPath(param(params, 'next'));
  const context = req && next ? await runQuery(GetGatedRouteContext, anonymousActor(req), { nextPath: next }) : null;
  const contextKey = context?.ok ? context.value.contextKey : null;
  const host = req?.host ?? 'app';
  const expired = variant === 'session-expired';
  return (
    <AuthShell
      title={expired ? t('S-10.header.title') : t('S-01.header.title')}
      lead={expired ? t('S-10.body') : host === 'labs' ? t('S-01.labs.subtitle') : host === 'ops' ? t('S-01.ops.subtitle') : t('S-01.header.subtitle')}
      context={contextKey && !expired ? tDynamic(contextKey) : null}
    >
      <ErrorNotice code={param(params, 'error')} retryAt={param(params, 'retry_at')} refCode={param(params, 'ref')} />
      <form className="pa-auth__form" action={startSignInAction} noValidate={false}>
        {next ? <input type="hidden" name="next" value={next} /> : null}
        <Field label={t('S-01.form.emailLabel')} required>
          <Input name="email" type="email" autoComplete="email" inputMode="email" maxLength={320} />
        </Field>
        <Button type="submit" variant="primary" fullWidth>
          {t('S-01.form.submit')}
        </Button>
      </form>
      {expired ? <p className="pa-auth__consent">{t('S-10.why')}</p> : <p className="pa-auth__consent">{t('S-01.consent')}</p>}
    </AuthShell>
  );
}
