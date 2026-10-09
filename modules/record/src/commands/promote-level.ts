/**
 * record.PromoteLevel (19 §3.11, §4.7; C18): automatic levels only (Senior Practitioner, D-57), one rank at a time,
 * all criteria met at decision time, skipped while an `account` restriction is active. DR `LEVEL/promote_auto`.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { promoteAutomatically } from './_ops/promote';
import { fail, isAnySystem } from './_support';

export const PromoteLevel = defineCommand({
  name: 'record.PromoteLevel',
  input: z.object({ practitionerId: z.uuid(), fieldId: z.uuid(), criteriaVersionId: z.uuid() }),
  output: z.object({ levelAssignmentId: z.uuid(), toLevel: z.string() }),
  consequential: true,
  reasonFamily: 'LEVEL',
  commitments: ['C18'],
  errors: ['RECORD.CRITERIA_NOT_MET', 'RECORD.NOT_AUTOMATIC_LEVEL'],
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const r = await promoteAutomatically(ctx, input.practitionerId, input.fieldId, input.criteriaVersionId);
    if (!r.ok) return r;
    if (!r.value.promoted) return fail(r.value.reason === 'deferred_restriction' ? RECORD_ERRORS.accountRestricted : RECORD_ERRORS.criteriaNotMet);
    return ok({ levelAssignmentId: r.value.levelAssignmentId, toLevel: r.value.to });
  },
});
