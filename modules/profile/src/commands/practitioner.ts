/**
 * The practitioner aggregate (11 §3.1, §4.1, §4.9): CreatePractitioner (consumer of `iam.user.created`),
 * ClosePractitioner (consumer of `iam.account_deletion.completed`), EnsurePseudonym and ClaimHandle.
 */
import { defineCommand, fail, isSystem, ok, timeZoneOrUtcSchema, toUuid, webCryptoRandom, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { ProfileHandleClaimed, ProfilePractitionerClosed, ProfilePractitionerCreated } from '@pantheons/contracts/profile';
import { z } from 'zod';
import { PROFILE_ERRORS } from '../domain/errors';
import { checkHandle } from '../domain/handle';
import { pseudonymCode, PSEUDONYM_MAX_TRIES, type AudienceType } from '../domain/pseudonym';
import { isStringArray, jsonParam, numberParam } from '../infra/kernel';
import {
  closePractitioner,
  findPractitioner,
  findPractitionerByUser,
  handleTaken,
  insertAvailability,
  insertIdentity,
  insertPractitioner,
  isKnownTimeZone,
  retirePseudonyms,
  setHandle,
  tryInsertPseudonym,
} from '../infra/practitioner-repo';
import { deletePoolRow } from '../infra/verification-repo';
import { isOwnPractitioner } from './authorize';
import { activePractitioner, ownActivePractitioner, tid } from './support';

const anyId = z.string().min(1).transform((v) => toUuid(v));

/** Issues a pseudonym with retry on collision (11 §4.9); inside the caller's writer callback. */
export async function ensurePseudonymRow(ctx: CommandContext, w: DbTransaction, practitionerId: string, audience: AudienceType, scopeId: string | null): Promise<Result<'inserted' | 'exists'>> {
  const length = await numberParam(ctx, 'profile.pseudonym_code_length');
  if (!length.ok) return length;
  for (let i = 0; i < PSEUDONYM_MAX_TRIES; i += 1) {
    const code = pseudonymCode(audience, webCryptoRandom.bytes(length.value.value), length.value.value);
    const r = await tryInsertPseudonym(w, practitionerId, audience, scopeId, code);
    if (r !== 'collision') return ok(r);
  }
  return fail(PROFILE_ERRORS.pseudonymSpaceExhausted);
}

export const CREATE_PRACTITIONER_CONSUMER = 'profile.on_user_created';

/**
 * profile.CreatePractitioner (11 §5.1, §4.1). Idempotent on `user_id` (`PROFILE.ALREADY_EXISTS` is treated as
 * success). Seeds from `vetting.GetPendingApplicationIntent` need the email hash, which `iam.user.created` does not
 * carry: until it does, the practitioner is created without seeds (the M-19 direct sign-up path, §4.1 item 4).
 */
export const CreatePractitioner = defineCommand({
  name: 'profile.CreatePractitioner',
  // `timeZone` is **inherited**, not chosen: it arrives from `iam.user.created` (the browser's guess at sign-up),
  // nobody is on a screen to correct it, and refusing it would stop a practitioner record from existing at all.
  // UTC, then, matching `isKnownTimeZone` below — which stays, because the row is used by Postgres `at time zone`
  // and `pg_timezone_names` is not the same set as `Intl`'s.
  input: z.object({ userId: anyId, locale: z.string().min(2).default('en'), timeZone: timeZoneOrUtcSchema.default('UTC') }),
  output: z.object({ practitionerId: z.uuid(), created: z.boolean() }),
  consequential: false,
  errors: [PROFILE_ERRORS.alreadyExists.code],
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const existing = await findPractitionerByUser(ctx.tx, input.userId);
    if (existing) return ok({ practitionerId: existing.id, created: false });
    const timeZone = (await isKnownTimeZone(ctx.tx, input.timeZone)) ? input.timeZone : 'UTC';
    return ctx.asWriter('profile', async (w) => {
      const id = await insertPractitioner(w, input.userId);
      if (id === null) {
        const again = await findPractitionerByUser(w, input.userId);
        return again ? ok({ practitionerId: again.id, created: false }) : fail(PROFILE_ERRORS.alreadyExists);
      }
      await insertIdentity(w, id, null);
      await insertAvailability(w, id, timeZone);
      const pseudonym = await ensurePseudonymRow(ctx, w, id, 'referee_network', null);
      if (!pseudonym.ok) return pseudonym;
      await ctx.recordAudit({ action: 'create', objectType: 'practitioner', objectId: id, subjectUserId: input.userId, subjectPractitionerId: id });
      const emitted = await ctx.emit(ProfilePractitionerCreated, { practitioner_id: tid('prc', id), user_id: tid('usr', input.userId) }, { aggregateId: id, subjectPractitionerId: id });
      if (!emitted.ok) return emitted;
      return ok({ practitionerId: id, created: true });
    });
  },
});

