/**
 * Endings that need no batch preparation by a person (planned end, the practitioner's own request): a named
 * batch, one notice, the system or requester DR as the approval, then the issuing step. Shared by
 * IssuePlannedEndNotices and RequestPlacementEnd.
 */
import { fail, newRefCode, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { STAFFING_ERRORS } from '../domain/errors';
import { offerTermsSchema } from '../domain/offers';
import { sha256Text } from '../infra/db';
import { insertBatch, insertNotice, noticesWhere, setBatchStatus } from '../infra/endings-repo';
import { currentRevision, findOffer } from '../infra/offers-repo';
import type { PlacementRow } from '../infra/placements-repo';
import { issueOne } from './_endings';
import { decide } from './_shared';

export async function directEnding(ctx: CommandContext, p: PlacementRow, d: { reasonCode: 'ENG-END/engagement_complete' | 'ENG-END/practitioner_request'; kind: 'planned_end' | 'practitioner_request'; endOn: string; reasoning: string; templateVersionId: string; proposedByRule?: string }): Promise<Result<{ endingNoticeId: string; issued: boolean }>> {
  const live = await ctx.asWriter('staffing', (w) => noticesWhere(w, { placementId: p.id, statuses: ['pending', 'issued'] }));
  if (live.length > 0) return fail({ ...STAFFING_ERRORS.conflict, details: { reason: 'live_notice_exists' } });
  const offer = await ctx.asWriter('staffing', (w) => findOffer(w, p.offerId));
  const rev = offer ? await ctx.asWriter('staffing', (w) => currentRevision(w, offer)) : null;
  const terms = offerTermsSchema.safeParse(rev?.terms);
  if (!terms.success) return fail(STAFFING_ERRORS.validation);
  const contact = terms.data.contacts.engagementLeadStaffId;
  const dr = await decide(ctx, {
    action: d.reasonCode, reasonCode: d.reasonCode, reasoning: d.reasoning,
    subject: { type: 'placement', id: p.id }, subjectPractitionerId: p.practitionerId, labOrgId: p.labOrgId, commitments: ['C2'], ...(d.proposedByRule ? { proposedByRule: d.proposedByRule } : {}),
  });
  if (!dr.ok) return dr;
  const noticeId = await ctx.asWriter('staffing', async (w) => {
    const batchId = await insertBatch(w, {
      labOrgId: p.labOrgId, projectId: p.projectId, engagementId: p.engagementId, scope: 'named', cohortCriterion: null, reasonCode: d.reasonCode, reasoningSha256: await sha256Text(w, d.reasoning),
      proposedEndOn: d.endOn, requiresSecondApprover: false, totalWindDownMinor: '0', currency: p.currency, contactStaffId: contact, preparedBy: ctx.actor.userId ?? contact, templateVersionId: d.templateVersionId,
    });
    const id = await insertNotice(w, {
      ref: newRefCode('EN'), labOrgId: p.labOrgId, batchId, placementId: p.id, practitionerId: p.practitionerId, kind: d.kind, reasonCode: d.reasonCode, endOn: d.endOn,
      noticeDaysRequired: p.noticeDays, shortfallDays: 0, lostWeeklySeconds: null, expectedHoursBasis: 'offer_hours', expectedWeeklySecondsOffer: p.expectedWeeklySeconds,
      expectedWeeklySecondsTrailing: null, windDownMinor: '0', currency: p.currency, windDownCalcSha256: null, windDownRuleVersion: 'not_applicable', evidenceIds: [], contactStaffId: contact,
    });
    await setBatchStatus(w, batchId, ['draft'], 'approved', { approvalDrId: dr.value });
    await setBatchStatus(w, batchId, ['approved'], 'issuing');
    return { id, batchId };
  });
  const issued = await issueOne(ctx, noticeId.id);
  if (!issued.ok) return issued;
  await ctx.asWriter('staffing', (w) => setBatchStatus(w, noticeId.batchId, ['issuing'], issued.value.issued ? 'issued' : 'partially_blocked'));
  return ok({ endingNoticeId: noticeId.id, issued: issued.value.issued });
}
