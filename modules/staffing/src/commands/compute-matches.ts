/**
 * staffing.ComputeMatches (14 §3.7, §4.5; job `staffing.compute_matches`, A-08 "Re-run"). One run per engagement
 * under the published policy: every gate for every admitted member of the field panel (no short circuit), tiers for
 * the eligible, lexicographic order, bounded composition and idle-floor promotions, reasons. The input snapshot is
 * stored with the run and hashed into `input_sha256`, so ReplayMatchRun returns identical ranks (I-14). A proposal
 * for a human: no offer is sent here (F7). Fails closed: a must row missing from the listing (I-15), stale
 * features, or an unavailable eligibility query fail the run and keep the previous one.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingMatchRunCompleted } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { either, isSystemActor, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { canonicalSha256 } from '../domain/hash';
import { inPool, mustRowsNotOnListing, runMatching, type RunInputs, type TaskFamilyFact } from '../domain/matching';
import { matchInput, specSnapshot } from '../domain/snapshots';
import { readNumber } from '../infra/db';
import { callExternal, PayGetReferenceFxRate, VettingCheckEligibility } from '../infra/external';
import { poolFeatures } from '../infra/features-repo';
import { completeRun, engagementLoad, failRun, insertCandidates, insertRun, insertRunInputs, latestRun, liveEngagementsOf, supersedePrevious } from '../infra/matching-repo';
import { staffCan } from '../infra/scope';
import { confirmedSpec, requirementsOf, targetsOf } from '../infra/specs-repo';
import { engagementOf, loadPolicy, loadTerms } from './_match-inputs';

const TRIGGERS = ['engagement_opened', 'spec_confirmed', 'place_freed', 'scheduled', 'manual'] as const;

export const ComputeMatches = defineCommand({
  name: 'staffing.ComputeMatches',
  input: z.object({ engagementId: z.uuid(), trigger: z.enum(TRIGGERS).default('manual') }),
  output: z.object({ matchRunId: z.uuid().nullable(), status: z.enum(['completed', 'failed']), eligibleN: z.number().int(), placesOpen: z.number().int(), errorCode: z.string().nullable() }),
  consequential: false,
  errors: [STAFFING_ERRORS.specMustNotOnListing.code, STAFFING_ERRORS.featuresStale.code, STAFFING_ERRORS.engagementNotOpen.code, STAFFING_ERRORS.runInProgress.code, STAFFING_ERRORS.dependency.code],
  authorize: either(isSystemActor, staff('delivery_lead', 'supply_ops')),
  handler: async (ctx, input) => {
    const terms = await loadTerms(ctx, input.engagementId);
    if (!terms.ok) return terms;
    const t = terms.value;
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'matching:read', t.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    if (t.status !== 'open') return fail(STAFFING_ERRORS.engagementNotOpen);
    const policy = await loadPolicy(ctx);
    if (!policy.ok) return policy;
    const maxAgeHours = await readNumber(ctx, 'staffing.features_max_age_hours');
    if (!maxAgeHours.ok) return maxAgeHours;

    const spec = await confirmedSpec(ctx.tx, t.projectId);
    const specRows = spec ? await requirementsOf(ctx.tx, spec.id) : [];
    const targets = spec ? await targetsOf(ctx.tx, spec.id) : [];
    const engagement = await engagementOf(ctx, t);
    const specSnap = specSnapshot(spec, specRows.map((r) => ({ strength: r.strength, criterion: r.criterion })), targets, t.places);
    const load = await engagementLoad(ctx.tx, t.engagementId);
    const placesOpen = Math.max(0, t.places - load.live - load.reserved);

    // Pool, freshness, eligibility and FX are read before the run row exists; failures still leave a `failed` run.
    let failure: string | null = null;
    if (mustRowsNotOnListing(engagement, specSnap).length > 0) failure = STAFFING_ERRORS.specMustNotOnListing.code;
    const features = (await poolFeatures(ctx.tx, engagement.panelIds)).filter((f) => inPool(f));
    const cutoff = Date.parse(ctx.now) - maxAgeHours.value * 3_600_000;
    if (failure === null && features.some((f) => Date.parse(f.refreshedAt) < cutoff || Object.values(f.sourceVersions).some((v) => v.ok === false))) {
      failure = STAFFING_ERRORS.featuresStale.code;
    }
    const countryEligible: Record<string, boolean> = {};
    for (const country of [...new Set(features.map((f) => f.countryCode).filter((c): c is string => c !== null))].sort()) {
      if (failure !== null) break;
      const e = await callExternal(ctx, VettingCheckEligibility, { countryCode: country });
      if (!e.ok) failure = STAFFING_ERRORS.dependency.code;
      else countryEligible[country] = e.value.eligibility === 'eligible';
    }
    const fxPpm: Record<string, number> = {};
    for (const cur of [...new Set(features.map((f) => f.privateMinimum?.currency).filter((c): c is string => c !== undefined && c !== t.rate.currency))].sort()) {
      const fx = await callExternal(ctx, PayGetReferenceFxRate, { from: cur, to: t.rate.currency });
      if (fx.ok) fxPpm[cur] = fx.value.ratePpm; // missing ⇒ ambiguous ⇒ counted as below the minimum (G8)
    }
    // Concurrent task families of live placements on other engagements (G13); unknown terms count as no family.
    const lives = await liveEngagementsOf(ctx.tx, features.map((f) => f.practitionerId));
    const familyOf = new Map<string, TaskFamilyFact | null>();
    for (const l of lives) {
      if (familyOf.has(l.engagementId) || l.engagementId === t.engagementId) continue;
      const other = await loadTerms(ctx, l.engagementId);
      familyOf.set(l.engagementId, other.ok && other.value.taskFamily ? { labOrgId: other.value.labOrgId, sector: other.value.sectorLabel, taskFamily: other.value.taskFamily } : null);
    }

    if (await latestRun(ctx.tx, t.engagementId, ['running'])) return fail(STAFFING_ERRORS.runInProgress);
    return ctx.asWriter('staffing', async (w) => {
      const runId = await insertRun(w, { labOrgId: t.labOrgId, engagementId: t.engagementId, projectId: t.projectId, panelSpecId: spec?.id ?? null, policyVersionId: policy.value.versionId, trigger: input.trigger, placesOpen, startedAt: ctx.now });
      if (failure !== null) {
        await failRun(w, runId, failure, ctx.now);
        return ok({ matchRunId: runId, status: 'failed' as const, eligibleN: 0, placesOpen, errorCode: failure });
      }
      const mix: Record<string, number> = {};
      const inputs: RunInputs = {
        engagement,
        spec: specSnap,
        policy: policy.value,
        context: { runId, now: ctx.now, countryEligible, fxPpm },
        placesOpen,
        mix,
        candidates: features.map((f) =>
          matchInput(f, t.fieldId, load.byPractitioner.get(f.practitionerId), lives.filter((l) => l.practitionerId === f.practitionerId).map((l) => familyOf.get(l.engagementId) ?? null).filter((x): x is TaskFamilyFact => x !== null)),
        ),
      };
      const result = runMatching(inputs);
      await insertCandidates(w, t.labOrgId, runId, result.candidates);
      await insertRunInputs(w, runId, t.labOrgId, inputs, canonicalSha256(inputs));
      await completeRun(w, runId, { inputSha256: result.inputSha256, evaluatedN: result.evaluatedN, eligibleN: result.eligibleN, gateFailureCounts: result.gateFailureCounts, at: ctx.now });
      await supersedePrevious(w, t.engagementId, runId);
      const e = await ctx.emit(
        StaffingMatchRunCompleted,
        { match_run_id: formatTypedId('mrn', runId), engagement_id: formatTypedId('eng', t.engagementId), eligible_n: result.eligibleN, places_open: placesOpen },
        { aggregateId: runId, tenantId: t.labOrgId },
      );
      return e.ok ? ok({ matchRunId: runId, status: 'completed' as const, eligibleN: result.eligibleN, placesOpen, errorCode: null }) : e;
    });
  },
});
