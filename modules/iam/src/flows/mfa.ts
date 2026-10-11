/**
 * MFA enrolment and challenge (10 §4.2; S-04, E-50). TOTP only at MVP (35 R-084), no SMS factor (D-12).
 *   setup:     AuthPort.enrollTotp → person scans → AuthPort.verifyTotp (session becomes aal2) →
 *              ten recovery codes generated and hashed here → EnrollMfaFactor stores the hashes, emits the event.
 *   challenge: AuthPort.verifyTotp → CompleteSignIn again for the same session, which raises its aal.
 */
import { err, fail, kernelError, ok, type ActorContext, type Result } from '@pantheons/kernel';
import { EnrollMfaFactor } from '../commands/enroll-mfa-factor';
import { CountRecoveryCodeAttempt, RegenerateRecoveryCodes, RemoveMfaFactor, UseRecoveryCode } from '../commands/mfa';
import { ReportUnrecognisedSignIn } from '../commands/report-unrecognised-sign-in';
import { IAM_ERRORS } from '../domain/errors';
import type { AuthSession, TotpEnrolment } from '../domain/ports';
import { canonicalRecoveryCode, generateRecoveryCodes } from '../domain/recovery-codes';
import { finishSignIn, type SignedIn } from './sign-in';
import type { IamRuntime, RequestFacts } from './runtime';

const dependency = () => err(kernelError('iam', 'dependencyUnavailable'));

export async function startTotpSetup(rt: IamRuntime, accessToken: string): Promise<Result<TotpEnrolment>> {
  const enrolled = await rt.auth.enrollTotp(accessToken);
  return enrolled.ok ? ok(enrolled.value) : dependency();
}

export async function confirmTotpSetup(
  rt: IamRuntime,
  actor: ActorContext,
  input: { accessToken: string; factorId: string; code: string },
): Promise<Result<{ session: AuthSession; recoveryCodes: string[] }>> {
  if (!/^\d{6}$/.test(input.code.replace(/\s/g, ''))) return fail(IAM_ERRORS.codeInvalid);
  const verified = await rt.auth.verifyTotp(input.accessToken, input.factorId, input.code.replace(/\s/g, ''));
  if (!verified.ok) return verified.failure === 'unavailable' ? dependency() : fail(IAM_ERRORS.codeInvalid);
  const claims = await rt.tokens.verify(verified.value.accessToken);
  if (claims === null) return dependency();
  const codes = generateRecoveryCodes(rt.random);
  const hashes = await Promise.all(codes.map((c) => rt.hasher.hash('recovery_code', canonicalRecoveryCode(c) ?? c)));
  const enrolled = await rt.command(EnrollMfaFactor, { ...actor, sessionId: claims.sessionId }, { factorId: input.factorId, sessionAal: claims.aal, recoveryCodeSha256s: hashes });
  if (!enrolled.ok) return enrolled;
  return ok({ session: verified.value, recoveryCodes: codes });
}

export async function completeTotpChallenge(
  rt: IamRuntime,
  req: RequestFacts,
  input: { accessToken: string; factorId: string; code: string; nextPath: string | null },
): Promise<Result<SignedIn>> {
  if (!/^\d{6}$/.test(input.code.replace(/\s/g, ''))) return fail(IAM_ERRORS.codeInvalid);
  const verified = await rt.auth.verifyTotp(input.accessToken, input.factorId, input.code.replace(/\s/g, ''));
  if (!verified.ok) return verified.failure === 'unavailable' ? dependency() : fail(IAM_ERRORS.codeInvalid);
  return finishSignIn(rt, req, verified.value, 'email_code', { attemptId: null, deviceId: null, nextPath: input.nextPath });
}

/**
 * E-50 "Turn off two-step sign-in". The provider's factor list decides whether this is the last factor — the
 * database holds no factor rows — and the deletion itself is the after-commit step (00 §10): the command has
 * already lowered the session to `aal1` and superseded the recovery codes, so a failed provider call leaves an
 * account that is *less* trusted than before, never more.
 */
