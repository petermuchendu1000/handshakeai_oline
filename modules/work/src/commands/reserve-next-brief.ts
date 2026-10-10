/**
 * work.ReserveNextBrief (15 §4.1, X12, I11; E-23, W-06, W-07, E-15). Reserves the next brief on an engagement for
 * an eligible practitioner, atomically, pinning Standard version, brief-type version, configuration version,
 * estimate range and rate snapshot (X2, C3). Returns the practitioner's existing active brief first ("Continue
 * brief"), so double clicks and two tabs never reserve twice. "No briefs" is an ok empty result (W-07), never an
 * error. Every upstream fact is read synchronously and fails closed (AP11).
 */
import { addSeconds, defineCommand, fail, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { WORK_ERRORS } from '../domain/errors';
import { checkEligibility, isProjectionStale, protectedItemAllowed, slideReservation, type ProtectedSettings } from '../domain/reservation';
import { WorkBriefReserved } from '../events';
import { activeBriefsOn, ensureDraft, insertBrief, lockCandidateItems, reReserveBrief, takeSlot } from '../infra/briefs';
import { publishedConfig, refreshQueueCounts } from '../infra/catalogue';
import { findEligibility } from '../infra/eligibility';
import { readNumbers } from '../infra/parameters';
import { activeRestrictions, pinnedStandard, placementTerms, protectedAllowance, rateCard, WORKING_PLACEMENT } from '../infra/upstream';
import { isPractitioner, practitionerIdOf, typed } from './_shared';

/** How many queued candidates one reservation looks at before giving up on Protected skips. */
const CANDIDATE_WINDOW = 25;

export const ReserveNextBrief = defineCommand({
  name: 'work.ReserveNextBrief',
  input: z.object({ engagementId: z.uuid(), idempotencyKey: z.uuid() }),
  output: z.object({
    outcome: z.enum(['reserved', 'existing', 'none']),
    briefId: z.uuid().nullable(),
    emptyReason: z.enum(['no_items', 'all_reserved', 'protected_cap']).nullable(),
  }),
  consequential: false,
  errors: [
    WORK_ERRORS.notEligible.code,
    WORK_ERRORS.restricted.code,
    WORK_ERRORS.projectPaused.code,
    WORK_ERRORS.protectedOptInRequired.code,
    WORK_ERRORS.protectedCapReached.code,
    WORK_ERRORS.rateUnresolved.code,
    WORK_ERRORS.standardUnresolved.code,
    WORK_ERRORS.restrictionsUnavailable.code,
  ],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const pid = practitionerIdOf(ctx);
    const p = await readNumbers(ctx, ['work.reservation_window_minutes', 'work.max_active_briefs_per_engagement', 'work.eligibility_max_staleness_seconds']);
    if (!p.ok) return p;

    // §4.1 step 1: the existing active brief comes back first.
    const active = await activeBriefsOn(ctx.tx, pid, input.engagementId);
    if (active.length >= p.value['work.max_active_briefs_per_engagement'] && active[0]) {
      return ok({ outcome: 'existing' as const, briefId: active[0].id, emptyReason: null });
    }

    // Step 2: eligibility projection; restrictions read synchronously from 18 (35 R-096), both directions.
    let facts = await findEligibility(ctx.tx, pid, input.engagementId);
    if (facts === null || isProjectionStale(facts.updatedAt, ctx.now, p.value['work.eligibility_max_staleness_seconds'])) {
      if (facts?.placementId) {
        const placement = await placementTerms(ctx.query, ctx.tx, { placementId: facts.placementId, at: ctx.now });
        if (!placement.ok || !WORKING_PLACEMENT.has(placement.value.status)) return fail(WORK_ERRORS.notEligible);
        facts = { ...facts, readyAt: (placement.value.readyAt as typeof facts.readyAt) ?? facts.readyAt, updatedAt: ctx.now };
      } else {
        return fail(WORK_ERRORS.notEligible);
      }
    }
    const restrictions = await activeRestrictions(ctx.query, ctx.tx, { practitionerId: pid });
    if (!restrictions.ok) return fail({ ...WORK_ERRORS.restrictionsUnavailable, details: { cause: restrictions.code } });
    const blocking = restrictions.value.restrictions.filter((r) => r.scope === 'new_briefs' || r.scope === 'account' || (r.scope === 'engagement' && r.engagementId === input.engagementId));
    const endsAt = facts.endsOn === null ? null : addSeconds(`${facts.endsOn}T00:00:00.000Z` as never, 86_400);
    const eligible = checkEligibility(
      { placementStatus: facts.placementStatus, placementId: facts.placementId, readyAt: facts.readyAt, endsAt, projectPaused: facts.projectPaused, protectiveLockActive: facts.protectiveLockActive, updatedAt: facts.updatedAt },
      { blocksNewBriefs: blocking.length > 0, restrictionIds: blocking.map((r) => r.restrictionId) },
      'production',
      ctx.now,
    );
    if (!eligible.ok) {
      const code = eligible.reason === 'RESTRICTED' ? WORK_ERRORS.restricted : eligible.reason === 'PROJECT_PAUSED' ? WORK_ERRORS.projectPaused : WORK_ERRORS.notEligible;
      return fail(code);
    }
    if (facts.lockedRateMinor === null || facts.rateUnit === null || facts.currency === null) return fail(WORK_ERRORS.rateUnresolved);

    return ctx.asWriter('work', async (w) => {
      // Step 3: the next item, SKIP LOCKED; Protected items only with opt-in and under the cap (X12).
      const candidates = await lockCandidateItems(w, 'engagement', input.engagementId, pid, CANDIDATE_WINDOW);
      if (candidates.length === 0) return ok({ outcome: 'none' as const, briefId: null, emptyReason: 'no_items' as const });
      const protectedByCategory = new Map<string, ProtectedSettings | null>();
      let skippedForCap = false;
      for (const item of candidates) {
        const config = await publishedConfig(w, 'engagement', input.engagementId, item.briefTypeId);
        if (!config) continue;
        if (item.protectedCategory !== null) {
          if (!protectedByCategory.has(item.protectedCategory)) {
            const s = await protectedAllowance(ctx.query, w, { practitionerId: pid, engagementId: input.engagementId, category: item.protectedCategory, estimateMaxSeconds: config.estimateMaxSeconds });
            protectedByCategory.set(item.protectedCategory, s.ok ? s.value : null);
          }
          const allowed = protectedItemAllowed(item.protectedCategory, protectedByCategory.get(item.protectedCategory) ?? null);
          if (allowed !== 'allowed') {
            if (allowed === 'cap_reached') skippedForCap = true;
            continue;
          }
        }

        // Step 5: Standard pin (13) and overrun cap (17); unresolvable means no brief (fail closed).
        const standard = await pinnedStandard(ctx.query, w, { engagementId: input.engagementId, at: ctx.now });
        if (!standard.ok) return fail({ ...WORK_ERRORS.standardUnresolved, details: { cause: standard.code } });
        const card = await rateCard(ctx.query, w, { purpose: 'production', briefTypeCode: config.briefTypeCode, at: ctx.now, estimateMaxSeconds: config.estimateMaxSeconds });
        if (!card.ok) return fail({ ...WORK_ERRORS.rateUnresolved, details: { cause: card.code } });

        const pins = {
          placementId: facts.placementId,
          briefTypeVersionId: config.briefTypeVersionId,
          briefConfigVersionId: config.id,
          standardVersionId: toUuid(standard.value.standardVersionId),
          estimateMinSeconds: config.estimateMinSeconds,
          estimateMaxSeconds: config.estimateMaxSeconds,
          rateMinor: facts.lockedRateMinor as string,
          rateUnit: facts.rateUnit as 'hour',
          currency: facts.currency as string,
          capSeconds: card.value.capSeconds,
          protectedCategory: item.protectedCategory,
          reservedAt: ctx.now,
          reservedUntil: slideReservation(ctx.now, p.value['work.reservation_window_minutes']),
        };
        const brief = item.returnedBriefId
          ? await reReserveBrief(w, item.returnedBriefId, pins)
          : await insertBrief(w, {
              ...pins,
              labOrgId: item.labOrgId,
              itemId: item.id,
              practitionerId: pid,
              purpose: 'production',
              role: 'author',
              slotNo: item.authoringsReserved + item.authoringsSubmitted + 1,
              engagementId: input.engagementId,
              qualificationAttemptId: null,
              calibrationRoundId: null,
            });
        if (!brief) continue;
        await takeSlot(w, item.id);
        await ensureDraft(w, brief);
        const emitted = await ctx.emit(
          WorkBriefReserved,
          {
            brief_id: typed.brief(brief.id),
            item_id: typed.item(item.id),
            purpose: brief.purpose,
            engagement_id: input.engagementId,
            standard_version_id: brief.standardVersionId,
            reserved_until: brief.reservedUntil,
          },
          { aggregateId: brief.id, tenantId: brief.labOrgId, subjectPractitionerId: pid },
        );
        if (!emitted.ok) return emitted;
        await refreshQueueCounts(w, input.engagementId, ctx.now);
        return ok({ outcome: 'reserved' as const, briefId: brief.id, emptyReason: null });
      }
      return ok({ outcome: 'none' as const, briefId: null, emptyReason: skippedForCap ? ('protected_cap' as const) : ('all_reserved' as const) });
    });
  },
});
