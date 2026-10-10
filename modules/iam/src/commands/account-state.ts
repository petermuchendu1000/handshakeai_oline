/**
 * The commands IAM runs from other modules' events (10 §5.1 last rows, §5.4, §4.11). IAM **reflects** state it
 * does not own: Standing decides restrictions (C4), Ops decides protective locks, Pay decides payout holds.
 * Each command is idempotent, because `platform.deliver_event` may redeliver.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { recordAudit } from '../infra/audit';
import { findUserAccount, revokeAllSessions, setAccessLimited, setLockRecoveryRequirements, setProtectiveLock, userIdForPractitioner } from '../infra/account-repo';
import type { DbTransaction } from '@pantheons/kernel';

/**
 * Several of these events name the practitioner, not the user (`ops.protective_lock.*`,
 * `standing.status.changed`, `pay.payout_method.changed`), so every command accepts either id.
 */
const subjectSchema = z
  .object({ userId: z.uuid().optional(), practitionerId: z.uuid().optional() })
  .refine((v) => v.userId !== undefined || v.practitionerId !== undefined, { message: 'user_or_practitioner_required' });

async function resolveSubject(tx: DbTransaction, input: { readonly userId?: string | undefined; readonly practitionerId?: string | undefined }): Promise<string | null> {
  if (input.userId !== undefined) return input.userId;
  return input.practitionerId === undefined ? null : userIdForPractitioner(tx, input.practitionerId);
}


/**
 * iam.SetAccessLimited / iam.ClearAccessLimited (10 §5.1, §4.11): from `standing.status.changed` after
 * re-reading `standing.GetStandingStatus`. The limited-access shell is a route allowlist in domain code, so
 * this flag is the only state the shell needs (I-10-07).
 */
