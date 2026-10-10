/**
 * iam.AddContactPoint (10 §3.2, §4.9, §5.1; E-09 "Send code"). The command never sees the number: the flow
 * normalises and hashes it first (10 §2.2 hash conventions, 37 §2 "secrets and personal data stay out of
 * commands where they can") and hands over the E.164 value only because `contact_points.value_normalised`
 * must hold it for 22 to send to.
 *
 * A phone is a **contact point**, never an authentication factor (I-10-11, D-52): adding one creates no
 * factor, changes no session assurance level and opens no sign-in path.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { PHONE_CHANNELS } from '../domain/phone';
import { recordAudit } from '../infra/audit';
import { insertContactPointWithChallenge, isValueVerifiedAnywhere } from '../infra/contact-points-repo';
import { readNumber } from '../infra/parameters';
import { isSignedIn } from './authorize';

export const AddContactPoint = defineCommand({
  name: 'iam.AddContactPoint',
  input: z.object({
    kind: z.enum(['email', 'phone']),
    /** E.164 for a phone, lower-cased address for an email; normalised by the flow. */
    valueNormalised: z.string().min(3).max(320),
    valueSha256: z.string().regex(/^[0-9a-f]{64}$/),
    codeSha256: z.string().regex(/^[0-9a-f]{64}$/),
    phoneChannel: z.enum(PHONE_CHANNELS).nullable().default(null),
    consentSecurityMessages: z.boolean(),
    consentAlerts: z.boolean(),
    /** The flow's VoIP check, where the provider can tell (10 §3.2); `null` = could not be determined. */
    isVoip: z.boolean().nullable().default(null),
  }),
  output: z.object({ contactPointId: z.uuid(), challengeId: z.uuid(), expiresInSeconds: z.number().int().positive() }),
  consequential: false,
  errors: [IAM_ERRORS.contactPointInUse.code, IAM_ERRORS.voipNotAccepted.code, IAM_ERRORS.invalidEmail.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    if (input.kind === 'phone' && input.phoneChannel === null) return fail(IAM_ERRORS.invalidEmail);
    if (input.isVoip === true) return fail(IAM_ERRORS.voipNotAccepted);
    const ttl = await readNumber(ctx, input.kind === 'phone' ? 'iam.phone_code_ttl_seconds' : 'iam.otp_ttl_seconds');
    if (!ttl.ok) return ttl;

    const userId = ctx.actor.userId as string;
    return ctx.asWriter('iam', async (w) => {
      // E-09 "this number is already linked to another account" routes to a person (E-53), never a silent
      // merge. The question is about *every* account, so it is asked as the writer: as the actor, RLS would
      // only show their own rows and the check would always pass.
      if (await isValueVerifiedAnywhere(w, input.kind, input.valueSha256)) return fail(IAM_ERRORS.contactPointInUse);
      const added = await insertContactPointWithChallenge(w, {
        userId,
        kind: input.kind,
        valueNormalised: input.valueNormalised,
        valueSha256: input.valueSha256,
        phoneChannel: input.phoneChannel,
        codeSha256: input.codeSha256,
        ttlSeconds: ttl.value,
        consentSecurityMessages: input.consentSecurityMessages,
        consentAlerts: input.consentAlerts,
      });
      await recordAudit(w, {
        action: 'create',
        objectType: 'contact_point',
        objectId: added.contactPointId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: userId,
        subjectUserId: userId,
        details: { kind: input.kind, channel: input.phoneChannel },
      });
      return ok({ ...added, expiresInSeconds: ttl.value });
    });
  },
});
