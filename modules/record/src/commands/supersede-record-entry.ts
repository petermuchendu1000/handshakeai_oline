/**
 * record.SupersedeRecordEntry (19 §3.1, §4.5; REC-2 `record.final_entry_immutable`): a final entry is corrected only
 * by a new version whose facts are RE-DERIVED from the owners' queries; there is no field-level edit (C11 "written
 * from facts, never typed by staff"). System reasons follow a challenge outcome, a superseding qualification result
 * or a named-credit change; the staff `data_correction` path needs `record:write` (qa_lead or delivery_lead), a
 * support ticket and a second approver. DR `RECORD/supersede`; new code, old code superseded.
 */
import { defineCommand, ok, type CommandContext, type Result, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { factsEqual } from '../domain/facts';
import { findCurrentVersion } from '../infra/entries';
import { holderName } from '../infra/issue-code';
import { VettingGetQualificationResult } from '../infra/upstream';
import { decide } from './_ops/decisions';
import { gatherEngagementFacts, supersedeEntry } from './_ops/entries';
import { fail, isAnySystem, isStaffWith } from './_support';

const REASONS = ['challenge_outcome', 'description_approved', 'named_credit_changed', 'appeal_remedy', 'data_correction'] as const;

export const supersedeInput = z.object({
  lineageId: z.uuid(),
  reason: z.enum(REASONS),
  authorisedByDrId: z.uuid().optional(),
  remedyId: z.uuid().optional(),
  ticketRef: z.string().regex(/^TK-[0-9A-HJKMNP-TV-Z]{4,8}$/).optional(),
  secondApproverUserId: z.uuid().optional(),
  /** A superseding qualification result (12 revised the result after a challenge). */
  qualificationResultId: z.uuid().optional(),
  /** Appeal remedy `remove_review_from_record`. */
  excludeReviewIds: z.array(z.uuid()).max(50).optional(),
});

export const SupersedeRecordEntry = defineCommand({
  name: 'record.SupersedeRecordEntry',
  input: supersedeInput,
  output: z.object({ entryId: z.uuid(), supersededId: z.uuid(), versionNo: z.number().int() }),
  consequential: true,
  reasonFamily: 'RECORD',
  commitments: ['C11'],
  errors: ['RECORD.ENTRY_NOT_FINAL', 'RECORD.NO_CHANGE', 'RECORD.SECOND_APPROVER_REQUIRED', 'RECORD.TICKET_REQUIRED', 'RECORD.UPSTREAM_UNAVAILABLE'],
  authorize: (actor, input) =>
    input.reason === 'data_correction' ? isStaffWith(actor, ['qa_lead', 'delivery_lead']) : isAnySystem(actor),
  handler: (ctx, input) => runSupersede(ctx, input),
});

type SupersedeInput = z.output<typeof supersedeInput>;
type SupersedeOutput = { entryId: string; supersededId: string; versionNo: number };

/** The supersession itself; RestoreRecordEntry runs it after validating the appeal DR. */
export async function runSupersede(ctx: CommandContext, input: SupersedeInput): Promise<Result<SupersedeOutput>> {
    if (input.reason === 'data_correction') {
      if (!input.ticketRef) return fail(RECORD_ERRORS.ticketRequired);
      if (!input.secondApproverUserId || input.secondApproverUserId === ctx.actor.userId) return fail(RECORD_ERRORS.secondApproverRequired);
    }
    const old = await findCurrentVersion(ctx.tx, input.lineageId);
    if (!old) return fail(RECORD_ERRORS.notFound);
    if (old.status !== 'final') return fail(RECORD_ERRORS.entryNotFinal);

    let facts: Record<string, unknown> = old.facts;
    let endedOn = old.ended_on;
    if (old.entry_type === 'engagement') {
      const bundle = await gatherEngagementFacts(ctx, old.source_id, input.excludeReviewIds ? { excludeReviewIds: input.excludeReviewIds } : {});
      if (!bundle.ok) return bundle;
      facts = bundle.value.facts;
      endedOn = bundle.value.endedOn ?? old.ended_on;
    } else if (old.entry_type === 'qualification') {
      const r = await ctx.query(VettingGetQualificationResult, ctx.tx, { resultId: input.qualificationResultId ?? old.source_id });
      if (!r.ok || !r.value?.result) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: r.ok ? 'result_not_found' : r.error.code } });
      facts = { ...old.facts, qualification_label: r.value.qualificationName, band_label: r.value.result.bandLabel, passed_on: r.value.result.issuedAt.slice(0, 10) };
    }
    if (factsEqual(facts, old.facts) && endedOn === old.ended_on) return fail(RECORD_ERRORS.noChange);
    const name = await holderName(ctx, old.practitioner_id);

    return ctx.asWriter('record', async (w) => {
      const dr = await decide(ctx, {
        action: 'RECORD/supersede',
        reasonCode: `RECORD/${input.reason}`,
        reasoning:
          input.reason === 'data_correction'
            ? `Record entry re-derived from corrected upstream facts under support ticket ${input.ticketRef}; the earlier version stays on file as superseded.`
            : `Record entry re-derived from upstream facts after ${input.reason.replace(/_/g, ' ')}; the earlier version stays on file as superseded.`,
        subject: { type: 'record_entry', id: old.lineage_id },
        subjectPractitionerId: old.practitioner_id,
        commitments: ['C11'],
        secondApproverUserId: input.secondApproverUserId ?? null,
        authorisedByDrId: input.authorisedByDrId ?? null,
        facts: input.ticketRef ? { ticket_ref: input.ticketRef } : {},
      });
      if (!dr.ok) return dr;
      const next = await supersedeEntry(ctx, w, {
        old,
        facts,
        endedOn,
        recordDescriptionId: old.record_description_id,
        descriptionState: old.description_state,
        reason: input.reason,
        drId: toUuid(dr.value.decisionRecordId),
        authorisedByDrId: input.authorisedByDrId ?? null,
        remedyId: input.remedyId ?? null,
        holderName: name,
      });
      if (!next.ok) return next;
      return ok({ entryId: next.value.id, supersededId: old.id, versionNo: next.value.version_no });
    });
}
