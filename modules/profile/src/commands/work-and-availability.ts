/**
 * Work authorisation (11 §3.5, §4.6; E-08) and availability (11 §2.2; E-04, E-47; C20, PRF-13): DeclareWorkAuthorisation,
 * SetAvailability, SetPrivateMinimumRate, PauseLookingForWork, ResumeLookingForWork and the resume job.
 */
import { defineCommand, fail, isSystem, ok, timeZoneSchema, type CommandContext, type DbTransaction, type EmittedEvent, type Result } from '@pantheons/kernel';
import { CheckEligibility } from '@pantheons/contracts/vetting';
import { ProfileAvailabilityChanged, ProfileLookingForWorkPaused, ProfileLookingForWorkResumed, ProfileWorkAuthorisationDeclared } from '@pantheons/contracts/profile';
import { z } from 'zod';
import { checkPause, ENGAGEMENT_TYPES, HOURS_BANDS, PAUSE_REASONS } from '../domain/availability';
import { PROFILE_ERRORS } from '../domain/errors';
import { allDeclarationsAccepted, canonicalDetails, declarationsV1Schema, hasDetails, jurisdictionAnswersValid } from '../domain/work-authorisation';
import { numberParam } from '../infra/kernel';
import { currencyActive, expiredPauses, findAvailability, findIdentity, isKnownTimeZone, setCountryOfResidence, setLegalNameUnlocked, setMinimumRate, setPause, updateAvailability } from '../infra/practitioner-repo';
import { insertWorkAuth, insertWorkAuthText, listWorkAuths, supersedeCurrentWorkAuth } from '../infra/verification-repo';
import { isOwnPractitioner, isSystemOrOwn } from './authorize';
import { activePractitioner, ownActivePractitioner, tid } from './support';

export const RESUME_LOOKING_JOB = 'profile.resume_looking_for_work';

const country = z.string().regex(/^[A-Z]{2}$/);

