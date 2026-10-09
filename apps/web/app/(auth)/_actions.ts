'use server';
/**
 * Server Actions for S-01–S-04 and S-10 (00 §10: one action per command or flow step; `<form action>` so every
 * form posts without JavaScript). Each action: read request facts and cookies → call one IAM flow → write cookies
 * → redirect (post/redirect/get). Errors travel as `?error=<CODE>` plus non-personal details (an absolute retry
 * time, an ERR- reference); never the email address.
 */
import { redirect } from 'next/navigation';
import { completeTotpChallenge, completeWithCode, confirmTotpSetup, isHostRefusal, safeNextPath, startSignIn, startTotpSetup, type SignedIn } from '@pantheons/iam';
import type { AppError } from '@pantheons/kernel';
import { currentActor } from '@/server/actor';
import {
  clearPendingSignIn,
  ensureDeviceId,
  randomToken,
  readAuthCookies,
  writeMfaFactor,
  writePendingSignIn,
  writeSession,
} from '@/server/auth-cookies';
import { errorReference } from '@/server/composition';
import { iamRuntime } from '@/server/iam-runtime';
import { requestFacts } from '@/server/request';

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

async function errorQuery(error: AppError, correlationId: string, pageId: string, next: string | null): Promise<string> {
  const params = new URLSearchParams({ error: error.code });
  const retryAt = error.details?.['retryAt'];
  if (typeof retryAt === 'string') params.set('retry_at', retryAt);
  if (error.category === 'internal' || error.category === 'dependency') params.set('ref', await errorReference(error, correlationId, pageId));
  if (next) params.set('next', next);
  return params.toString();
}

/** Where a completed sign-in goes next: the S-04 step if MFA is due, else `next` or the host's landing page. */
async function afterSignIn(signedIn: SignedIn): Promise<never> {
  await writeSession(signedIn.session);
  await clearPendingSignIn();
  const next = encodeURIComponent(signedIn.redirectTo);
  if (signedIn.mfa.kind === 'challenge') {
    await writeMfaFactor(signedIn.mfa.factorId);
    redirect(`/auth/mfa?next=${next}`);
  }
  if (signedIn.mfa.kind === 'setup') redirect(`/auth/mfa/setup?next=${next}`);
  redirect(signedIn.redirectTo);
}

/** S-01 / S-05 / S-10 "Continue": RequestSignIn, then S-02. */
export async function startSignInAction(form: FormData): Promise<void> {
  const req = await requestFacts();
  if (req === null) redirect('/');
  const next = safeNextPath(text(form, 'next'));
  const nonce = randomToken();
  const started = await startSignIn(iamRuntime(), req, { email: text(form, 'email'), nextPath: next, botToken: text(form, 'cf-turnstile-response') || null, browserNonce: nonce });
  if (!started.ok) redirect(`/auth?${await errorQuery(started.error, req.correlationId, 'S-01', next)}`);
  await writePendingSignIn(started.value.attemptId, nonce, started.value.email);
  redirect('/auth/check-email');
}

/** S-02 / S-03 "Send a new link and code" to the address kept in this browser (no retyping). */
export async function resendAction(): Promise<void> {
  const req = await requestFacts();
  if (req === null) redirect('/');
  const cookies = await readAuthCookies();
  if (!cookies.signInEmail) redirect('/auth');
  const nonce = randomToken();
  const started = await startSignIn(iamRuntime(), req, { email: cookies.signInEmail, nextPath: null, botToken: null, browserNonce: nonce });
  if (!started.ok) redirect(`/auth/check-email?${await errorQuery(started.error, req.correlationId, 'S-02', null)}`);
  await writePendingSignIn(started.value.attemptId, nonce, started.value.email);
  redirect('/auth/check-email?notice=resent');
}

/** S-02 code entry. */
export async function completeCodeAction(form: FormData): Promise<void> {
  const req = await requestFacts();
  if (req === null) redirect('/');
  const cookies = await readAuthCookies();
  if (!cookies.signInEmail) redirect('/auth');
  const deviceId = await ensureDeviceId();
  const signedIn = await completeWithCode(iamRuntime(), req, {
    email: cookies.signInEmail,
    code: text(form, 'code'),
    attemptId: cookies.attemptId,
    deviceId,
    nextPath: safeNextPath(text(form, 'next')),
  });
  if (!signedIn.ok) {
    if (isHostRefusal(signedIn)) redirect('/auth/no-access');
    redirect(`/auth/check-email?${await errorQuery(signedIn.error, req.correlationId, 'S-02', null)}`);
  }
  await afterSignIn(signedIn.value);
}

/** S-04 challenge with an enrolled authenticator app. */
export async function challengeAction(form: FormData): Promise<void> {
  const req = await requestFacts();
  if (req === null) redirect('/');
  const cookies = await readAuthCookies();
  const next = safeNextPath(text(form, 'next'));
  if (!cookies.accessToken || !cookies.mfaFactorId) redirect(`/auth?next=${encodeURIComponent(next ?? '')}`);
  const signedIn = await completeTotpChallenge(iamRuntime(), req, { accessToken: cookies.accessToken, factorId: cookies.mfaFactorId, code: text(form, 'code'), nextPath: next });
  if (!signedIn.ok) redirect(`/auth/mfa?${await errorQuery(signedIn.error, req.correlationId, 'S-04', next)}`);
  await writeMfaFactor(null);
  await afterSignIn(signedIn.value);
}

export type SetupState =
  | { readonly step: 'start'; readonly error?: string }
  | { readonly step: 'connect'; readonly factorId: string; readonly secret: string; readonly uri: string; readonly qrCode: string; readonly error?: string }
  | { readonly step: 'codes'; readonly codes: readonly string[]; readonly next: string };

/** S-04 setup (useActionState): one action, dispatched by the submitted step. */
export async function setupAction(previous: SetupState, form: FormData): Promise<SetupState> {
  return text(form, 'op') === 'confirm' ? confirmSetup(previous, form) : beginSetup();
}

/** Step 2: create the TOTP factor and show the QR and key once. */
async function beginSetup(): Promise<SetupState> {
  const cookies = await readAuthCookies();
  if (!cookies.accessToken) redirect('/auth');
  const enrolment = await startTotpSetup(iamRuntime(), cookies.accessToken);
  if (!enrolment.ok) return { step: 'start', error: enrolment.error.code };
  await writeMfaFactor(enrolment.value.factorId);
  return { step: 'connect', ...enrolment.value };
}

/** Step 3: verify the first code, store recovery-code hashes, show the codes once. */
async function confirmSetup(previous: SetupState, form: FormData): Promise<SetupState> {
  if (previous.step !== 'connect') return previous;
  const resolved = await currentActor();
  const cookies = await readAuthCookies();
  if (resolved.status !== 'active' || !cookies.accessToken) redirect('/auth');
  const confirmed = await confirmTotpSetup(iamRuntime(), resolved.actor, { accessToken: cookies.accessToken, factorId: previous.factorId, code: text(form, 'code') });
  if (!confirmed.ok) return { ...previous, error: confirmed.error.code };
  await writeSession(confirmed.value.session);
  await writeMfaFactor(null);
  return { step: 'codes', codes: confirmed.value.recoveryCodes, next: safeNextPath(text(form, 'next')) ?? '/' };
}
