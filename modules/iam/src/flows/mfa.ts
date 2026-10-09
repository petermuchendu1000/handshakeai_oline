/**
 * MFA enrolment and challenge (10 §4.2; S-04, E-50). TOTP only at MVP (35 R-084), no SMS factor (D-12).
 *   setup:     AuthPort.enrollTotp → person scans → AuthPort.verifyTotp (session becomes aal2) →
 *              ten recovery codes generated and hashed here → EnrollMfaFactor stores the hashes, emits the event.
 *   challenge: AuthPort.verifyTotp → CompleteSignIn again for the same session, which raises its aal.
 */
import { err, fail, kernelError, ok, type ActorContext, type Result } from '@pantheons/kernel';
import { EnrollMfaFactor } from '../commands/enroll-mfa-factor';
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
