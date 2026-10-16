/**
 * The rest of two-step sign-in (10 §4.2, §5.1; S-04, E-50): removing a factor, using a recovery code,
 * regenerating the batch, and a staff reset after a human re-verified the person's identity.
 *
 * Three rules this file keeps:
 *
 *   · **A code exists only as its keyed hash.** `UseRecoveryCode` takes `codeSha256`; the ten codes themselves
 *     are shown once by the page and never reach a command, a log or an error detail (I-10-13).
 *   · **A wrong code is counted in its own transaction.** A refused command rolls its own transaction back
 *     (37 §2), so the throttle write would roll back with it and the ten-try limit would not exist. The flow
 *     runs `CountRecoveryCodeAttempt` after a refusal, exactly as E-09 does for a contact code.
 *   · **Provider calls are the flow's, after the commit** (00 §10): the command records that the factors are
 *     gone, `AuthAdminPort.deleteFactor` actually deletes them, and `app.aal()` already reads `aal1` from the
 *     session row either way, so a failed provider call cannot leave a session more trusted than the database
 *     says it is.
 */
import { defineCommand, fail, formatTypedId, ok, toUuid, type Instant } from '@pantheons/kernel';
import { IamMfaFactorRemoved } from '@pantheons/contracts/iam';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { mfaRequirement } from '../domain/mfa-policy';
import { RECOVERY_CODES_PER_BATCH } from '../domain/recovery-codes';
import { isStepUpRecent, stepUpWindowSeconds } from '../domain/step-up';
import { registerAttempt, throttleKey } from '../domain/throttle';
import { revokeAllSessions } from '../infra/account-repo';
import { recordAudit } from '../infra/audit';
import { readNumber, readNumbers } from '../infra/parameters';
import {
  clearMfaEnrolment,
  consumeRecoveryCode,
  countLiveRecoveryCodes,
  lockThrottle,
  lowerSessionAal,
  readMfaPolicyFacts,
  replaceRecoveryCodes,
  saveThrottle,
} from '../infra/sign-in-repo';
import { readStepUpAt } from '../infra/staff-directory-repo';
import { isSignedIn } from './authorize';

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

/** A staff actor acting on someone else's account must be an active staff member on an `aal2` session (I-10-05). */
const isAal2Staff = (actor: { kind: string; aal?: string }): boolean => actor.kind === 'staff' && actor.aal === 'aal2';

/**
 * "Has this session passed the second step recently enough?" (`35` R-081). Fails closed: an unknown step-up
 * moment, an `aal1` session or a missing session row is never recent.
 */
async function stepUpIsRecent(ctx: {
  readonly tx: Parameters<typeof readStepUpAt>[0];
  readonly now: Instant;
  readonly getParameter: Parameters<typeof readNumber>[0]['getParameter'];
  readonly actor: { readonly sessionId?: string | undefined };
}): Promise<{ ok: true; value: boolean } | { ok: false; error: { code: string } }> {
  const configured = await readNumber(ctx, 'iam.step_up_max_age_seconds');
  if (!configured.ok) return configured as never;
  const session = await readStepUpAt(ctx.tx, ctx.actor.sessionId as string);
  const window = stepUpWindowSeconds(configured.value, null);
  return { ok: true, value: session !== null && session.aal === 'aal2' && isStepUpRecent(session.aal2ReachedAt, ctx.now, window) };
}

/**
 * iam.RemoveMfaFactor (10 §5.1; E-50 "Turn off two-step sign-in"). Refused when the policy requires two-step
 * sign-in and this is the last factor: a staff member or a lab member under an MFA policy cannot opt out of it
 * from a settings page (`35` R-080). `isLastFactor` comes from the provider's factor list, which the flow has
 * just read — the database holds no factor rows.
 */
