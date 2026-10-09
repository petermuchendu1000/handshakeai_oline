'use server';
/** E-50 Server Actions: one per command (00 §10). Each re-resolves the actor; the RLS owner policy and the
 *  command's own `user_id` check make a forged session id do nothing. */
import { redirect } from 'next/navigation';
import { revokeOtherSessions, revokeSession } from '@pantheons/iam';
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
