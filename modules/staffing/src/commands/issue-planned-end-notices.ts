/**
 * staffing.IssuePlannedEndNotices, job `staffing.issue_planned_end_notices` (hourly, 14 §4.11): when
 * `planned_end_on − notice_days` is today or past in the placement's zone and no notice is live, the system issues a
 * `planned_end` notice (system DR `ENG-END/engagement_complete` with the rule ID, wind-down not applicable).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { plannedEndNoticeDue } from '../domain/placements';
import { readText } from '../infra/params-text';
import { placementsWhere } from '../infra/placements-repo';
import { directEnding } from './_direct-ending';
import { todayIn } from './_shared';

export const IssuePlannedEndNotices = defineCommand({
  name: 'staffing.IssuePlannedEndNotices',
  input: z.object({}),
  output: z.object({ issued: z.number().int(), blocked: z.number().int() }),
  // A DR per notice issued; an hour with none due records nothing.
  consequential: false,
  commitments: ['C2'],
  authorize: isSystemActor,
  handler: async (ctx) => {
    const template = await readText(ctx, 'staffing.ending_notice_template_version_id');
    if (!template.ok) return template;
    let issued = 0;
    let blocked = 0;
    for (const p of await placementsWhere(ctx.tx, { statuses: ['onboarding', 'active'] })) {
      if (!plannedEndNoticeDue(p.plannedEndOn, p.noticeDays, todayIn(ctx, p.timeZone)) || p.plannedEndOn === null) continue;
      const r = await directEnding(ctx, p, { reasonCode: 'ENG-END/engagement_complete', kind: 'planned_end', endOn: p.plannedEndOn, reasoning: 'The engagement reaches its planned end date, stated in the offer.', templateVersionId: template.value, proposedByRule: 'planned_end:notice_days' });
      if (r.ok && r.value.issued) issued += 1;
      else blocked += 1;
    }
    return ok({ issued, blocked });
  },
});
