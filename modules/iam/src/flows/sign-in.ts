/**
 * Sign in or sign up with one "Continue" (10 §4.1; S-01, S-02, S-03, S-05, S-10).
 *
 *   start      RequestSignIn (throttles, attempt row) → commit → AuthPort.requestEmailOtp
 *   code/link  AuthPort.verify… → TokenVerifier → CompleteSignIn → commit → AuthPort.refresh (claims carry the
 *              actor kind from the custom access-token hook)
 *
 * Results are plain data; the web layer turns them into cookies and redirects. Enumeration safety
 * (`iam.sign_in_enumeration_safe`): `start` behaves the same for new and known addresses; the account is created
 * only by `finish`, after verification (I-10-10).
 */
import { err, fail, kernelError, ok, type Result } from '@pantheons/kernel';
import { CompleteSignIn } from '../commands/complete-sign-in';
import { RequestSignIn } from '../commands/request-sign-in';
import { deviceLabel } from '../domain/device';
import { emailInputSchema, maskEmail, normaliseEmail } from '../domain/email';
import { IAM_ERRORS } from '../domain/errors';
import { LANDING_PATH } from '../domain/hosts';
import { mfaRequirement } from '../domain/mfa-policy';
import { safeNextPath } from '../domain/next-path';
import type { AuthSession, EmailTokenType } from '../domain/ports';
import { GetSignInStatus } from '@pantheons/contracts/iam';
import { anonymousActor, type IamRuntime, type RequestFacts } from './runtime';

export interface StartedSignIn {
  readonly attemptId: string;
  readonly emailMasked: string;
  readonly expiresAt: string;
  /** The normalised address, kept only in the requesting browser's HttpOnly cookie for code entry and resend. */
  readonly email: string;
}

const dependency = () => err(kernelError('iam', 'dependencyUnavailable'));

export async function startSignIn(
  rt: IamRuntime,
  req: RequestFacts,
  form: { email: string; nextPath: string | null; botToken: string | null; browserNonce: string },
): Promise<Result<StartedSignIn>> {
  const parsed = emailInputSchema.safeParse(form.email);
  if (!parsed.success) return fail(IAM_ERRORS.invalidEmail);
  const email = normaliseEmail(parsed.data);
  const [emailSha256, ipSha256, browserNonceSha256] = await Promise.all([
    rt.hasher.hash('email', email),
    rt.hasher.hash('ip', req.ip ?? 'unknown'),
    rt.hasher.hash('nonce', form.browserNonce),
  ]);
  const botCheck = await rt.botCheck.verify(form.botToken, req.ip);
  const requested = await rt.command(RequestSignIn, anonymousActor(req), {
    host: req.host,
    emailSha256,
    emailMasked: maskEmail(email),
    ipSha256,
    browserNonceSha256,
    nextPath: safeNextPath(form.nextPath),
    botCheck,
  });
  if (!requested.ok) return requested;
  // After commit: the provider sends the email through our Send Email Hook (or SMTP where no hook is set).
  const redirectTo = `${req.origin}/api/auth/confirm?attempt=${requested.value.attemptId}`;
  const sent = await rt.auth.requestEmailOtp(email, redirectTo);
  if (!sent.ok) {
    if (sent.failure === 'rate_limited') return fail({ ...IAM_ERRORS.rateLimited, details: { retryAt: null } });
    return dependency();
  }
  return ok({ ...requested.value, email });
}

export type MfaNext = { readonly kind: 'none' } | { readonly kind: 'challenge'; readonly factorId: string } | { readonly kind: 'setup' };

export interface SignedIn {
  readonly session: AuthSession;
  readonly redirectTo: string;
  readonly firstSignIn: boolean;
  readonly mfa: MfaNext;
}