export const RemoveMfaFactor = defineCommand({
  name: 'iam.RemoveMfaFactor',
  input: z.object({ factorId: z.uuid(), isLastFactor: z.boolean() }),
  output: z.object({ factorId: z.uuid(), mfaStillEnrolled: z.boolean(), recoveryCodesSuperseded: z.number().int().nonnegative() }),
  consequential: false,
  errors: [IAM_ERRORS.mfaRequiredByPolicy.code, IAM_ERRORS.reauthRequired.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    const userId = ctx.actor.userId as string;
    const recent = await stepUpIsRecent(ctx);
    if (!recent.ok) return recent as never;
    if (!recent.value) return fail(IAM_ERRORS.reauthRequired);

    const kind = ctx.actor.kind === 'lab_member' || ctx.actor.kind === 'staff' ? ctx.actor.kind : 'practitioner';
    const facts = kind === 'lab_member' ? await readMfaPolicyFacts(ctx.tx, userId) : { labRoleRequiresMfa: false, labOrgRequiresMfa: false };
    const policy = mfaRequirement({ actorKind: kind, ...facts });
    if (input.isLastFactor && policy.requirement === 'required') {
      return fail({ ...IAM_ERRORS.mfaRequiredByPolicy, details: { reason: policy.reason } });
    }

    return ctx.asWriter('iam', async (w) => {
      const superseded = input.isLastFactor ? await countLiveRecoveryCodes(w, userId) : 0;
      if (input.isLastFactor) {
        // The codes go with the factors: a code from the old batch must not survive as a way back in.
        await clearMfaEnrolment(w, userId);
        await lowerSessionAal(w, userId);
      }
      await recordAudit(w, {
        action: 'delete',
        objectType: 'mfa_factor',
        objectId: input.factorId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: userId,
        subjectUserId: userId,
        details: { security_event: 'mfa_factor_removed', reason: 'user', last_factor: input.isLastFactor },
      });
      const emitted = await ctx.emit(IamMfaFactorRemoved, { user_id: formatTypedId('usr', userId), reason: 'user' }, { aggregateId: userId });
      if (!emitted.ok) return emitted;
      return ok({ factorId: input.factorId, mfaStillEnrolled: !input.isLastFactor, recoveryCodesSuperseded: superseded });
    });
  },
});

/**
 * iam.UseRecoveryCode (10 §4.2 item 2, §5.1; S-04 "Lost your device?"). Consuming a code deletes the person's
 * factors and forces immediate re-enrolment, so one code is one way back in and no more. The throttle is
 * checked first and the counter is committed by `CountRecoveryCodeAttempt`, because this command's refusal
 * rolls its own transaction back.
 */
export const UseRecoveryCode = defineCommand({
  name: 'iam.UseRecoveryCode',
  input: z.object({ codeSha256: sha256 }),
  output: z.object({
    userId: z.uuid(),
    /**
     * Live codes left — always 0, and deliberately so: the factors go, and the rest of the batch goes with
     * them (`clearMfaEnrolment`), because a code issued alongside a factor must not outlive it. Kept in the
     * output because S-04 shows the number back to the person, and read from the database rather than
     * hard-coded so it stays honest if that rule ever changes.
     */
    codesRemaining: z.number().int().nonnegative(),
    /** Always true: the factors are gone, so the person enrols again before the session is `aal2` (S-04). */
    mustReenrol: z.boolean(),
    /** A staff account's recovery-code use is a security event `security_admin` is told about (10 §4.2 item 2). */
    alertsSecurityAdmin: z.boolean(),
  }),
  consequential: false,
  errors: [IAM_ERRORS.codeInvalid.code, IAM_ERRORS.rateLimited.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    const params = await readNumbers(ctx, ['iam.mfa_max_attempts', 'iam.mfa_lock_minutes']);
    if (!params.ok) return params;
    const userId = ctx.actor.userId as string;
    const key = throttleKey('recovery', 'user', userId);

    return ctx.asWriter('iam', async (w) => {
      // Read the live throttle without counting: a locked key is refused before a code is even looked at.
      const state = await lockThrottle(w, key);
      const decision = registerAttempt(state, { limit: params.value['iam.mfa_max_attempts'], windowSeconds: params.value['iam.mfa_lock_minutes'] * 60 }, ctx.now);
      if (!decision.allowed) {
        await saveThrottle(w, key, decision.next);
        return fail({ ...IAM_ERRORS.rateLimited, details: { retryAt: decision.retryAt } });
      }
      if (!(await consumeRecoveryCode(w, userId, input.codeSha256))) return fail(IAM_ERRORS.codeInvalid);

      // A correct code clears the counter: the limit is there to stop guessing, not to punish the owner.
      await saveThrottle(w, key, { windowStartedAt: ctx.now, attemptCount: 0, lockedUntil: null });
      await clearMfaEnrolment(w, userId);
      await lowerSessionAal(w, userId);
      const codesRemaining = await countLiveRecoveryCodes(w, userId);
      const alertsSecurityAdmin = ctx.actor.kind === 'staff';
      await recordAudit(w, {
        action: 'edit',
        objectType: 'mfa_factor',
        objectId: null,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: userId,
        subjectUserId: userId,
        details: { security_event: 'recovery_code_used', alerts_security_admin: alertsSecurityAdmin },
      });
      const emitted = await ctx.emit(IamMfaFactorRemoved, { user_id: formatTypedId('usr', userId), reason: 'recovery_code' }, { aggregateId: userId });
      if (!emitted.ok) return emitted;
      return ok({ userId, codesRemaining, mustReenrol: true, alertsSecurityAdmin });
    });
  },
});

