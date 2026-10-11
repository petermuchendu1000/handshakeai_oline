'use server';
/** E-50 Server Actions: one per command (00 §10). Each re-resolves the actor; the RLS owner policy and the
 *  command's own `user_id` check make a forged session id do nothing. */
import { redirect } from 'next/navigation';
import { regenerateRecoveryCodes, removeMfaFactor, reportUnrecognisedSignIn, revokeOtherSessions, revokeSession } from '@pantheons/iam';
import { requireActor } from '@/server/actor';
import { clearSession } from '@/server/auth-cookies';
import { iamRuntime } from '@/server/iam-runtime';

const PATH = '/settings/security';

export async function revokeSessionAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const id = form.get('sessionContextId');
  const result = await revokeSession(iamRuntime(), actor, typeof id === 'string' ? id : '');
  if (result.ok && result.value.wasCurrent) {
    await clearSession();
    redirect('/auth');
  }
  redirect(`${PATH}?notice=${result.ok ? 'signed_out_one' : 'error'}`);
}

export async function revokeOtherSessionsAction(): Promise<void> {
  const { actor, accessToken } = await requireActor(PATH);
  const result = await revokeOtherSessions(iamRuntime(), actor, accessToken);
  redirect(`${PATH}?notice=${result.ok ? `signed_out_others&count=${result.value.revokedCount}` : 'error'}`);
}

/**
 * E-50 "Turn off two-step sign-in". The flow reads the provider's factor list to decide whether this is the
 * last factor, so a policy that requires MFA refuses the removal (`IAM.MFA_REQUIRED_BY_POLICY`) rather than
 * letting someone opt out of a control their role carries.
 */
export async function removeMfaFactorAction(form: FormData): Promise<void> {
  const { actor, accessToken } = await requireActor(PATH);
  const factorId = form.get('factorId');
  if (typeof factorId !== 'string' || factorId === '') redirect(`${PATH}?error=IAM.NOT_FOUND`);
  const result = await removeMfaFactor(iamRuntime(), actor, { accessToken, factorId });
  if (!result.ok) redirect(`${PATH}?error=${result.error.code}`);
  redirect(`${PATH}?notice=mfa_off`);
}

/**
 * E-50 "Was this you?" → No. Every session ends, including this one, so the cookies go and the person lands on
 * sign-in; 25 decides from `iam.unrecognised_sign_in.reported` whether a protective lock belongs on the account.
 */
export async function reportUnrecognisedSignInAction(form: FormData): Promise<void> {
  const { actor, accessToken } = await requireActor(PATH);
  const sessionContextId = form.get('sessionContextId');
  if (typeof sessionContextId !== 'string' || sessionContextId === '') redirect(`${PATH}?error=IAM.NOT_FOUND`);
  const result = await reportUnrecognisedSignIn(iamRuntime(), actor, {
    accessToken,
    sessionContextId,
    removeFactors: form.get('removeFactors') === 'on',
  });
  if (!result.ok) redirect(`${PATH}?error=${result.error.code}`);
  await clearSession();
  redirect('/auth?notice=signed_out_everywhere');
}

/** The ten codes exist only in this answer (`useActionState`): never in a URL, a cookie or a stored page. */
export type CodesState = { readonly step: 'idle'; readonly error?: string } | { readonly step: 'codes'; readonly codes: readonly string[] };

export async function regenerateCodesAction(_previous: CodesState, _form: FormData): Promise<CodesState> {
  const { actor } = await requireActor(PATH);
  const result = await regenerateRecoveryCodes(iamRuntime(), actor);
  return result.ok ? { step: 'codes', codes: result.value.recoveryCodes } : { step: 'idle', error: result.error.code };
}
