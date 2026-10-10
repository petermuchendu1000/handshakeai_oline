/**
 * iam.CompleteSignIn (10 §5.1, §4.1 steps 7–8; S-01–S-05, S-10).
 *
 * Input facts come from a Supabase session the flow has just verified (signature, expiry and `session_id` through
 * TokenVerifier). One transaction:
 *   - host rules (00 §5.1): `ops.` needs an active staff member, `labs.` an active membership, `app.` no
 *     protective lock (35 R-043);
 *   - first sign-in creates `iam.users` and the verified primary email: the only path that creates a user
 *     (I-10-10 `iam.user_created_only_after_verification`), collecting the email and nothing else (C15
 *     `iam.signup_collects_email_only`); emits `iam.user.created` (is_urgent, R-069);
 *   - every sign-in writes the session context whose actor kind the host decides; a device not seen before for
 *     an existing user emits `iam.sign_in.new_device` (R-044);
 *   - audit `login` (client-visible for lab members).
 * Idempotent per Supabase session id: re-running for the same session only raises its assurance level (used
 * after the S-04 TOTP challenge).
 */
import { defineCommand, fail, formatTypedId, ok, timeZoneOrUtcSchema } from '@pantheons/kernel';
import { IamSignInNewDevice, IamUserCreated } from '@pantheons/contracts/iam';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { ACTOR_KIND_FOR_HOST, LANDING_PATH, SIGN_IN_HOSTS } from '../domain/hosts';
import { sessionExpiryAtStart } from '../domain/session-policy';
import { recordAudit } from '../infra/audit';
import { readNumbers } from '../infra/parameters';
import {
  activeStaffMemberId,
  defaultLabOrgId,
  deviceSeenBefore,
  findSessionContext,
  insertSessionContext,
  insertUserWithEmail,
  labSessionMaxHours,
  lockUser,
  markAttempt,
  raiseSessionAal,
  touchUserSignIn,
} from '../infra/sign-in-repo';

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

export const completeSignInInput = z.object({
  host: z.enum(SIGN_IN_HOSTS),
  userId: z.uuid(),
  sessionId: z.uuid(),
  aal: z.enum(['aal1', 'aal2']),
  // Phone is never an authentication factor (I-10-11): no phone method exists here or in the table check.
  authMethod: z.enum(['email_link', 'email_code']),
  emailNormalised: z.email().max(320),
  emailSha256: sha256,
  attemptId: z.uuid().nullable(),
  deviceLabel: z.string().max(80).nullable(),
  deviceSha256: sha256.nullable(),
  locale: z.string().min(2).max(35).default('en'),
  /**
   * The browser's guess (`Intl.DateTimeFormat().resolvedOptions().timeZone`), so it is incidental and
   * unverifiable: coerced to UTC when it is not a zone `Intl` can resolve, never a reason to refuse a
   * sign-in. Storing an unresolvable one is what made E-14 crash for one person and nobody else.
   */
  timeZone: timeZoneOrUtcSchema.default('UTC'),
});