async function sha256Hex(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * profile.DeclareWorkAuthorisation (E-08): a new `current` version (the previous one superseded), an eligibility
 * snapshot from `vetting.CheckEligibility` (an ineligible declaration is recorded, never refused, §4.6 item 2), the
 * residence country mirrored on the identity row, and an unlocked legal name set when given.
 */
export const DeclareWorkAuthorisation = defineCommand({
  name: 'profile.DeclareWorkAuthorisation',
  input: z.object({
    residenceCountry: country,
    residenceRegion: z.string().trim().max(100).nullable().default(null),
    residenceCity: z.string().trim().max(100).nullable().default(null),
    postalCode: z.string().trim().max(20).nullable().default(null),
    taxResidenceCountry: country,
    declarations: declarationsV1Schema,
    jurisdictionAnswers: z.record(z.string(), z.unknown()).nullable().default(null),
    legalName: z.string().trim().min(1).max(200).nullable().default(null),
  }),
  output: z.object({ workAuthorisationId: z.uuid(), versionNo: z.number().int(), eligibilityStatus: z.enum(['eligible', 'not_yet', 'not_possible']) }),
  consequential: false,
  errors: [PROFILE_ERRORS.declarationRequired.code, PROFILE_ERRORS.jurisdictionAnswersInvalid.code, PROFILE_ERRORS.fieldLocked.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    if (!allDeclarationsAccepted(input.declarations)) return fail(PROFILE_ERRORS.declarationRequired);
    if (!jurisdictionAnswersValid(input.residenceCountry, input.jurisdictionAnswers)) return fail(PROFILE_ERRORS.jurisdictionAnswersInvalid);
    const identity = await findIdentity(ctx.tx, p.value.id);
    if (input.legalName !== null && identity?.legalNameLockedAt && input.legalName !== identity.legalName) {
      return fail({ ...PROFILE_ERRORS.fieldLocked, details: { field: 'legal_name', route: 'RequestLegalNameChange' } });
    }
    const regionCode = input.residenceRegion && /^[A-Z]{2}-[A-Z0-9]{1,3}$/.test(input.residenceRegion) ? input.residenceRegion : null;
    const eligibility = await ctx.query(CheckEligibility, ctx.tx, { countryCode: input.residenceCountry, regionCode, source: 'e08' });
    // 11 §8: a failed eligibility query is a dependency failure and the declaration is not saved.
    if (!eligibility.ok) return eligibility;
    const versions = await listWorkAuths(ctx.tx, p.value.id);
    const versionNo = (versions.at(-1)?.versionNo ?? 0) + 1;
    const details = { residenceRegion: input.residenceRegion, residenceCity: input.residenceCity, postalCode: input.postalCode, jurisdictionAnswers: input.jurisdictionAnswers };
    const sha = hasDetails(details) ? await sha256Hex(canonicalDetails(p.value.id, versionNo, details)) : null;
    return ctx.asWriter('profile', async (w) => {
      if (sha) await insertWorkAuthText(w, { sha256: sha, practitionerId: p.value.id, region: input.residenceRegion, city: input.residenceCity, postal: input.postalCode, answers: input.jurisdictionAnswers });
      await supersedeCurrentWorkAuth(w, p.value.id);
      const id = await insertWorkAuth(w, {
        practitionerId: p.value.id, versionNo, residence: input.residenceCountry, taxResidence: input.taxResidenceCountry, detailsSha256: sha,
        declarations: input.declarations, eligibility: eligibility.value.eligibility, ruleVersion: eligibility.value.versionNo ?? 0, recordedBy: ctx.actor.userId,
      });
      await setCountryOfResidence(w, p.value.id, input.residenceCountry);
      if (input.legalName !== null && !identity?.legalNameLockedAt) await setLegalNameUnlocked(w, p.value.id, input.legalName);
      const e = await ctx.emit(ProfileWorkAuthorisationDeclared, { work_authorisation_id: tid('wau', id), residence_country: input.residenceCountry, tax_residence_country: input.taxResidenceCountry, eligibility_status: eligibility.value.eligibility }, { aggregateId: id, subjectPractitionerId: p.value.id });
      return e.ok ? ok({ workAuthorisationId: id, versionNo, eligibilityStatus: eligibility.value.eligibility }) : e;
    });
  },
});

async function emitAvailability(ctx: CommandContext, practitionerId: string, hoursBand: string | null, minRateChanged: boolean): Promise<Result<EmittedEvent>> {
  return ctx.emit(ProfileAvailabilityChanged, { practitioner_id: tid('prc', practitionerId), hours_band: hoursBand, min_rate_changed: minRateChanged }, { aggregateId: practitionerId, subjectPractitionerId: practitionerId });
}

/** profile.SetAvailability (E-04, E-47): a forecast input, never a schedule (C20). */
export const SetAvailability = defineCommand({
  name: 'profile.SetAvailability',
  input: z.object({
    hoursBand: z.enum(HOURS_BANDS).nullable(),
    // The practitioner's own availability zone, chosen in E-04 and corrigible on the same screen, so it is
    // refused rather than coerced: UTC would silently move the working windows they just drew. Two checks, not
    // one — this rule is what `Intl` can resolve for every renderer, and `isKnownTimeZone` below is what
    // Postgres can resolve for `at time zone`; neither set is a superset of the other.
    timeZone: timeZoneSchema,
    startOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
    workingWindowsMask: z.number().int().min(0).max(2_097_151).nullable().default(null),
    preferredEngagementTypes: z.array(z.enum(ENGAGEMENT_TYPES)).max(4).default([]),
  }),
  output: z.object({ saved: z.literal(true) }),
  consequential: false,
  errors: [PROFILE_ERRORS.timeZoneInvalid.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    if (!(await isKnownTimeZone(ctx.tx, input.timeZone))) return fail(PROFILE_ERRORS.timeZoneInvalid);
    return ctx.asWriter('profile', async (w) => {
      await updateAvailability(w, p.value.id, { ...input, preferredEngagementTypes: [...new Set(input.preferredEngagementTypes)] });
      const e = await emitAvailability(ctx, p.value.id, input.hoursBand, false);
      return e.ok ? ok({ saved: true as const }) : e;
    });
  },
});

/** profile.SetPrivateMinimumRate (E-04, E-47): private; the event says only that it changed (PRF-13). */
export const SetPrivateMinimumRate = defineCommand({
  name: 'profile.SetPrivateMinimumRate',
  input: z.object({ amountMinor: z.string().regex(/^(0|[1-9][0-9]{0,15})$/).nullable(), currency: z.string().regex(/^[A-Z]{3}$/).nullable() }),
  output: z.object({ saved: z.literal(true) }),
  consequential: false,
  errors: [PROFILE_ERRORS.currencyInvalid.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    if ((input.amountMinor === null) !== (input.currency === null)) return fail(PROFILE_ERRORS.currencyInvalid);
    if (input.currency !== null && !(await currencyActive(ctx.tx, input.currency))) return fail(PROFILE_ERRORS.currencyInvalid);
    const a = await findAvailability(ctx.tx, p.value.id);
    return ctx.asWriter('profile', async (w) => {
      await setMinimumRate(w, p.value.id, input.amountMinor === null ? null : BigInt(input.amountMinor), input.currency);
      const e = await emitAvailability(ctx, p.value.id, a?.hoursBand ?? null, true);
      return e.ok ? ok({ saved: true as const }) : e;
    });
  },
});

/** profile.PauseLookingForWork (E-47 "Pause new offers"): `until` in the future, within `profile.max_pause_days`. */
export const PauseLookingForWork = defineCommand({
  name: 'profile.PauseLookingForWork',
  input: z.object({ until: z.iso.datetime({ offset: true }), reason: z.enum(PAUSE_REASONS) }),
  output: z.object({ pausedUntil: z.string() }),
  consequential: false,
  errors: [PROFILE_ERRORS.pauseTooLong.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    const max = await numberParam(ctx, 'profile.max_pause_days');
    if (!max.ok) return max;
    const check = checkPause(input.until, ctx.now, max.value.value);
    if (check !== 'ok') return fail({ ...PROFILE_ERRORS.pauseTooLong, details: { reason: check, maxDays: max.value.value } });
    return ctx.asWriter('profile', async (w) => {
      await setPause(w, p.value.id, input.until, input.reason);
      const e = await ctx.emit(ProfileLookingForWorkPaused, { practitioner_id: tid('prc', p.value.id), until: input.until }, { aggregateId: p.value.id, subjectPractitionerId: p.value.id });
      return e.ok ? ok({ pausedUntil: input.until }) : e;
    });
  },
});

async function resume(ctx: CommandContext, w: DbTransaction, practitionerId: string, until: string | null): Promise<Result<EmittedEvent>> {
  await setPause(w, practitionerId, null, null);
  return ctx.emit(ProfileLookingForWorkResumed, { practitioner_id: tid('prc', practitionerId), until }, { aggregateId: practitionerId, subjectPractitionerId: practitionerId });
}

/** profile.ResumeLookingForWork (practitioner, or the system at `until`). */
export const ResumeLookingForWork = defineCommand({
  name: 'profile.ResumeLookingForWork',
  input: z.object({}),
  output: z.object({ resumed: z.literal(true) }),
  consequential: false,
  errors: [PROFILE_ERRORS.notPaused.code],
  authorize: isSystemOrOwn(),
  handler: async (ctx) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    const a = await findAvailability(ctx.tx, p.value.id);
    if (!a?.lookingPausedUntil) return fail(PROFILE_ERRORS.notPaused);
    return ctx.asWriter('profile', async (w) => {
      const e = await resume(ctx, w, p.value.id, a.lookingPausedUntil?.toISOString() ?? null);
      return e.ok ? ok({ resumed: true as const }) : e;
    });
  },
});

/** Job `profile.resume_looking_for_work` (hourly): clears pauses whose `until` has passed. */
export const ResumeExpiredPauses = defineCommand({
  name: 'profile.ResumeExpiredPauses',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(200) }),
  output: z.object({ resumed: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, RESUME_LOOKING_JOB),
  handler: async (ctx, input) => {
    const due = await expiredPauses(ctx.tx, input.batchSize);
    return ctx.asWriter('profile', async (w) => {
      let n = 0;
      for (const d of due) {
        const p = await activePractitioner(w, d.practitionerId);
        if (!p.ok) continue;
        const e = await resume(ctx, w, d.practitionerId, d.until.toISOString());
        if (!e.ok) return e;
        n += 1;
      }
      return ok({ resumed: n });
    });
  },
});
