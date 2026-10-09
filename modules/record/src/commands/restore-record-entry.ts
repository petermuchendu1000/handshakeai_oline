/**
 * record.RestoreRecordEntry (19 §4.5 item 2, §4.10 item 3): an 18 remedy `restore_record_entry` or
 * `remove_review_from_record` re-derives the entry's facts (without the named review) and supersedes it with reason
 * `appeal_remedy`, authorised by the published appeal decision; `record.entry.superseded` carries the `remedy_id` so
 * 18 marks the remedy fulfilled. There is no other path that changes a final entry because of a decision (C11).
 */
import { defineCommand } from '@pantheons/kernel';
import { z } from 'zod';
import { findCurrentVersion } from '../infra/entries';
import { RECORD_ERRORS } from '../domain/errors';
import { validateAppealDecision } from './_ops/appeals';
import { fail, isAnySystem } from './_support';
import { runSupersede } from './supersede-record-entry';

export const RestoreRecordEntry = defineCommand({
  name: 'record.RestoreRecordEntry',
  input: z.object({
    remedyId: z.uuid(),
    appealDecisionDrId: z.uuid(),
    practitionerId: z.uuid(),
    targetLineageId: z.uuid(),
    excludeReviewIds: z.array(z.uuid()).max(50).optional(),
  }),
  output: z.object({ entryId: z.uuid(), supersededId: z.uuid(), versionNo: z.number().int() }),
  consequential: true,
  reasonFamily: 'RECORD',
  commitments: ['C4', 'C11'],
  errors: ['RECORD.AUTHORISING_DR_INVALID', 'RECORD.NO_CHANGE'],
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const entry = await findCurrentVersion(ctx.tx, input.targetLineageId);
    if (!entry || entry.practitioner_id !== input.practitionerId) return fail({ ...RECORD_ERRORS.authorisingDrInvalid, details: { reason: 'target_not_owned' } });
    const valid = await validateAppealDecision(ctx, input.appealDecisionDrId, input.practitionerId);
    if (!valid.ok) return valid;
    return runSupersede(ctx, {
      lineageId: input.targetLineageId,
      reason: 'appeal_remedy',
      authorisedByDrId: input.appealDecisionDrId,
      remedyId: input.remedyId,
      ...(input.excludeReviewIds ? { excludeReviewIds: input.excludeReviewIds } : {}),
    });
  },
});
