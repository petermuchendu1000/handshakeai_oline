/**
 * staffing.ComposeOffer (14 §3.9, §4.6; A-08 composer). Draft offers with revision 1 from 13's engagement terms, the
 * composer's upward-only overrides and 17's worked wind-down example; the C3 "pays less" comparison is stored on the
 * revision (I-10). Either matched candidates of the latest run or one practitioner with a `MATCH-SKIP/*` manual
 * reason (F7). Never a lab command (C20).
 */
import { defineCommand, fail, newRefCode, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { paysLess, SKIP_REASON_CODES, termOverridesSchema } from '../domain/offers';
import { readNumber, sha256Text } from '../infra/db';
import { findCandidate, latestRun } from '../infra/matching-repo';
import { insertOffer, insertRevision, offersOfEngagement, placementHistory, termsHash } from '../infra/offers-repo';
import { staffCan } from '../infra/scope';
import { loadTerms } from './_match-inputs';
import { composeTerms } from './_terms';
import { todayIn } from './_shared';

export const ComposeOffer = defineCommand({
  name: 'staffing.ComposeOffer',
  input: z
    .object({
      engagementId: z.uuid(),
      matchCandidateIds: z.array(z.uuid()).max(200).default([]),
      manual: z.object({ practitionerId: z.uuid(), reasonCode: z.enum(SKIP_REASON_CODES), note: z.string().trim().min(1).max(1000).nullable().default(null) }).nullable().default(null),
      termOverrides: termOverridesSchema.default({}),
    })
    .refine((v) => (v.matchCandidateIds.length > 0) !== (v.manual !== null), { path: ['matchCandidateIds'] }),
  output: z.object({ offerIds: z.array(z.uuid()) }),
  consequential: false,
  errors: [STAFFING_ERRORS.engagementNotOpen.code, STAFFING_ERRORS.windDownUnavailable.code, STAFFING_ERRORS.conflict.code],
  authorize: staff('delivery_lead', 'supply_ops'),
  handler: async (ctx, input) => {
    const terms = await loadTerms(ctx, input.engagementId);
    if (!terms.ok) return terms;
    const t = terms.value;
    if (!(await staffCan(ctx.tx, 'offers:write', t.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    if (t.status !== 'open') return fail(STAFFING_ERRORS.engagementNotOpen);
    const composed = await composeTerms(ctx, t, input.termOverrides, todayIn(ctx, t.timeZone));
    if (!composed.ok) return composed;
    const lookback = await readNumber(ctx, 'staffing.pays_less_lookback_days');
    if (!lookback.ok) return lookback;
    const run = await latestRun(ctx.tx, input.engagementId);
    const targets: { practitionerId: string; matchCandidateId: string | null }[] = [];
    for (const id of input.matchCandidateIds) {
      const c = await findCandidate(ctx.tx, id);
      if (!c || c.matchRunId !== run?.id || c.eligibility !== 'eligible' || (c.status !== 'proposed' && c.status !== 'skipped')) return fail({ ...STAFFING_ERRORS.conflict, details: { matchCandidateId: id } });
      targets.push({ practitionerId: c.practitionerId, matchCandidateId: c.id });
    }
    if (input.manual) targets.push({ practitionerId: input.manual.practitionerId, matchCandidateId: null });
    const open = new Set((await offersOfEngagement(ctx.tx, input.engagementId)).filter((o) => ['draft', 'sent', 'accepted'].includes(o.status)).map((o) => o.practitionerId));
    if (targets.some((x) => open.has(x.practitionerId))) return fail({ ...STAFFING_ERRORS.conflict, details: { reason: 'open_offer_exists' } });
    const offerIds: string[] = [];
    const sha = await termsHash(ctx.tx, composed.value);
    for (const target of targets) {
      const cmp = paysLess(composed.value, t.fieldId, await placementHistory(ctx.tx, target.practitionerId), todayIn(ctx), lookback.value);
      const written = await ctx.asWriter('staffing', async (w) => {
        const offerId = await insertOffer(w, {
          ref: newRefCode('OF'), labOrgId: t.labOrgId, engagementId: t.engagementId, projectId: t.projectId, practitionerId: target.practitionerId,
          matchCandidateId: target.matchCandidateId, manualReasonCode: target.matchCandidateId === null ? (input.manual?.reasonCode ?? null) : null,
          belowPrivateMinimum: false, belowMinimumReasonSha256: null,
        });
        await insertRevision(w, {
          labOrgId: t.labOrgId, offerId, revisionNo: 1, terms: composed.value, termsSha256: sha, changedFields: [], changeReasonSha256: null,
          paysLess: cmp.paysLess, comparedPlacementId: cmp.comparedPlacementId, comparedRateMinor: cmp.comparedRateMinor, windDownExampleMinor: composed.value.ending.windDownExampleMinor,
        });
        await ctx.recordAudit({ action: 'create', objectType: 'offer', objectId: offerId, labOrgId: t.labOrgId, subjectPractitionerId: target.practitionerId, details: { manual: target.matchCandidateId === null, ...(input.manual?.note ? { note_sha256: await sha256Text(w, input.manual.note) } : {}) } });
        return offerId;
      });
      offerIds.push(written);
    }
    return ok({ offerIds });
  },
});
