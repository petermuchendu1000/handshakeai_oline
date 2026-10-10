'use server';
/**
 * Module 10's app-shell Server Actions (E-09, E-51, E-55): read facts → one flow or command → redirect, so
 * every form works with JavaScript off (37 §10). Each re-resolves the actor; the RLS owner policy and each
 * command's own `user_id` check make a forged id do nothing.
 *
 * Errors travel as `?error=<CODE>` and are rendered from the catalogue; nothing personal goes in a URL.
 */
import { redirect } from 'next/navigation';
import {
  CancelAccountDeletion,
  RequestDataExport,
  ScheduleAccountDeletion,
  removeContactPoint,
  sendPhoneCode,
  verifyPhoneCode,
} from '@pantheons/iam';

import { requireActor } from '@/server/actor';
import { runCommand } from '@/server/composition';
import { iamRuntime } from '@/server/iam-runtime';

const PHONE_PATH = '/verify/phone';
const DELETE_PATH = '/settings/delete';

const text = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};
const checked = (form: FormData, name: string): boolean => form.get(name) === 'on' || form.get(name) === 'true';

export async function sendPhoneCodeAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PHONE_PATH);
  const channel = text(form, 'channel') === 'whatsapp' ? 'whatsapp' : 'sms';
  const result = await sendPhoneCode(iamRuntime(), actor, {
    phone: text(form, 'phone'),
    channel,
    consentSecurityMessages: checked(form, 'consentSecurityMessages'),
    consentAlerts: checked(form, 'consentAlerts'),
    botToken: text(form, 'cf-turnstile-response') || null,
  });
  if (!result.ok) redirect(`${PHONE_PATH}?error=${encodeURIComponent(result.error.code)}`);
  redirect(`${PHONE_PATH}?sent=${result.value.contactPointId}`);
}

export async function verifyPhoneCodeAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PHONE_PATH);
  const contactPointId = text(form, 'contactPointId');
  const result = await verifyPhoneCode(iamRuntime(), actor, { contactPointId, code: text(form, 'code') });
  if (!result.ok) redirect(`${PHONE_PATH}?sent=${contactPointId}&error=${encodeURIComponent(result.error.code)}`);
  redirect(`${PHONE_PATH}?notice=verified`);
}

export async function removeContactPointAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PHONE_PATH);
  const result = await removeContactPoint(iamRuntime(), actor, text(form, 'contactPointId'));
  if (!result.ok) redirect(`${PHONE_PATH}?error=${encodeURIComponent(result.error.code)}`);
  redirect(`${PHONE_PATH}?notice=removed`);
}

export async function scheduleAccountDeletionAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(DELETE_PATH);
  // The reason is optional and never delays the deletion (E-51); an unknown value is simply not recorded.
  const reasons = ['not_enough_work', 'pay', 'found_other_work', 'privacy', 'experience', 'other'] as const;
  const reasonChoice = reasons.find((r) => r === text(form, 'reasonChoice')) ?? null;
  const reasonText = text(form, 'reasonText');
  const result = await runCommand(ScheduleAccountDeletion, actor, {
    confirmText: text(form, 'confirmText'),
    reasonChoice,
    reasonText: reasonText === '' ? null : reasonText,
  });
  if (!result.ok) redirect(`${DELETE_PATH}?error=${encodeURIComponent(result.error.code)}`);
  redirect(`${DELETE_PATH}?notice=${(result.value as { status: 'blocked' | 'scheduled' }).status}`);
}

export async function cancelAccountDeletionAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(DELETE_PATH);
  const result = await runCommand(CancelAccountDeletion, actor, { closureId: text(form, 'closureId') });
  if (!result.ok) redirect(`${DELETE_PATH}?error=${encodeURIComponent(result.error.code)}`);
  redirect(`${DELETE_PATH}?notice=cancelled`);
}

export async function requestDataExportAction(): Promise<void> {
  const { actor } = await requireActor('/settings/privacy');
  const result = await runCommand(RequestDataExport, actor, {});
  if (!result.ok) redirect(`/settings/privacy?error=${encodeURIComponent(result.error.code)}`);
  redirect('/settings/privacy?notice=export_requested');
}
