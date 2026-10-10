/**
 * The E-09 phone flow (10 §4.9): everything around the two commands that is not one transaction — normalising
 * and hashing the number and the code, and sending the code **after** the commit (00 §10: no provider call
 * inside a transaction).
 *
 * Two rules this file exists to keep:
 *   · the command never sees the 6-digit code, only its keyed hash (I-10-13);
 *   · a phone is a contact point, never an authentication factor (I-10-11) — nothing here touches a session,
 *     an assurance level or a factor.
 *
 * Until an SMS provider is contracted the runtime has no `sms` port and the flow answers
 * `IAM.PHONE_VERIFICATION_NOT_AVAILABLE`, which E-09 renders as the honest "not available yet" state.
 */
import { fail, ok, type ActorContext, type Result } from '@pantheons/kernel';
import { AddContactPoint } from '../commands/add-contact-point';
import { CountContactCodeAttempt, VerifyContactPoint } from '../commands/verify-contact-point';
import { RemoveContactPoint } from '../commands/remove-contact-point';
import { IAM_ERRORS } from '../domain/errors';
import { emailInputSchema, normaliseEmail } from '../domain/email';
import { canonicalPhoneCode, generatePhoneCode, maskPhone, normalisePhone, phoneCodeSchema, phoneInputSchema, type PhoneChannel } from '../domain/phone';
import type { IamRuntime } from './runtime';

export interface PhoneCodeSent {
  readonly contactPointId: string;
  readonly challengeId: string;
  readonly numberMasked: string;
  readonly expiresInSeconds: number;
}

/**
 * E-09 "Send code". `consentSecurityMessages` is consent 1 (needed before the number may be used for account
 * recovery) and `consentAlerts` is consent 2 (briefs and offers); they are separate choices, never one tick.
 */
export async function sendPhoneCode(
  rt: IamRuntime,
  actor: ActorContext,
  form: {
    readonly phone: string;
    readonly channel: PhoneChannel;
    readonly consentSecurityMessages: boolean;
    readonly consentAlerts: boolean;
    readonly botToken?: string | null;
  },
): Promise<Result<PhoneCodeSent>> {
  const sms = rt.sms;
  // Fail closed and say so: the step is not available, rather than a code that never arrives.
  if (sms === undefined) return fail(IAM_ERRORS.phoneNotAvailable);

  const parsed = phoneInputSchema.safeParse(form.phone);
  if (!parsed.success) return fail(IAM_ERRORS.invalidPhone);
  const phone = normalisePhone(parsed.data);

  // Turnstile guards E-09 as it guards S-01; `unavailable` falls through to the normal throttles (10 §8).
  if (form.botToken !== undefined) {
    const check = await rt.botCheck.verify(form.botToken, null);
    if (check === 'failed') return fail(IAM_ERRORS.rateLimited);
  }

  const code = generatePhoneCode(() => rt.random.bytes(4).reduce((acc, byte) => acc * 256 + byte, 0) / 4_294_967_296);
  const [valueSha256, codeSha256] = await Promise.all([rt.hasher.hash('phone', phone), rt.hasher.hash('contact_code', code)]);

  const added = await rt.command(AddContactPoint, actor, {
    kind: 'phone',
    valueNormalised: phone,
    valueSha256,
    codeSha256,
    phoneChannel: form.channel,
    consentSecurityMessages: form.consentSecurityMessages,
    consentAlerts: form.consentAlerts,
    // VoIP detection is the provider's, and the deferred provider has none yet: unknown, not "accepted".
    isVoip: null,
  });
  if (!added.ok) return added;

  // After the commit: a failed send leaves a live challenge the person can ask to resend (S-03 shape).
  const sent = await sms.sendVerificationCode(phone, form.channel, code, actor.locale);
  if (!sent.ok) return fail({ ...IAM_ERRORS.phoneNotAvailable, details: { reason: sent.failure } });

  return ok({
    contactPointId: added.value.contactPointId,
    challengeId: added.value.challengeId,
    numberMasked: maskPhone(phone),
    expiresInSeconds: added.value.expiresInSeconds,
  });
}

/**
 * E-09 "Verify". A wrong code is counted in its own transaction, because the refusal rolls the verification
 * transaction back (37 §2) and an uncounted attempt would make the five-try limit unenforceable.
 */
export async function verifyPhoneCode(
  rt: IamRuntime,
  actor: ActorContext,
  form: { readonly contactPointId: string; readonly code: string },
): Promise<Result<{ readonly contactPointId: string }>> {
  const parsed = phoneCodeSchema.safeParse(canonicalPhoneCode(form.code));
  if (!parsed.success) return fail(IAM_ERRORS.codeInvalid);
  const codeSha256 = await rt.hasher.hash('contact_code', parsed.data);
  const verified = await rt.command(VerifyContactPoint, actor, { contactPointId: form.contactPointId, codeSha256 });
  if (!verified.ok) {
    if (verified.error.code === IAM_ERRORS.codeInvalid.code) {
      await rt.command(CountContactCodeAttempt, actor, { contactPointId: form.contactPointId });
    }
    return verified;
  }
  return ok({ contactPointId: verified.value.contactPointId });
}

/** E-50 "Remove". The last verified email is never removable (`IAM.LAST_EMAIL`). */
export async function removeContactPoint(rt: IamRuntime, actor: ActorContext, contactPointId: string): Promise<Result<{ readonly contactPointId: string }>> {
  return rt.command(RemoveContactPoint, actor, { contactPointId });
}

/**
 * E-50 "Add another email". The address is normalised and hashed here; Supabase Auth owns email codes, so the
 * verification itself goes through the sign-in path rather than a challenge row (10 §2.2
 * `contact_point_challenges`: "Email codes are issued by Supabase Auth and never stored here").
 */
export async function normaliseEmailForContactPoint(value: string): Promise<Result<{ readonly email: string }>> {
  const parsed = emailInputSchema.safeParse(value);
  if (!parsed.success) return fail(IAM_ERRORS.invalidEmail);
  return ok({ email: normaliseEmail(parsed.data) });
}
