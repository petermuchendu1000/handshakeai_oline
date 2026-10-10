/**
 * staffing.GetPanelBuilder (14 §4.4, §5.2; L-07, L-04; C20, X10). The project's spec (draft or confirmed), the
 * verified pool after each cumulative must row (11 `CountVerifiedPool`), the forming stages from staffing's own
 * counts, all `suppressSmallN(5)`. Lab users of the tenant or staff in scope; never an individual.
 */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { GetPanelBuilder } from '@pantheons/contracts/staffing';
import { either, isLabMember, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import type { Criterion } from '../domain/matching';
import { sql } from '../infra/db';
import { callExternal, LabsGetProject, ProfileCountVerifiedPool } from '../infra/external';
import { requirementsOf, specsOfProject, targetsOf } from '../infra/specs-repo';
import { loadTerms } from '../commands/_match-inputs';
import { suppressSmallN } from './_shared';

function poolCriteria(rows: readonly Criterion[]) {
  return {
    fieldIds: rows.flatMap((c) => (c.kind === 'field' ? [c.subFieldId ?? c.fieldId] : [])),
    credentialTypeIds: rows.flatMap((c) => (c.kind === 'credential' ? [c.credentialTypeId] : [])),
    languageCodes: rows.flatMap((c) => (c.kind === 'language' ? [c.language] : [])),
  };
}

export const getPanelBuilder = defineQuery(GetPanelBuilder, {
  authorize: either(isLabMember, staff('delivery_lead', 'supply_ops')),
  handler: async (ctx, input) => {
    const specs = await specsOfProject(ctx.tx, input.projectId);
    const project = await callExternal(ctx, LabsGetProject, { projectId: input.projectId });
    const labOrgId = project.ok ? project.value.project.labOrgId : (specs[0]?.labOrgId ?? (ctx.actor.kind === 'lab_member' ? ctx.actor.labOrgId : undefined));
    if (!labOrgId || (ctx.actor.kind === 'lab_member' && ctx.actor.labOrgId !== labOrgId)) return fail(STAFFING_ERRORS.notFound);
    const spec = specs.find((s) => s.status === 'draft') ?? specs.find((s) => s.status === 'confirmed') ?? null;
    const confirmed = specs.find((s) => s.status === 'confirmed') ?? null;
    const rows = spec ? await requirementsOf(ctx.tx, spec.id) : [];
    const targets = spec ? await targetsOf(ctx.tx, spec.id) : [];
    // The field: the spec's must field row, else the first open engagement's field.
    let fieldId: string | null = null;
    const fieldRow = rows.find((r) => r.strength === 'must' && r.criterion.kind === 'field');
    if (fieldRow && fieldRow.criterion.kind === 'field') fieldId = fieldRow.criterion.fieldId;
    if (fieldId === null && project.ok && project.value.engagements[0]) {
      const t = await loadTerms(ctx, project.value.engagements[0].engagementId);
      if (t.ok) fieldId = t.value.fieldId;
    }
    let poolAvailable = true;
    const outRows = [];
    const musts: Criterion[] = [];
    for (const r of rows) {
      let cumulativePool: number | null = null;
      if (r.strength === 'must') {
        musts.push(r.criterion);
        const pool = await callExternal(ctx, ProfileCountVerifiedPool, { criteria: poolCriteria(musts), labOrgId });
        if (pool.ok && pool.value.matching !== null && !pool.value.suppressed) cumulativePool = suppressSmallN(pool.value.matching);
        else if (!pool.ok) poolAvailable = false;
      }
      outRows.push({ position: r.position, kind: r.kind, strength: r.strength, criterion: r.criterion as unknown as Record<string, unknown>, verificationMethodLabelKey: r.verificationMethodLabelKey, cumulativePool });
    }
    const counts = fieldId ? (await sql(ctx.tx)<{ admitted: number; with_availability: number; invited: number; onboarding: number; ready: number; active: number }[]>`select * from staffing.panel_builder_counts(${labOrgId}, ${input.projectId}, ${fieldId})`)[0] : undefined;
    const st = (n: number | undefined) => (n === undefined ? null : suppressSmallN(n));
    return ok({
      projectId: input.projectId, projectAvailable: project.ok, fieldId,
      spec: spec ? { panelSpecId: spec.id, versionNo: spec.versionNo, status: spec.status, placesNeeded: spec.placesNeeded, targetReadyOn: spec.targetReadyOn, confirmedAt: spec.confirmedAt } : null,
      confirmedVersionNo: confirmed?.versionNo ?? null,
      rows: outRows,
      compositionTargets: targets.map((t) => ({ category: t.category, targetShareBps: t.targetShareBps })),
      stages: { admitted: st(counts?.admitted), withAvailability: st(counts?.with_availability), invited: st(counts?.invited), onboarding: st(counts?.onboarding), ready: st(counts?.ready), active: st(counts?.active) },
      poolAvailable,
    });
  },
});