/** Shared tail of every completion: verify the token, CompleteSignIn, refresh, decide the MFA step. */
export async function finishSignIn(
  rt: IamRuntime,
  req: RequestFacts,
  session: AuthSession,
  method: 'email_code' | 'email_link',
  extra: { attemptId: string | null; deviceId: string | null; nextPath: string | null },
): Promise<Result<SignedIn>> {
  const claims = await rt.tokens.verify(session.accessToken);
  if (claims === null || claims.email === null) return dependency();
  const email = normaliseEmail(claims.email);
  const completed = await rt.command(CompleteSignIn, anonymousActor(req), {
    host: req.host,
    userId: claims.userId,
    sessionId: claims.sessionId,
    aal: claims.aal,
    authMethod: method,
    emailNormalised: email,
    emailSha256: await rt.hasher.hash('email', email),
    attemptId: extra.attemptId,
    deviceLabel: deviceLabel(req.userAgent),
    deviceSha256: extra.deviceId ? await rt.hasher.hash('device', extra.deviceId) : null,
  });
  if (!completed.ok) {
    // Refused on this host: do not leave a provider session behind.
    await rt.auth.signOut(session.accessToken, 'local');
    return completed;
  }
  const refreshed = await rt.auth.refresh(session.refreshToken);
  const live = refreshed.ok ? refreshed.value : session;
  const factors = await rt.auth.listFactors(live.accessToken);
  const verified = factors.ok ? factors.value.find((f) => f.type === 'totp' && f.status === 'verified') : undefined;
  const required = mfaRequirement({ actorKind: completed.value.actorKind }).requirement === 'required';
  const mfa: MfaNext =
    verified && claims.aal === 'aal1' ? { kind: 'challenge', factorId: verified.id } : !verified && required ? { kind: 'setup' } : { kind: 'none' };
  const next = safeNextPath(extra.nextPath);
  return ok({ session: live, redirectTo: next ?? LANDING_PATH[req.host], firstSignIn: completed.value.firstSignIn, mfa });
}

/** S-02: the 6-digit code typed in the browser that asked for it. */
export async function completeWithCode(
  rt: IamRuntime,
  req: RequestFacts,
  input: { email: string; code: string; attemptId: string | null; deviceId: string | null; nextPath: string | null },
): Promise<Result<SignedIn>> {
  const code = input.code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) return fail(IAM_ERRORS.codeInvalid);
  const verified = await rt.auth.verifyEmailCode(input.email, code);
  if (!verified.ok) return verified.failure === 'unavailable' ? dependency() : fail(verified.failure === 'rate_limited' ? IAM_ERRORS.rateLimited : IAM_ERRORS.codeInvalid);
  return finishSignIn(rt, req, verified.value, 'email_code', input);
}

export type LinkOutcome =
  | { readonly kind: 'signed_in'; readonly signedIn: SignedIn }
  | { readonly kind: 'other_browser' }
  | { readonly kind: 'expired' | 'used' | 'invalid' };

/**
 * The link from the email (`/api/auth/confirm`). The link is accepted only in the browser that asked for it (nonce
 * cookie). Opened anywhere else (a phone, a corporate mail scanner), the token is NOT consumed: the person enters
 * the code in their original browser instead (10 §2.2 `completed_elsewhere`, session-fixation guard; S-02).
 */
export async function completeWithLink(
  rt: IamRuntime,
  req: RequestFacts,
  input: { attemptId: string | null; browserNonce: string | null; tokenHash: string | null; type: string | null; deviceId: string | null },
): Promise<Result<LinkOutcome>> {
  const type = input.type as EmailTokenType | null;
  if (!input.tokenHash || !type || !['signup', 'magiclink', 'email', 'invite'].includes(type)) return ok({ kind: 'invalid' });
  if (!input.attemptId || !input.browserNonce) return ok({ kind: 'other_browser' });
  const status = await rt.query(GetSignInStatus, anonymousActor(req), {
    attemptId: input.attemptId,
    browserNonceSha256: await rt.hasher.hash('nonce', input.browserNonce),
  });
  if (!status.ok) return status;
  if (status.value === null) return ok({ kind: 'other_browser' });
  if (status.value.status === 'expired') return ok({ kind: 'expired' });
  if (status.value.status === 'completed') return ok({ kind: 'used' });
  const verified = await rt.auth.verifyTokenHash(input.tokenHash, type);
  if (!verified.ok) return verified.failure === 'unavailable' ? dependency() : ok({ kind: 'expired' });
  const signedIn = await finishSignIn(rt, req, verified.value, 'email_link', { attemptId: input.attemptId, deviceId: input.deviceId, nextPath: status.value.nextPath });
  return signedIn.ok ? ok({ kind: 'signed_in', signedIn: signedIn.value }) : signedIn;
}

/** Turns a refused completion into the page state it needs (S-05 for hosts the person has no access to). */
export function isHostRefusal(result: Result<unknown>): boolean {
  return !result.ok && result.error.code === IAM_ERRORS.hostNotAllowed.code;
}

