/**
 * staffing.RequestPlacementEnd (14 §5.1; E-23). The practitioner asks to end (or a delivery lead records their
 * request): a `practitioner_request` notice, no wind-down, DR `ENG-END/practitioner_request`; the Record entry and
 * final pay follow the end date.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { either, isPractitioner, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { readText } from '../infra/params-text';
import { findPlacement } from '../infra/placements-repo';
import { staffCan } from '../infra/scope';
import { directEnding } from './_direct-ending';
import { todayIn } from './_shared';

export const RequestPlacementEnd = defineCommand({
  name: 'staffing.RequestPlacementEnd',
  input: z.object({ placementId: z.uuid(), endOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), note: z.string().trim().max(2000).nullable().default(null) }),
  output: z.object({ endingNoticeId: z.uuid(), issued: z.boolean() }),
  consequential: true,
  reasonFamily: 'ENG-END',
  commitments: ['C2'],
  authorize: either(isPractitioner, staff('delivery_lead')),
  handler: async (ctx, input) => {
    const p = await findPlacement(ctx.tx, input.placementId);
    if (!p) return fail(STAFFING_ERRORS.notFound);
    if (ctx.actor.kind === 'practitioner' && p.practitionerId !== ctx.actor.practitionerId) return fail(STAFFING_ERRORS.notFound);
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'endings:write', p.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    if (!['onboarding', 'active'].includes(p.status)) return fail(STAFFING_ERRORS.invalidTransition);
    if (input.endOn < todayIn(ctx, p.timeZone)) return fail({ ...STAFFING_ERRORS.validation, details: { field: 'endOn' } });
    const template = await readText(ctx, 'staffing.ending_notice_template_version_id');
    if (!template.ok) return template;
    const r = await directEnding(ctx, p, { reasonCode: 'ENG-END/practitioner_request', kind: 'practitioner_request', endOn: input.endOn, reasoning: 'The practitioner asked to end the engagement on this date.', templateVersionId: template.value });
    return r.ok ? ok(r.value) : r;
  },
});