export const SetAccessLimited = defineCommand({
  name: 'iam.SetAccessLimited',
  input: subjectSchema.and(z.object({ limited: z.boolean(), sourceEventId: z.string().min(1).optional() })),
  output: z.object({ changed: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const subject = await resolveSubject(ctx.tx, input);
    if (subject === null) return ok({ changed: false });
    return ctx.asWriter('iam', async (w) => {
      const changed = await setAccessLimited(w, subject, input.limited);
      if (changed) {
        await recordAudit(w, {
          action: 'edit',
          objectType: 'user',
          objectId: subject,
          correlationId: ctx.actor.correlationId,
          actorKind: 'system',
          actorUserId: null,
          actorJob: ctx.actor.job ?? 'iam.on_standing_status_changed',
          subjectUserId: subject,
          // The reason is Standing's Decision Record; IAM records only that the shell changed (10 §4.11).
          details: { shell: input.limited ? 'limited' : 'full', source_event: input.sourceEventId ?? null },
        });
      }
      return ok({ changed });
    });
  },
});

/**
 * iam.ApplyProtectiveLock (10 §5.4 `onProtectiveLockApplied`, `35` R-043): Ops suspects an account takeover.
 * Sessions end at once and `CompleteSignIn` refuses a new `app` session while the lock is set. Pay keeps
 * running, because payouts do not depend on sessions (S-04 "your pay keeps running").
 */
export const ApplyProtectiveLock = defineCommand({
  name: 'iam.ApplyProtectiveLock',
  input: subjectSchema.and(z.object({ lockId: z.uuid() })),
  output: z.object({ locked: z.boolean(), revokedSessionIds: z.array(z.uuid()) }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const subject = await resolveSubject(ctx.tx, input);
    if (subject === null) return ok({ locked: false, revokedSessionIds: [] });
    return ctx.asWriter('iam', async (w) => {
      const locked = await setProtectiveLock(w, subject, input.lockId);
      const revoked = await revokeAllSessions(w, subject, 'protective_lock');
      await recordAudit(w, {
        action: 'edit',
        objectType: 'user',
        objectId: subject,
        correlationId: ctx.actor.correlationId,
        actorKind: 'system',
        actorUserId: null,
        actorJob: ctx.actor.job ?? 'iam.on_protective_lock_applied',
        subjectUserId: subject,
        details: { protective_lock: 'applied', sessions_revoked: revoked.length },
      });
      return ok({ locked, revokedSessionIds: revoked });
    });
  },
});

/**
 * iam.RecordProtectiveLockRequirements (10 §5.1, §5.4 `onProtectiveLockReviewed`): what the reviewer decided
 * the person must do before they are back in — re-enrol MFA, re-verify a contact point. `CompleteSignIn`
 * checks these after the lock is released and clears them when they are met. Until this succeeds the lock
 * stays applied (fail closed).
 */
export const RecordProtectiveLockRequirements = defineCommand({
  name: 'iam.RecordProtectiveLockRequirements',
  input: subjectSchema.and(z.object({
    lockId: z.uuid(),
    requirements: z.object({
      mfa_reenrol: z.boolean().default(false),
      reverify_contact_points: z.boolean().default(false),
      confirm_payout_method: z.boolean().default(false),
    }),
  })),
  output: z.object({ recorded: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const subject = await resolveSubject(ctx.tx, input);
    if (subject === null) return ok({ recorded: false });
    return ctx.asWriter('iam', async (w) => {
      const recorded = await setLockRecoveryRequirements(w, subject, input.lockId, input.requirements);
      if (recorded) {
        await recordAudit(w, {
          action: 'edit',
          objectType: 'user',
          objectId: subject,
          correlationId: ctx.actor.correlationId,
          actorKind: 'system',
          actorUserId: null,
          actorJob: ctx.actor.job ?? 'iam.on_protective_lock_reviewed',
          subjectUserId: subject,
          details: { protective_lock: 'reviewed', ...input.requirements },
        });
      }
      return ok({ recorded });
    });
  },
});

/**
 * iam.ReleaseProtectiveLock (10 §5.4 `onProtectiveLockReleased`, `35` R-043): sign-in is allowed again,
 * subject to the recorded recovery requirements. A person kept out after release is a harm, so the handler
 * retries and its dead letter alerts `ts_lead`.
 */
export const ReleaseProtectiveLock = defineCommand({
  name: 'iam.ReleaseProtectiveLock',
  input: subjectSchema.and(z.object({ lockId: z.uuid().optional() })),
  output: z.object({ released: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const subject = await resolveSubject(ctx.tx, input);
    if (subject === null) return ok({ released: false });
    return ctx.asWriter('iam', async (w) => {
      const released = await setProtectiveLock(w, subject, null);
      if (released) {
        await recordAudit(w, {
          action: 'edit',
          objectType: 'user',
          objectId: subject,
          correlationId: ctx.actor.correlationId,
          actorKind: 'system',
          actorUserId: null,
          actorJob: ctx.actor.job ?? 'iam.on_protective_lock_released',
          subjectUserId: subject,
          details: { protective_lock: 'released' },
        });
      }
      return ok({ released });
    });
  },
});

/**
 * iam.RecordSecurityEvent (10 §5.4 `onPayoutMethodChanged`, `35` R-049): 17 changed a payout method, and
 * E-50's "Recent security events" must show it. IAM stores no account details — only that a change happened,
 * on the user object, through the audit trail 26 owns.
 */
export const RecordSecurityEvent = defineCommand({
  name: 'iam.RecordSecurityEvent',
  input: subjectSchema.and(
    z.object({
      kind: z.enum(['payout_method_changed', 'payout_method_frozen']),
      sourceEventId: z.string().min(1).optional(),
      occurredAt: z.string().min(1).optional(),
    }),
  ),
  output: z.object({ recorded: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const subject = await resolveSubject(ctx.tx, input);
    if (subject === null) return ok({ recorded: false });
    const account = await findUserAccount(ctx.tx, subject);
    if (account === null) return ok({ recorded: false });
    return ctx.asWriter('iam', async (w) => {
      await recordAudit(w, {
        action: 'edit',
        objectType: 'user',
        objectId: subject,
        correlationId: ctx.actor.correlationId,
        actorKind: 'system',
        actorUserId: null,
        actorJob: ctx.actor.job ?? 'iam.on_payout_method_changed',
        subjectUserId: subject,
        // No account numbers, no last four digits: 17 owns the method, 10 only shows that it changed (E-50).
        details: { security_event: input.kind, occurred_at: input.occurredAt ?? null, source_event: input.sourceEventId ?? null },
      });
      return ok({ recorded: true });
    });
  },
});