/**
 * iam.CountRecoveryCodeAttempt: the counter behind "ten wrong codes, then locked for fifteen minutes with the
 * time stated" (10 §4.2 item 4). Separate from `UseRecoveryCode` for the reason `CountContactCodeAttempt` is
 * separate from `VerifyContactPoint`: a refused command rolls its own transaction back, and an attempt that is
 * not counted makes the limit unenforceable.
 */
export const CountRecoveryCodeAttempt = defineCommand({
  name: 'iam.CountRecoveryCodeAttempt',
  input: z.object({}),
  output: z.object({ attemptCount: z.number().int().nonnegative(), lockedUntil: z.string().nullable() }),
  consequential: false,
  authorize: isSignedIn,
  handler: async (ctx) => {
    const params = await readNumbers(ctx, ['iam.mfa_max_attempts', 'iam.mfa_lock_minutes']);
    if (!params.ok) return params;
    const key = throttleKey('recovery', 'user', ctx.actor.userId as string);
    return ctx.asWriter('iam', async (w) => {
      const decision = registerAttempt(
        await lockThrottle(w, key),
        { limit: params.value['iam.mfa_max_attempts'], windowSeconds: params.value['iam.mfa_lock_minutes'] * 60 },
        ctx.now,
      );
      await saveThrottle(w, key, decision.next);
      return ok({ attemptCount: decision.next.attemptCount, lockedUntil: decision.next.lockedUntil });
    });
  },
});

/**
 * iam.RegenerateRecoveryCodes (10 §5.1; E-50). The new batch supersedes the old one in the same transaction,
 * so there is never a moment when twenty codes work. Needs a recent step-up: the codes are a way past the
 * second step, so a borrowed session must not be enough to mint ten of them.
 */
export const RegenerateRecoveryCodes = defineCommand({
  name: 'iam.RegenerateRecoveryCodes',
  input: z.object({ recoveryCodeSha256s: z.array(sha256).length(RECOVERY_CODES_PER_BATCH) }),
  output: z.object({ recoveryCodesStored: z.number().int().positive() }),
  consequential: false,
  errors: [IAM_ERRORS.reauthRequired.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    const userId = ctx.actor.userId as string;
    const recent = await stepUpIsRecent(ctx);
    if (!recent.ok) return recent as never;
    if (!recent.value) return fail(IAM_ERRORS.reauthRequired);
    return ctx.asWriter('iam', async (w) => {
      await replaceRecoveryCodes(w, userId, input.recoveryCodeSha256s);
      await recordAudit(w, {
        action: 'edit',
        objectType: 'mfa_factor',
        objectId: null,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: userId,
        subjectUserId: userId,
        details: { security_event: 'recovery_codes_regenerated', codes: input.recoveryCodeSha256s.length },
      });
      return ok({ recoveryCodesStored: input.recoveryCodeSha256s.length });
    });
  },
});

