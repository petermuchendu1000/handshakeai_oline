/**
 * Background checks (11 §3.6; E-10, v1; behind flag `profile.background_checks`; C1, C4, D-20). The provider is chosen
 * by an ADR not yet written (02 row 34): consent is recorded and the provider session starts once an adapter exists.
 * Adverse outcomes never end anything here: they go to 18's account review with the legal pre-adverse notice (C4).
 */
import { defineCommand, fail, isSystem, ok, toUuid } from '@pantheons/kernel';
import { ProfileBackgroundCheckCompleted, ProfileBackgroundCheckDeclined, ProfileBackgroundCheckExpired, ProfileBackgroundCheckRequired, ProfileBackgroundCheckStarted } from '@pantheons/contracts/profile';
import { z } from 'zod';
import { CONSENT_SECTIONS, nextBgcStatus, reusableClear } from '../domain/background-check';
import { PROFILE_REASON_CODES } from '../domain/credentials';
import { PROFILE_ERRORS } from '../domain/errors';
import { expiredClearChecks, findBgc, findBgcByProviderRef, insertBgc, listBgc, setBgc } from '../infra/verification-repo';
import { isOwnPractitioner, isOwnRowsOfStaff, isStaffWith, staffCan } from './authorize';
import { activePractitioner, ownActivePractitioner, tid, utcDate } from './support';

export const BACKGROUND_CHECKS_FLAG = 'profile.background_checks';
export const EXPIRE_BGC_JOB = 'profile.expire_background_checks';

const anyId = z.string().min(1).transform((v) => toUuid(v));

async function flagOn(ctx: { flags: { evaluate<K extends string>(keys: readonly K[]): Promise<Readonly<Record<K, boolean | string>>> } }): Promise<boolean> {
  const f = await ctx.flags.evaluate([BACKGROUND_CHECKS_FLAG]);
  return f[BACKGROUND_CHECKS_FLAG] === true;
}

const ref = (id: string, engagementId: string, status: string) => ({ background_check_id: tid('bgc', id), engagement_id: tid('eng', engagementId), status });

/** profile.RequireBackgroundCheck (consumer of `staffing.offer.accepted` when the engagement requires a check). */
export const RequireBackgroundCheck = defineCommand({
  name: 'profile.RequireBackgroundCheck',
  input: z.object({ practitionerId: anyId, engagementId: anyId, offerId: anyId.nullable() }),
  output: z.object({ backgroundCheckId: z.uuid().nullable(), outcome: z.enum(['required', 'reused', 'exists', 'flag_off']) }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    if (!(await flagOn(ctx))) return ok({ backgroundCheckId: null, outcome: 'flag_off' as const });
    const p = await activePractitioner(ctx.tx, input.practitionerId);
    if (!p.ok) return p;
    const rows = await listBgc(ctx.tx, p.value.id);
    if (reusableClear(rows, input.engagementId, utcDate(ctx.now))) return ok({ backgroundCheckId: null, outcome: 'reused' as const });
    return ctx.asWriter('profile', async (w) => {
      const id = await insertBgc(w, p.value.id, input.engagementId, input.offerId);
      if (id === null) return ok({ backgroundCheckId: null, outcome: 'exists' as const });
      const e = await ctx.emit(ProfileBackgroundCheckRequired, ref(id, input.engagementId, 'required'), { aggregateId: id, subjectPractitionerId: p.value.id });
      return e.ok ? ok({ backgroundCheckId: id, outcome: 'required' as const }) : e;
    });
  },
});

/** profile.StartBackgroundCheck (E-10): consent with the exact copy hash and the sections opened (no forced scroll). */
export const StartBackgroundCheck = defineCommand({
  name: 'profile.StartBackgroundCheck',
  input: z.object({ backgroundCheckId: z.uuid(), consentSectionsOpened: z.array(z.enum(CONSENT_SECTIONS)).max(3), consentCopySha256: z.string().regex(/^[0-9a-f]{64}$/), consented: z.literal(true) }),
  output: z.object({ status: z.literal('consented') }),
  consequential: false,
  errors: [PROFILE_ERRORS.consentRequired.code, PROFILE_ERRORS.backgroundChecksOff.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    if (!(await flagOn(ctx))) return fail(PROFILE_ERRORS.backgroundChecksOff);
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    const b = await findBgc(ctx.tx, input.backgroundCheckId);
    if (!b || b.practitionerId !== p.value.id) return fail(PROFILE_ERRORS.notFound);
    if (nextBgcStatus(b.status, 'consent') === null) return fail(PROFILE_ERRORS.invalidTransition);
    return ctx.asWriter('profile', async (w) => {
      await setBgc(w, b.id, { status: 'consented', consentSections: input.consentSectionsOpened, consentSha: input.consentCopySha256 });
      await ctx.recordAudit({ action: 'edit', objectType: 'background_check', objectId: b.id, subjectPractitionerId: p.value.id, details: { change: 'consented' } });
      const e = await ctx.emit(ProfileBackgroundCheckStarted, ref(b.id, b.engagementId, 'consented'), { aggregateId: b.id, subjectPractitionerId: p.value.id });
      return e.ok ? ok({ status: 'consented' as const }) : e;
    });
  },
});

