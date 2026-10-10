'use server';
/**
 * E-49 Server Actions (24 §4.10; C15). Post/redirect/get so the forms work without JavaScript (37 §10).
 *
 * A privacy request is tracked with a statutory clock from the moment it is received, so the action never
 * pre-judges the outcome: it opens the request and redirects to the list, where the request shows its reference,
 * its status and the date a response is due.
 */
import { redirect } from 'next/navigation';
import { OpenPrivacyRequest, WithdrawPrivacyRequest } from '@pantheons/support';
import type { ActorContext, AppError, Result } from '@pantheons/kernel';
import { requireActor } from '@/server/actor';
import { errorReference, runCommand } from '@/server/composition';

const PATH = '/settings/privacy';
const TYPES = ['access', 'correct', 'restrict', 'object', 'erase'] as const;
type RequestType = (typeof TYPES)[number];

const str = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
};

function back(params: Readonly<Record<string, string>>): string {
  const query = new URLSearchParams(params).toString();
  return query ? `${PATH}?${query}` : PATH;
}

async function finish(result: Result<unknown>, actor: ActorContext, params: Readonly<Record<string, string>>): Promise<never> {
  if (result.ok) redirect(back(params));
  const error = (result as { error: AppError }).error;
  redirect(back({ error: error.code, eref: await errorReference(error, actor.correlationId, 'E-49') }));
}

export async function openPrivacyRequestAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const type = str(form, 'requestType');
  if (!(TYPES as readonly string[]).includes(type)) redirect(back({ error: 'SUPPORT.REQUEST_TYPE_INVALID' }));
  const description = str(form, 'description');
  const result = await runCommand(OpenPrivacyRequest, actor, {
    requestType: type as RequestType,
    requesterKind: actor.kind === 'lab_member' ? 'lab_member' : 'practitioner',
    ...(description === '' ? {} : { description }),
    dataCategories: form.getAll('dataCategories').filter((v): v is string => typeof v === 'string'),
  });
  if (result.ok) redirect(back({ notice: 'submitted', ref: result.value.ref, due: result.value.dueAt }));
  await finish(result, actor, {});
}

export async function withdrawPrivacyRequestAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const result = await runCommand(WithdrawPrivacyRequest, actor, { privacyRequestId: str(form, 'privacyRequestId') });
  await finish(result, actor, { notice: 'withdrawn' });
}