/** profile.ClosePractitioner (11 §3.1): on `iam.account_deletion.completed`; erasure follows in ErasePractitionerPii. */
export const ClosePractitioner = defineCommand({
  name: 'profile.ClosePractitioner',
  input: z.object({ practitionerId: anyId }),
  output: z.object({ closed: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const p = await findPractitioner(ctx.tx, input.practitionerId);
    if (!p) return fail(PROFILE_ERRORS.notFound);
    if (p.status === 'closed') return ok({ closed: false });
    return ctx.asWriter('profile', async (w) => {
      await closePractitioner(w, p.id);
      await retirePseudonyms(w, p.id);
      await deletePoolRow(w, p.id);
      await ctx.recordAudit({ action: 'edit', objectType: 'practitioner', objectId: p.id, subjectPractitionerId: p.id, details: { change: 'closed' } });
      const emitted = await ctx.emit(ProfilePractitionerClosed, { practitioner_id: tid('prc', p.id) }, { aggregateId: p.id, subjectPractitionerId: p.id });
      if (!emitted.ok) return emitted;
      return ok({ closed: true });
    });
  },
});

/** profile.EnsurePseudonym (11 §4.9): system only; natural key (practitioner, audience, scope); emits nothing. */
export const EnsurePseudonym = defineCommand({
  name: 'profile.EnsurePseudonym',
  input: z.object({ practitionerId: anyId, audienceType: z.enum(['lab_org', 'referee_network']), scopeId: anyId.nullable() }),
  output: z.object({ outcome: z.enum(['inserted', 'exists']) }),
  consequential: false,
  errors: [PROFILE_ERRORS.pseudonymSpaceExhausted.code],
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    if ((input.audienceType === 'lab_org') !== (input.scopeId !== null)) return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation' });
    const p = await activePractitioner(ctx.tx, input.practitionerId);
    if (!p.ok) return p;
    return ctx.asWriter('profile', async (w) => {
      const r = await ensurePseudonymRow(ctx, w, p.value.id, input.audienceType, input.scopeId);
      return r.ok ? ok({ outcome: r.value }) : r;
    });
  },
});

/** profile.ClaimHandle (11 §5.1; 35 R-014): 11 owns the string and uniqueness; 19 owns publication. */
export const ClaimHandle = defineCommand({
  name: 'profile.ClaimHandle',
  input: z.object({ handle: z.string().min(1).max(60), expectedLockVersion: z.number().int().nonnegative().optional() }),
  output: z.object({ handle: z.string() }),
  consequential: false,
  errors: [PROFILE_ERRORS.handleTaken.code, PROFILE_ERRORS.handleReserved.code, PROFILE_ERRORS.handleInvalid.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    if (input.expectedLockVersion !== undefined && input.expectedLockVersion !== p.value.lockVersion) return fail(PROFILE_ERRORS.staleVersion);
    const reserved = await jsonParam(ctx, 'profile.reserved_handles', isStringArray);
    if (!reserved.ok) return reserved;
    const checked = checkHandle(input.handle, reserved.value);
    if (checked.result === 'invalid') return fail(PROFILE_ERRORS.handleInvalid);
    if (checked.result === 'reserved') return fail(PROFILE_ERRORS.handleReserved);
    if (p.value.handle === checked.handle) return ok({ handle: checked.handle });
    return ctx.asWriter('profile', async (w) => {
      if (await handleTaken(w, checked.handle, p.value.id)) return fail(PROFILE_ERRORS.handleTaken);
      await setHandle(w, p.value.id, checked.handle);
      await ctx.recordAudit({ action: 'edit', objectType: 'practitioner', objectId: p.value.id, subjectPractitionerId: p.value.id, details: { change: 'handle' } });
      const emitted = await ctx.emit(ProfileHandleClaimed, { practitioner_id: tid('prc', p.value.id), handle: checked.handle }, { aggregateId: p.value.id, subjectPractitionerId: p.value.id });
      if (!emitted.ok) return emitted;
      return ok({ handle: checked.handle });
    });
  },
});