export const CompleteSignIn = defineCommand({
  name: 'iam.CompleteSignIn',
  input: completeSignInInput,
  output: z.object({
    userId: z.uuid(),
    sessionContextId: z.uuid(),
    actorKind: z.enum(['practitioner', 'lab_member', 'staff']),
    firstSignIn: z.boolean(),
    landingPath: z.string(),
  }),
  consequential: false,
  errors: [IAM_ERRORS.hostNotAllowed.code, IAM_ERRORS.accountLocked.code],
  authorize: (actor) => actor.kind === 'anonymous',
  handler: async (ctx, input) => {
    const actorKind = ACTOR_KIND_FOR_HOST[input.host];
    const params = await readNumbers(ctx, [
      'iam.practitioner_session_idle_hours',
      'iam.practitioner_session_max_days',
      'iam.ops_session_max_hours',
      'iam.lab_session_max_hours',
    ]);
    if (!params.ok) return params;
    const p = params.value;

    return ctx.asWriter('iam', async (w) => {
      // Idempotent replay for the same Supabase session (S-04 challenge raises aal on the same session).
      const existing = await findSessionContext(w, input.sessionId);
      if (existing) {
        if (existing.userId !== input.userId || existing.revokedAt !== null || existing.actorKind !== actorKind) {
          return fail(IAM_ERRORS.hostNotAllowed);
        }
        await raiseSessionAal(w, input.sessionId, input.userId, input.aal);
        return ok({ userId: input.userId, sessionContextId: existing.id, actorKind, firstSignIn: false, landingPath: LANDING_PATH[input.host] });
      }

      const user = await lockUser(w, input.userId);
      if (user?.status === 'deleted') return fail(IAM_ERRORS.hostNotAllowed);

      // Host rules (10 §4.1 step 8). A first-time visitor on labs./ops. is refused before any row is written.
      let labOrgId: string | null = null;
      if (input.host === 'ops' && (user === null || (await activeStaffMemberId(w, input.userId)) === null)) return fail(IAM_ERRORS.hostNotAllowed);
      if (input.host === 'labs') {
        labOrgId = user === null ? null : await defaultLabOrgId(w, input.userId);
        if (labOrgId === null) return fail(IAM_ERRORS.hostNotAllowed);
      }
      if (input.host === 'app' && user?.protectiveLockId) return fail(IAM_ERRORS.accountLocked);

      const firstSignIn = user === null;
      const userTypedId = formatTypedId('usr', input.userId);
      if (firstSignIn) {
        await insertUserWithEmail(w, {
          userId: input.userId,
          signupHost: input.host,
          locale: input.locale,
          timeZone: input.timeZone,
          emailNormalised: input.emailNormalised,
          emailSha256: input.emailSha256,
          verifiedVia: input.authMethod === 'email_link' ? 'magic_link' : 'email_code',
        });
        const created = await ctx.emit(IamUserCreated, { user_id: userTypedId, signup_host: input.host, locale: input.locale }, { aggregateId: input.userId });
        if (!created.ok) return created;
      } else {
        await touchUserSignIn(w, input.userId);
      }

      const isNewDevice = !firstSignIn && input.deviceSha256 !== null && !(await deviceSeenBefore(w, input.userId, input.deviceSha256));
      const policy = {
        practitionerIdleHours: p['iam.practitioner_session_idle_hours'],
        practitionerMaxDays: p['iam.practitioner_session_max_days'],
        opsMaxHours: p['iam.ops_session_max_hours'],
        labMaxHours: (labOrgId ? await labSessionMaxHours(w, labOrgId) : null) ?? p['iam.lab_session_max_hours'],
      };
      const expiry = sessionExpiryAtStart(input.host, ctx.now, policy);
      const sessionContextId = await insertSessionContext(w, {
        sessionId: input.sessionId,
        userId: input.userId,
        actorKind,
        host: input.host,
        labOrgId,
        authMethod: input.authMethod,
        aal: input.aal,
        deviceLabel: input.deviceLabel,
        deviceSha256: input.deviceSha256,
        isNewDevice,
        idleExpiresAt: expiry.idleExpiresAt,
        absoluteExpiresAt: expiry.absoluteExpiresAt,
      });
      if (isNewDevice) {
        const notice = await ctx.emit(
          IamSignInNewDevice,
          { user_id: userTypedId, session_context_id: formatTypedId('ses', sessionContextId), device_label: input.deviceLabel, city_region: null },
          { aggregateId: sessionContextId },
        );
        if (!notice.ok) return notice;
      }
      if (input.attemptId) await markAttempt(w, input.attemptId, 'completed');
      await recordAudit(w, {
        action: 'login',
        objectType: 'session',
        objectId: sessionContextId,
        correlationId: ctx.actor.correlationId,
        actorKind,
        actorUserId: input.userId,
        labOrgId,
        details: { host: input.host, auth_method: input.authMethod, new_device: isNewDevice },
      });
      return ok({ userId: input.userId, sessionContextId, actorKind, firstSignIn, landingPath: LANDING_PATH[input.host] });
    });
  },
});