/**
 * iam.ResetMfaForUser (10 §4.2 item 4, §5.1; the E-53 follow-up). A human has re-verified the person's
 * identity through 11's IDV before this runs, and the reset changes who can get into an account — so it is
 * **consequential** and writes a Decision Record `ACCESS/mfa_reset` with the ticket and the verification it
 * rests on. Nobody resets their own: that would be a way to shed one's own second factor.
 */
export const ResetMfaForUser = defineCommand({
  name: 'iam.ResetMfaForUser',
  input: z.object({
    userId: z.uuid(),
    ticketRef: z.string().trim().min(3).max(200),
    /**
     * `ACCESS/identity_reverified` is the seeded reason code for this decision (`standing.reason_codes`); there
     * is no `mfa_reset` code, and an unseeded code is refused by the recorder.
     *
     * `FAMILY/code` is the only shape `standing.record_decision` resolves — it splits on '/' and looks the
     * halves up in the published taxonomy — so the bare `identity_reverified` this defaulted to resolved to the
     * family `identity_reverified` and the empty code and failed `STANDING.REASON_CODE_NOT_CURRENT`: no MFA
     * factor could be reset by staff at all. The regex stops the next bare default from compiling.
     */
    reasonCode: z.string().regex(/^ACCESS\/[a-z][a-z0-9_]{1,55}$/).default('ACCESS/identity_reverified'),
    /** 11's identity-verification result the decision rests on; null is allowed only with a stated reason. */
    identityVerificationRef: z.string().trim().min(3).max(200).nullable().default(null),
    /** The DR's `reasoning`: `ACCESS/mfa_reset` asks for 40 characters (`min_reasoning_chars`). */
    justification: z.string().trim().min(40).max(1000),
  }),
  output: z.object({ userId: z.uuid(), sessionsRevoked: z.number().int().nonnegative(), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'ACCESS',
  errors: [IAM_ERRORS.selfAction.code, IAM_ERRORS.notFound.code],
  authorize: isAal2Staff,
  handler: async (ctx, input) => {
    if (input.userId === ctx.actor.userId) return fail(IAM_ERRORS.selfAction);

    const dr = await ctx.recordDecision({
      action: 'ACCESS/mfa_reset',
      reasonCode: input.reasonCode,
      reasoning: input.justification,
      // The subject is the **account**, not the person's work identity: the decision is about who may sign in,
      // and it must be recordable for a lab member or staff member with no practitioner record
      // (`20261016120400_iam_decision_subject_type_user.sql` registers the type and says why both exist).
      subject: { type: 'user', id: input.userId },
      // `ACCESS/mfa_reset` and `identity_reverified` both default to C15 and C16; a DR may add commitments,
      // never drop one (`STANDING.COMMITMENTS_REMOVED`).
      commitments: ['C15', 'C16'],
      facts: { ticket_ref: input.ticketRef, identity_verification_ref: input.identityVerificationRef },
    });
    if (!dr.ok) return dr;
    // `ctx.recordDecision` answers the **typed** id `dcr_…` (00 §9.1) and this command's `z.uuid()` output and
    // the audit row both take a uuid. Converted once, here, so only one form of the id exists in the function.
    const decisionRecordId = toUuid(dr.value.decisionRecordId);

    return ctx.asWriter('iam', async (w) => {
      await clearMfaEnrolment(w, input.userId);
      const sessions = await revokeAllSessions(w, input.userId, 'security_admin');
      await recordAudit(w, {
        action: 'permission_change',
        objectType: 'mfa_factor',
        objectId: null,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: ctx.actor.userId,
        subjectUserId: input.userId,
        details: { security_event: 'mfa_reset_by_staff', ticket_ref: input.ticketRef, decision_record_id: decisionRecordId },
      });
      const emitted = await ctx.emit(IamMfaFactorRemoved, { user_id: formatTypedId('usr', input.userId), reason: 'staff_reset' }, { aggregateId: input.userId });
      if (!emitted.ok) return emitted;
      return ok({ userId: input.userId, sessionsRevoked: sessions.length, decisionRecordId });
    });
  },
});
