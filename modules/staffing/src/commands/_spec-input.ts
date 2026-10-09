/** Shared input schema of DraftPanelSpec and SavePanelSpecDraft (PanelSpecCriterion v1, 14 §2.2). */
import { z } from 'zod';
import { criterionSchema } from '../infra/external';

export const specBodySchema = z.object({
  placesNeeded: z.number().int().positive().max(10_000),
  targetReadyOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  rows: z.array(z.object({ strength: z.enum(['must', 'preferred']), criterion: criterionSchema, verificationMethodLabelKey: z.string().max(200).nullable().default(null) })).max(40),
  // Practice-setting targets stay hidden in L-07 until 11 adds the attribute (Q-7, R-165); the schema accepts them.
  compositionTargets: z.array(z.object({ category: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/), targetShareBps: z.number().int().min(1).max(10_000) })).max(10).default([]),
});
export type SpecBody = z.infer<typeof specBodySchema>;

/** Labs specify requirements, never individuals (C20, I-6): no criterion names a practitioner. */
export function compositionWithin100(targets: SpecBody['compositionTargets']): boolean {
  return targets.reduce((n, t) => n + t.targetShareBps, 0) <= 10_000;
}
