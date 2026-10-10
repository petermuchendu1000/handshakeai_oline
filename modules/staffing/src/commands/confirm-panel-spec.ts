/**
 * staffing.ConfirmPanelSpec (14 §3.5, §4.4; L-07; C20, F8, I-15). At least one `must` field row; every other `must`
 * row is published on the listing of each open engagement of the project (a hidden must-have would make the public
 * listing untrue): otherwise `STAFFING.SPEC_MUST_NOT_ON_LISTING` names the rows to relax or add to the terms.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingPanelSpecConfirmed } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { isLabMember } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { canonicalSha256 } from '../domain/hash';
import { callExternal, LabsGetEngagementTerms, LabsGetProject } from '../infra/external';
import { labCan } from '../infra/scope';
import { confirmSpec, findSpec, requirementsOf } from '../infra/specs-repo';

export const ConfirmPanelSpec = defineCommand({
  name: 'staffing.ConfirmPanelSpec',
  input: z.object({ panelSpecId: z.uuid() }),
  output: z.object({ panelSpecId: z.uuid(), versionNo: z.number().int() }),
  consequential: false,
  errors: [STAFFING_ERRORS.specMustNotOnListing.code, STAFFING_ERRORS.specNeedsField.code],
  authorize: isLabMember,
  handler: async (ctx, input) => {
    const spec = await findSpec(ctx.tx, input.panelSpecId);
    if (!spec || spec.labOrgId !== ctx.actor.labOrgId) return fail(STAFFING_ERRORS.notFound);
    if (!(await labCan(ctx.tx, spec.labOrgId, 'panel_specs:write'))) return fail(STAFFING_ERRORS.forbidden);
    if (spec.status !== 'draft') return fail(STAFFING_ERRORS.specImmutable);
    const rows = await requirementsOf(ctx.tx, spec.id);
    if (!rows.some((r) => r.strength === 'must' && r.criterion.kind === 'field')) return fail(STAFFING_ERRORS.specNeedsField);
    const project = await callExternal(ctx, LabsGetProject, { projectId: spec.projectId });
    if (!project.ok) return project;
    const listingMusts = new Set<string>();
    let first = true;
    for (const { engagementId } of project.value.engagements) {
      const terms = await callExternal(ctx, LabsGetEngagementTerms, { engagementId });
      if (!terms.ok) return terms;
      if (terms.value.status !== 'open' && terms.value.status !== 'draft') continue;
      const own = new Set(terms.value.mustRequirements.map((c) => canonicalSha256(c)));
      // A must row has to be on every listing it will be matched against.
      if (first) for (const k of own) listingMusts.add(k);
      else for (const k of [...listingMusts]) if (!own.has(k)) listingMusts.delete(k);
      first = false;
    }
    const notOnListing = rows.filter((r) => r.strength === 'must' && r.criterion.kind !== 'field' && !listingMusts.has(canonicalSha256(r.criterion)));
    if (notOnListing.length > 0) return fail({ ...STAFFING_ERRORS.specMustNotOnListing, details: { positions: notOnListing.map((r) => r.position).join(',') } });
    return ctx.asWriter('staffing', async (w) => {
      await confirmSpec(w, spec, ctx.actor.userId as string, ctx.now);
      await ctx.recordAudit({ action: 'publish', objectType: 'panel_spec', objectId: spec.id, labOrgId: spec.labOrgId, clientVisibility: 'visible', details: { version_no: spec.versionNo } });
      const e = await ctx.emit(
        StaffingPanelSpecConfirmed,
        { panel_spec_id: formatTypedId('psp', spec.id), project_id: formatTypedId('prj', spec.projectId), version_no: spec.versionNo, places_needed: spec.placesNeeded },
        { aggregateId: spec.id, tenantId: spec.labOrgId },
      );
      return e.ok ? ok({ panelSpecId: spec.id, versionNo: spec.versionNo }) : e;
    });
  },
});