export async function removeMfaFactor(
  rt: IamRuntime,
  actor: ActorContext,
  input: { readonly accessToken: string; readonly factorId: string },
): Promise<Result<{ readonly mfaStillEnrolled: boolean }>> {
  const factors = await rt.auth.listFactors(input.accessToken);
  if (!factors.ok) return dependency();
  const verified = factors.value.filter((f) => f.status === 'verified');
  if (!verified.some((f) => f.id === input.factorId)) return fail(IAM_ERRORS.notFound);
  const removed = await rt.command(RemoveMfaFactor, actor, { factorId: input.factorId, isLastFactor: verified.length <= 1 });
  if (!removed.ok) return removed;
  await rt.authAdmin.deleteFactor(actor.userId as string, input.factorId);
  return ok({ mfaStillEnrolled: removed.value.mfaStillEnrolled });
}

/**
 * S-04 "Use a recovery code". The typed code is canonicalised and hashed here, so the command and the database
 * only ever see the hash (I-10-13). A wrong code is counted in its own transaction, because the refusal rolls
 * the command's transaction back and an uncounted attempt would make the ten-try limit unenforceable.
 *
 * A correct code deletes **every** factor: one code is one way back in, and the person enrols again
 * immediately, which is what returns the session to `aal2`.
 */
export async function useRecoveryCode(
  rt: IamRuntime,
  actor: ActorContext,
  input: { readonly accessToken: string; readonly code: string },
): Promise<Result<{ readonly codesRemaining: number; readonly setupPath: string }>> {
  const canonical = canonicalRecoveryCode(input.code);
  if (canonical === null) {
    await rt.command(CountRecoveryCodeAttempt, actor, {});
    return fail(IAM_ERRORS.codeInvalid);
  }
  const codeSha256 = await rt.hasher.hash('recovery_code', canonical);
  const used = await rt.command(UseRecoveryCode, actor, { codeSha256 });
  if (!used.ok) {
    if (used.error.code === IAM_ERRORS.codeInvalid.code) await rt.command(CountRecoveryCodeAttempt, actor, {});
    return used;
  }
  // After the commit: the factors go, so the forced re-enrolment the person is sent to is the only way on.
  const factors = await rt.auth.listFactors(input.accessToken);
  if (factors.ok) {
    for (const factor of factors.value) await rt.authAdmin.deleteFactor(actor.userId as string, factor.id);
  }
  return ok({ codesRemaining: used.value.codesRemaining, setupPath: '/auth/mfa/setup' });
}

/**
 * E-50 "Get new recovery codes". The ten codes exist in this answer and nowhere else: they are shown once by
 * the page and stored only as keyed hashes (I-10-13).
 */
export async function regenerateRecoveryCodes(rt: IamRuntime, actor: ActorContext): Promise<Result<{ readonly recoveryCodes: string[] }>> {
  const codes = generateRecoveryCodes(rt.random);
  const hashes = await Promise.all(codes.map((c) => rt.hasher.hash('recovery_code', canonicalRecoveryCode(c) ?? c)));
  const stored = await rt.command(RegenerateRecoveryCodes, actor, { recoveryCodeSha256s: hashes });
  return stored.ok ? ok({ recoveryCodes: codes }) : stored;
}

/**
 * E-50 "Was this you?" → No. Every session ends, including this one, so the caller clears its cookies and the
 * person signs in again; the provider sign-out is global and after the commit.
 */
export async function reportUnrecognisedSignIn(
  rt: IamRuntime,
  actor: ActorContext,
  input: { readonly accessToken: string; readonly sessionContextId: string; readonly removeFactors: boolean },
): Promise<Result<{ readonly sessionsRevoked: number }>> {
  const reported = await rt.command(ReportUnrecognisedSignIn, actor, { sessionContextId: input.sessionContextId, removeFactors: input.removeFactors });
  if (!reported.ok) return reported;
  if (input.removeFactors) {
    const factors = await rt.auth.listFactors(input.accessToken);
    if (factors.ok) {
      for (const factor of factors.value) await rt.authAdmin.deleteFactor(actor.userId as string, factor.id);
    }
  }
  await rt.auth.signOut(input.accessToken, 'global');
  return ok({ sessionsRevoked: reported.value.sessionsRevoked });
}