/** profile.DeclineBackgroundCheck (E-10): other engagements are unaffected. */
export const DeclineBackgroundCheck = defineCommand({
  name: 'profile.DeclineBackgroundCheck',
  input: z.object({ backgroundCheckId: z.uuid() }),
  output: z.object({ status: z.literal('declined') }),
  consequential: false,
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    const b = await findBgc(ctx.tx, input.backgroundCheckId);
    if (!b || b.practitionerId !== p.value.id) return fail(PROFILE_ERRORS.notFound);
    if (nextBgcStatus(b.status, 'decline') === null) return fail(PROFILE_ERRORS.invalidTransition);
    return ctx.asWriter('profile', async (w) => {
      await setBgc(w, b.id, { status: 'declined' });
      const e = await ctx.emit(ProfileBackgroundCheckDeclined, ref(b.id, b.engagementId, 'declined'), { aggregateId: b.id, subjectPractitionerId: p.value.id });
      return e.ok ? ok({ status: 'declined' as const }) : e;
    });
  },
});

/** profile.ApplyBackgroundCheckResult (ACL): provider status updates and the result (`clear` or `review`). */
export const ApplyBackgroundCheckResult = defineCommand({
  name: 'profile.ApplyBackgroundCheckResult',
  input: z.object({ provider: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/), providerRef: z.string().min(1).max(200), status: z.enum(['submitted', 'in_progress', 'clear', 'review']), validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null) }),
  output: z.object({ status: z.string(), changed: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const b = await findBgcByProviderRef(ctx.tx, input.provider, input.providerRef);
    if (!b) return fail(PROFILE_ERRORS.notFound);
    const event = input.status === 'clear' ? 'result_clear' : input.status === 'review' ? 'result_review' : input.status;
    const next = nextBgcStatus(b.status, event);
    if (next === null) return ok({ status: b.status, changed: false });
    return ctx.asWriter('profile', async (w) => {
      const done = next === 'clear' || next === 'needs_review';
      await setBgc(w, b.id, { status: next, resultReceived: done, validUntil: next === 'clear' ? input.validUntil : null });
      if (done) {
        const e = await ctx.emit(ProfileBackgroundCheckCompleted, ref(b.id, b.engagementId, next), { aggregateId: b.id, subjectPractitionerId: b.practitionerId });
        if (!e.ok) return e;
      }
      return ok({ status: next, changed: true });
    });
  },
});

/**
 * profile.DecideBackgroundCheckReview (staff): `clear` with DR BGC/clear. An adverse route is 18's OpenAccountReview with
 * the legal pre-adverse notice, never this command (C4).
 */
export const DecideBackgroundCheckReview = defineCommand({
  name: 'profile.DecideBackgroundCheckReview',
  input: z.object({ backgroundCheckId: z.uuid(), outcome: z.literal('clear'), reasoning: z.string().trim().min(1).max(4000) }),
  output: z.object({ status: z.literal('clear') }),
  consequential: true,
  reasonFamily: 'BGC',
  errors: [PROFILE_ERRORS.evidenceRequired.code, PROFILE_ERRORS.conflictExcluded.code],
  authorize: isStaffWith('verification_officer'),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'background_checks:read'))) return fail({ code: 'PROFILE.FORBIDDEN', category: 'forbidden' });
    const b = await findBgc(ctx.tx, input.backgroundCheckId);
    if (!b) return fail(PROFILE_ERRORS.notFound);
    if (await isOwnRowsOfStaff(ctx.tx, ctx.actor.userId as string, b.practitionerId)) return fail(PROFILE_ERRORS.conflictExcluded);
    if (nextBgcStatus(b.status, 'review_clear') === null) return fail(PROFILE_ERRORS.invalidTransition);
    return ctx.asWriter('profile', async (w) => {
      const dr = await ctx.recordDecision({ action: 'BGC/clear', reasonCode: PROFILE_REASON_CODES.bgcClear, reasoning: input.reasoning, subject: { type: 'background_check', id: b.id }, subjectPractitionerId: b.practitionerId, commitments: ['C4'] });
      if (!dr.ok) return dr;
      await setBgc(w, b.id, { status: 'clear' });
      const e = await ctx.emit(ProfileBackgroundCheckCompleted, ref(b.id, b.engagementId, 'clear'), { aggregateId: b.id, subjectPractitionerId: b.practitionerId });
      return e.ok ? ok({ status: 'clear' as const }) : e;
    });
  },
});

/** Job `profile.expire_background_checks`: clear checks past `valid_until` → expired (11 §3.6). */
export const ExpireBackgroundChecks = defineCommand({
  name: 'profile.ExpireBackgroundChecks',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ expired: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, EXPIRE_BGC_JOB),
  handler: async (ctx, input) => {
    const due = await expiredClearChecks(ctx.tx, utcDate(ctx.now), input.batchSize);
    return ctx.asWriter('profile', async (w) => {
      for (const b of due) {
        await setBgc(w, b.id, { status: 'expired' });
        const e = await ctx.emit(ProfileBackgroundCheckExpired, ref(b.id, b.engagementId, 'expired'), { aggregateId: b.id, subjectPractitionerId: b.practitionerId });
        if (!e.ok) return e;
      }
      return ok({ expired: due.length });
    });
  },
});
