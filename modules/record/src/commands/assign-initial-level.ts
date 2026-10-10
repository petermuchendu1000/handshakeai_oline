/**
 * record.AssignInitialLevel (19 §3.11; C18): on `staffing.panel_membership.admitted` the practitioner holds
 * `practitioner` in the panel's field. DR `LEVEL/initial` (a favourable system action), a level entry, and
 * `record.level.changed`. Idempotent per practitioner and field.
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { holderName } from '../infra/issue-code';
import { findCurrentLevel } from '../infra/levels';
import { decide } from './_ops/decisions';
import { fieldLabelOf, writeLevelChange } from './_ops/levels';
import { isAnySystem } from './_support';

export const AssignInitialLevel = defineCommand({
  name: 'record.AssignInitialLevel',
  input: z.object({ practitionerId: z.uuid(), fieldId: z.uuid(), membershipId: z.uuid() }),
  output: z.object({ levelAssignmentId: z.uuid().nullable(), created: z.boolean() }),
  consequential: false,
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const existing = await findCurrentLevel(ctx.tx, input.practitionerId, input.fieldId);
    if (existing) return ok({ levelAssignmentId: existing.level_assignment_id, created: false });
    const name = await holderName(ctx, input.practitionerId);
    const fieldLabel = await fieldLabelOf(ctx, input.fieldId);
    return ctx.asWriter('record', async (w) => {
      const dr = await decide(ctx, {
        action: 'LEVEL/initial',
        reasonCode: 'LEVEL/panel_admission',
        reasoning: 'Initial level Practitioner on admission to the field panel, as the published ladder sets.',
        subject: { type: 'level_change', id: input.membershipId },
        subjectPractitionerId: input.practitionerId,
        commitments: ['C18'],
        proposedByRule: 'record.ladder.initial',
      });
      if (!dr.ok) return dr;
      const a = await writeLevelChange(ctx, w, {
        practitionerId: input.practitionerId,
        fieldId: input.fieldId,
        from: null,
        to: 'practitioner',
        direction: 'initial',
        source: 'panel_admission',
        criteriaVersionId: null,
        applicationId: null,
        drId: toUuid(dr.value.decisionRecordId),
        authorisedByDrId: null,
        remedyId: null,
        criteriaSummary: [],
        holderName: name,
        fieldLabel,
      });
      if (!a.ok) return a;
      return ok({ levelAssignmentId: a.value.id, created: true });
    });
  },
});
