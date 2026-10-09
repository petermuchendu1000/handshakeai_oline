/**
 * `labs.SaveScopeStep` (13 §5.1.2, §4.2 item 1): autosave one wizard step with its `lock_version`, so two co-editors
 * conflict visibly instead of overwriting (L-02). Example uploads need the DPA (`LABS.DPA_REQUIRED`, L-02 Q2).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { SCOPE_STEP_KEYS, type ScopeStepKey } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { completionBps, missingForStep, resumeStep, scopeIsEditable, scopeStepSchemas, stepNeedsDpa } from '../domain/scope';
import { getScope, listSteps, saveStep, updateScopeProgress } from '../infra/projects-repo';
import { isLabOrStaff, requireAccess } from './_shared';

export const SaveScopeStep = defineCommand({
  name: 'labs.SaveScopeStep',
  input: z.object({
    scopeId: z.uuid(),
    stepKey: z.enum(SCOPE_STEP_KEYS),
    answers: z.record(z.string(), z.unknown()),
    lockVersion: z.number().int().nonnegative(),
    dpaAcceptedVersionId: z.uuid().nullable().default(null),
  }),
  output: z.object({ stepKey: z.enum(SCOPE_STEP_KEYS), lockVersion: z.number().int(), isComplete: z.boolean(), missing: z.array(z.string()), completionBps: z.number().int() }),
  consequential: false,
  errors: labsCodes('SCOPE_NOT_EDITABLE', 'DPA_REQUIRED', 'CONFLICT'),
  authorize: (actor) => isLabOrStaff(actor),
  handler: async (ctx, input) => {
    const scope = await getScope(ctx.tx, input.scopeId);
    if (!scope) return labsFail('NOT_FOUND');
    const access = await requireAccess(ctx, { lab: 'projects:write', staff: 'projects:write' }, scope.labOrgId, scope.projectId);
    if (!access.ok) return access;
    if (!scopeIsEditable(scope.status)) return labsFail('SCOPE_NOT_EDITABLE', { status: scope.status });
    const parsed = scopeStepSchemas[input.stepKey].safeParse(input.answers);
    if (!parsed.success) return labsFail('SCOPE_NOT_EDITABLE', { invalid: parsed.error.issues.map((i) => i.path.join('.')) });
    const answers = parsed.data as Record<string, unknown>;
    if (stepNeedsDpa(input.stepKey, answers as never) && scope.dpaAcceptedVersionId === null && input.dpaAcceptedVersionId === null) return labsFail('DPA_REQUIRED');
    const missing = missingForStep(input.stepKey, answers as never);
    return ctx.asWriter('labs', async (w) => {
      const lockVersion = await saveStep(w, scope.id, input.stepKey, input.lockVersion, answers, missing.length === 0);
      if (lockVersion === null) {
        const current = (await listSteps(w, scope.id)).find((s) => s.stepKey === input.stepKey);
        return labsFail('CONFLICT', { stepKey: input.stepKey, lockVersion: current?.lockVersion ?? null, answers: current?.answers ?? null });
      }
      const steps = await listSteps(w, scope.id);
      const complete: Partial<Record<ScopeStepKey, boolean>> = Object.fromEntries(steps.map((s) => [s.stepKey, s.isComplete]));
      const bps = completionBps(SCOPE_STEP_KEYS.map((k) => complete[k] === true));
      await updateScopeProgress(w, scope.id, resumeStep(complete), bps, input.dpaAcceptedVersionId);
      return ok({ stepKey: input.stepKey, lockVersion, isComplete: missing.length === 0, missing, completionBps: bps });
    });
  },
});
