/**
 * labs.GetProjectScope and labs.GetScopeImpact (13 §5.2, §4.2; L-02, A-07). The scope with its steps and what each
 * still needs; the impact panel reads the verified pool (11 `CountVerifiedPool`, small-n suppressed by 11 for lab
 * callers) and the agreement ceiling (20 `LG-IAA` `median_ceiling`) and shows "unavailable" for anything it cannot
 * read (AP13). Advisories never block (13 §4.2 item 3).
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetProjectScope, GetScopeImpact } from '@pantheons/contracts/labs';
import { CountVerifiedPool } from '@pantheons/contracts/profile';
import { GetLedgerFigure } from '@pantheons/contracts/ledger';
import { labsFail } from '../domain/errors';
import { missingForStep, scopeAdvisories, scopeStepSchemas, type ScopeAnswers } from '../domain/scope';
import type { ScopeStepKey } from '../domain/enums';
import { getScopeForProject, listSteps } from '../infra/projects-repo';
import { clockState } from '../infra/clocks';
import { isLabOrStaff } from '../commands/_shared';
import { projectFor } from './_access';

function missingOf(stepKey: ScopeStepKey, answers: Record<string, unknown>): string[] {
  const parsed = scopeStepSchemas[stepKey].safeParse(answers);
  return parsed.success ? missingForStep(stepKey, parsed.data as ScopeAnswers[typeof stepKey]) : [`${stepKey}.invalid`];
}

export const getProjectScope = defineQuery(GetProjectScope, {
  authorize: (a) => isLabOrStaff(a),
  handler: async (ctx, input) => {
    const access = await projectFor(ctx, input.projectId, { lab: 'projects:read', staff: 'projects:read' });
    if (!access.ok) return access;
    const scope = await getScopeForProject(ctx.tx, input.projectId);
    if (!scope) return labsFail('NOT_FOUND');
    const steps = await listSteps(ctx.tx, scope.id);
    const clock = scope.slaClockId && access.value.audience === 'staff' ? await clockState(ctx.tx, scope.slaClockId) : null;
    return ok({
      scopeId: scope.id,
      projectId: scope.projectId,
      projectName: access.value.project.name,
      status: scope.status,
      currentStep: scope.currentStep,
      completionBps: scope.completionBps,
      returnedReason: scope.returnedReason,
      submittedAt: scope.submittedAt,
      dpaAccepted: scope.dpaAcceptedVersionId !== null,
      replyByAt: clock?.dueAt ?? null,
      steps: steps.map((s) => ({ stepKey: s.stepKey, answers: s.answers, isComplete: s.isComplete, missing: missingOf(s.stepKey, s.answers), lockVersion: s.lockVersion, updatedAt: s.updatedAt })),
    });
  },
});

export const getScopeImpact = defineQuery(GetScopeImpact, {
  authorize: (a) => isLabOrStaff(a),
  handler: async (ctx, input) => {
    const access = await projectFor(ctx, input.projectId, { lab: 'projects:write', staff: 'projects:read' });
    if (!access.ok) return access;
    const scope = await getScopeForProject(ctx.tx, input.projectId);
    if (!scope) return labsFail('NOT_FOUND');
    const steps = new Map((await listSteps(ctx.tx, scope.id)).map((s) => [s.stepKey, s.answers]));
    const fields = scopeStepSchemas.fields_credentials.safeParse(steps.get('fields_credentials') ?? {});
    const quality = scopeStepSchemas.quality_targets.safeParse(steps.get('quality_targets') ?? {});
    const fieldIds = fields.success ? (fields.data.fieldIds ?? []) : [];
    const languages = fields.success ? (fields.data.languages ?? []) : [];
    const unavailable: string[] = [];

    let pool: { verified: number | null; activeLast30Days: number | null; available: number | null; asOf: string | null } | null = null;
    const poolResult = await ctx.query(CountVerifiedPool, ctx.tx, { criteria: { fieldIds, languageCodes: languages, credentialTypeIds: [], hoursBands: [], identityVerified: false, lookingOnly: false }, labOrgId: access.value.project.labOrgId });
    if (poolResult.ok) pool = { verified: poolResult.value.matching, activeLast30Days: poolResult.value.active30d, available: poolResult.value.available, asOf: ctx.now };
    else unavailable.push('pool');

    let ceiling: { value: number | null; asOf: string | null; available: boolean } | null = null;
    const firstField = fieldIds[0];
    if (firstField) {
      const fig = await ctx.query(GetLedgerFigure, ctx.tx, { key: 'LG-IAA', scopeType: 'field', scopeKey: firstField, component: 'median_ceiling' });
      if (fig.ok && fig.value.value?.dec !== undefined) ceiling = { value: Number(fig.value.value.dec), asOf: fig.value.asOf ?? null, available: true };
      else unavailable.push('ceiling');
    }
    // [decided in build: no panel exists while scoping, so 14's GetPanelCapacity (keyed by panel) cannot answer the
    // ramp forecast, and 20 publishes no "typical minutes per brief" metric key; both show as unavailable.]
    unavailable.push('ramp', 'typical_minutes');

    const targetBps = quality.success ? (quality.data.agreementTargetBps ?? null) : null;
    const advisories = scopeAdvisories({
      agreementTargetBps: targetBps,
      ceilingBps: ceiling?.value !== null && ceiling?.value !== undefined ? Math.round(ceiling.value * 10000) : null,
      poolAvailable: pool?.available ?? null,
      practitionersNeeded: null,
      harmfulCategories: quality.success ? (quality.data.harmfulContentCategories ?? []).length : 0,
    });
    const flags = await ctx.flags.evaluate(['labs.scope_price_band'] as const);
    return ok({ pool, ramp: null, ceiling, typicalMinutes: null, advisories, priceBandShown: flags['labs.scope_price_band'] === true, unavailable });
  },
});
