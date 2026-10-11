/**
 * vetting.ProposeEligibilityDecline (12 §5.1, §4.9; S-11; AP4). System. When the applicant's declared residence is
 * `not_possible` (or `not_yet` with a waitlist), drafts a decline (or waitlist) with reason
 * `APP/eligibility_jurisdiction` for a human to adopt; never decides.
 */
import { defineCommand, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { resolveEligibility } from '../domain/eligibility';
import { getApplication } from '../infra/applications-repo';
import { insertDraft, openDraftFor } from '../infra/decisions-repo';
import { currentEligibility } from '../infra/other-repos';
import { callUpstream, GetIdentitySummary } from '../infra/upstream';
import { applicationResult } from './decision-service';
import { isSystemFor } from './support';

export const ELIGIBILITY_RULE_VERSION = 'vetting.eligibility_rule.v1';

export const ProposeEligibilityDecline = defineCommand({
  name: 'vetting.ProposeEligibilityDecline',
  input: z.object({ applicationId: z.uuid(), countryCode: z.string().regex(/^[A-Z]{2}$/).optional() }),
  output: z.object({ drafted: z.boolean(), reason: z.string().nullable() }),
  consequential: false,
  errors: [],
  authorize: (actor) => isSystemFor(actor, ['vetting.reevaluate_jurisdiction', 'vetting.on_application_completed']),
  handler: (ctx, input) => proposeEligibilityDraft(ctx, input.applicationId, input.countryCode ?? null),
});

/** Drafts the eligibility-rule decision for one application (also used by the jurisdiction re-evaluation job). */
export async function proposeEligibilityDraft(ctx: CommandContext, applicationId: string, countryCode: string | null): Promise<Result<{ drafted: boolean; reason: string | null }>> {
  {
    const input = { countryCode: countryCode ?? undefined };
    const app = await getApplication(ctx.tx, applicationId);
    if (!app || app.status !== 'under_review') return ok({ drafted: false, reason: 'not_under_review' });
    if (await openDraftFor(ctx.tx, app.id)) return ok({ drafted: false, reason: 'draft_exists' });
    let country = input.countryCode ?? null;
    if (country === null) {
      // 11's `GetIdentitySummary` (published for 12), not a field of `GetReusableSteps`: the local copy's
      // invented `residenceCountryCode` meant this always answered `residence_unknown`.
      const identity = await callUpstream(ctx.query, ctx.tx, GetIdentitySummary, { practitionerId: app.practitionerId });
      country = identity.available ? identity.value.residenceCountry : null;
    }
    if (country === null) return ok({ drafted: false, reason: 'residence_unknown' });
    const answer = resolveEligibility(await currentEligibility(ctx.tx, country), country, null);
    if (!answer.listed || answer.eligibility === 'eligible') return ok({ drafted: false, reason: 'eligible_or_unlisted' });
    const outcome = answer.eligibility === 'not_yet' && answer.waitlistAllowed ? 'waitlist' : 'decline';
    const result = await applicationResult(ctx, app);
    await ctx.asWriter('vetting', (w) =>
      insertDraft(w, {
        applicationId: app.id, origin: 'eligibility_rule', ruleVersion: ELIGIBILITY_RULE_VERSION, remedyId: null, outcome, reasonCode: 'APP/eligibility_jurisdiction',
        reasoning: null, whatWouldChange: answer.expectedOn ? `We expect to be able to engage practitioners from your country from ${answer.expectedOn}.` : null,
        bandCode: result?.result.bandCode ?? null, qualificationResultId: result?.result.id ?? null, requestedItems: null, requiresSecondReview: false, preparedBy: null,
        previewSnapshotSha256: null, capacitySnapshot: null,
      }),
    );
    return ok({ drafted: true, reason: null });
  }
}
