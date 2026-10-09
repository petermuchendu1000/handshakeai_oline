/**
 * staffing.RefreshCandidateFeatures (14 §5.1, §5.4 `refreshFeatures`, job `staffing.refresh_candidate_features`):
 * re-reads one practitioner's facts from the owning modules' queries (11, 12, 18, 19, 25) and this module's own
 * offers, placements and memberships, then upserts the projection. A source that fails keeps its previous values and
 * is marked stale in `source_versions` (match runs then fail closed on stale rows, §4.5.1). Event-carried facts
 * (training and calibration completed, MFA enrolled, deletion cooling-off) arrive as `delta`.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { callExternal, OpsGetProtectedOptIn, ProfileGetMatchingFacts, RecordGetLevel, StandingGetOfferRestriction, VettingListQualificationResults, WorkListCompletedTraining } from '../infra/external';
import { findFeatures, ownFacts, upsertFeatures, type FeaturesRow } from '../infra/features-repo';

export const RefreshCandidateFeatures = defineCommand({
  name: 'staffing.RefreshCandidateFeatures',
  input: z.object({
    practitionerId: z.uuid(),
    causationEventId: z.uuid().nullable().default(null),
    delta: z
      .object({
        trainedStandardId: z.uuid().optional(),
        calibratedStandardId: z.uuid().optional(),
        mfaEnrolled: z.boolean().optional(),
        deletionPending: z.boolean().optional(),
      })
      .default({}),
  }),
  output: z.object({ refreshed: z.boolean(), staleSources: z.array(z.string()) }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const previous = await findFeatures(ctx.tx, input.practitionerId);
    const stale: string[] = [];
    const versions: FeaturesRow['sourceVersions'] = { ...(previous?.sourceVersions ?? {}) };
    const mark = (module: string, okay: boolean, extra: Record<string, unknown> = {}) => {
      versions[module] = { ...(versions[module] ?? {}), ...extra, as_of: okay ? ctx.now : (versions[module]?.as_of ?? ctx.now), ok: okay, event_id: input.causationEventId };
      if (!okay) stale.push(module);
    };

    const profile = await callExternal(ctx, ProfileGetMatchingFacts, { practitionerId: input.practitionerId });
    mark('profile', profile.ok, profile.ok ? { identity_verified_on: profile.value.identityVerifiedOn } : {});
    // Without 11's facts there is nothing to match on: no row is created from guesses.
    if (!profile.ok && previous === null) return ok({ refreshed: false, staleSources: stale });
    const bands = await callExternal(ctx, VettingListQualificationResults, { practitionerId: input.practitionerId });
    mark('vetting', bands.ok);
    const level = await callExternal(ctx, RecordGetLevel, { practitionerId: input.practitionerId });
    mark('record', level.ok);
    const restriction = await callExternal(ctx, StandingGetOfferRestriction, { practitionerId: input.practitionerId });
    mark('standing', restriction.ok);
    const protectedSettings = await callExternal(ctx, OpsGetProtectedOptIn, { practitionerId: input.practitionerId });
    mark('ops', protectedSettings.ok);
    const training = await callExternal(ctx, WorkListCompletedTraining, { practitionerId: input.practitionerId });
    mark('work', training.ok);
    const own = await ownFacts(ctx.tx, input.practitionerId, ctx.now);

    const p = profile.ok ? profile.value : null;
    const prev = previous;
    const d = input.delta;
    const free = (p?.availableWeeklySeconds ?? prev?.availableWeeklySeconds ?? 0) - own.committed;
    const row: FeaturesRow = {
      practitionerId: input.practitionerId,
      practitionerStatus: p?.status ?? prev?.practitionerStatus ?? 'active',
      countryCode: p ? p.countryCode : (prev?.countryCode ?? null),
      timeZone: p ? p.timeZone : (prev?.timeZone ?? null),
      fields: p ? p.fields : (prev?.fields ?? []),
      verifiedCredentials: p ? p.verifiedCredentials : (prev?.verifiedCredentials ?? []),
      languages: p ? p.languages : (prev?.languages ?? []),
      workAuthorisationCountries: p ? p.workAuthorisationCountries : (prev?.workAuthorisationCountries ?? []),
      // A new row with 19 unavailable starts at the first level of the ladder: a level can only exclude (G2 needs_level).
      level: level.ok && level.value.headline ? level.value.headline.levelCode : (prev?.level ?? 'practitioner'),
      qualificationBands: bands.ok
        ? bands.value.items.filter((b: { bandCode: string | null }) => b.bandCode !== null).map((b: { qualificationId: string; bandCode: string | null; issuedAt: string }) => ({ qualificationId: b.qualificationId, band: b.bandCode as string, issuedAt: b.issuedAt }))
        : (prev?.qualificationBands ?? []),
      trainedStandardIds: [...new Set([...(prev?.trainedStandardIds ?? []), ...(training.ok ? training.value.map((t) => t.standardVersionId) : []), ...(d.trainedStandardId ? [d.trainedStandardId] : [])])].sort(),
      calibratedStandardIds: [...new Set([...(prev?.calibratedStandardIds ?? []), ...(d.calibratedStandardId ? [d.calibratedStandardId] : [])])],
      availableWeeklySeconds: p ? p.availableWeeklySeconds : (prev?.availableWeeklySeconds ?? null),
      committedWeeklySeconds: own.committed,
      availableFromOn: p ? p.availableFromOn : (prev?.availableFromOn ?? null),
      privateMinimum: p ? p.privateMinimum : (prev?.privateMinimum ?? null),
      lookingForWorkPausedUntil: p ? p.lookingForWorkPausedUntil : (prev?.lookingForWorkPausedUntil ?? null),
      offerRestricted: restriction.ok ? restriction.value.offerRestricted : (prev?.offerRestricted ?? false),
      restrictionReviewRef: restriction.ok ? restriction.value.accountReviewRef : (prev?.restrictionReviewRef ?? null),
      protectedCategories: protectedSettings.ok ? protectedSettings.value.categories : (prev?.protectedCategories ?? []),
      protectedSteppedAwayUntil: protectedSettings.ok ? protectedSettings.value.steppedAwayUntil : (prev?.protectedSteppedAwayUntil ?? null),
      declaredConflicts: p ? p.declaredConflicts : (prev?.declaredConflicts ?? []),
      mfaEnrolled: d.mfaEnrolled ?? prev?.mfaEnrolled ?? false,
      isDeletionPending: d.deletionPending ?? prev?.isDeletionPending ?? false,
      admittedPanelIds: own.admittedPanelIds,
      firstAdmittedAt: own.firstAdmittedAt,
      lastOfferedAt: own.lastOfferedAt,
      offersLast30d: own.offersLast30d,
      idleSince: own.admittedPanelIds.length > 0 && free > 0 ? (own.lastOfferedAt ?? own.firstAdmittedAt) : null,
      identityVerifiedOn: p ? p.identityVerifiedOn : (prev?.identityVerifiedOn ?? null),
      sourceVersions: versions,
      refreshedAt: ctx.now,
    };
    await ctx.asWriter('staffing', (w) => upsertFeatures(w, row));
    return ok({ refreshed: true, staleSources: stale });
  },
});
