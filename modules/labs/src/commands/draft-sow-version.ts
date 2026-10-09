/**
 * `labs.DraftSowVersion` (13 §5.1.3, §3.6, §3.7, §4.3 item 1): a new `draft` (initial: scope submitted, in review or
 * accepted; amendment: the initial SOW signed); the first draft accepts the scope; the "Ending early" estimate comes
 * from 17 in projection mode, or stays null (the draft saves, SendSow is blocked).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { scopeCanBeAccepted } from '../domain/scope';
import { sowBodySchema, sowSkeleton, type SowSection } from '../domain/sow';
import { getProject, getScopeForProject, moveScope, setCurrentSow } from '../infra/projects-repo';
import { insertSow, insertSowVersion, lastVersionNo, listSowsForProject, listSowVersions } from '../infra/sow-repo';
import { isStaffWith, staffCan } from './_shared';
import { sowTermsInput, toRepoTerms, windDownProjectionInput } from './_sow-terms';
import { projectedWindDown } from './_wind-down';

const DEFAULT_HEADINGS: Record<SowSection, string> = {
  scope: 'Scope', panel_requirements: 'Panel requirements', quality: 'Quality', standards_governance: 'Standards governance', security_data: 'Security and data',
  practitioner_terms: 'Practitioner terms', commercials: 'Commercials', ending_early: 'Ending the project early', provenance_ip: 'Provenance and IP',
};

export const DraftSowVersion = defineCommand({
  name: 'labs.DraftSowVersion',
  input: z.object({
    projectId: z.uuid(),
    kind: z.enum(['initial', 'amendment']).default('initial'),
    title: z.string().trim().min(1).max(200),
    body: sowBodySchema.nullable().default(null),
    terms: sowTermsInput,
    windDown: windDownProjectionInput,
  }),
  output: z.object({ sowId: z.uuid(), sowVersionId: z.uuid(), versionNo: z.number().int(), windDownEstimateMinor: z.string().nullable() }),
  consequential: false,
  errors: labsCodes('SOW_VERSION_OPEN', 'INVALID_TRANSITION'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const project = await getProject(ctx.tx, input.projectId);
    if (!project) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'sow:write', project.labOrgId))) return labsFail('FORBIDDEN');
    const estimate = await projectedWindDown(ctx, { ...input.windDown, currency: input.terms.currency, labEndingNoticeDays: input.terms.labEndingNoticeDays, practitionerNoticeDays: input.terms.practitionerNoticeDays });
    return ctx.asWriter('labs', async (w) => {
      const sows = await listSowsForProject(w, project.id);
      const initial = sows.find((s) => s.kind === 'initial' && s.status !== 'void') ?? null;
      let sowId: string;
      const scope = await getScopeForProject(w, project.id);
      if (input.kind === 'initial') {
        if (initial) sowId = initial.id;
        else {
          if (!scope || !(scopeCanBeAccepted(scope.status) || scope.status === 'accepted')) return labsFail('INVALID_TRANSITION', { scope: scope?.status ?? null });
          sowId = await insertSow(w, { labOrgId: project.labOrgId, projectId: project.id, kind: 'initial', amendsSowId: null, title: input.title });
        }
        if (initial && initial.status !== 'negotiating') return labsFail('INVALID_TRANSITION', { sow: initial.status });
      } else {
        if (!initial || initial.status !== 'signed') return labsFail('INVALID_TRANSITION', { initial: initial?.status ?? null });
        const openAmendment = sows.find((s) => s.kind === 'amendment' && s.status === 'negotiating');
        sowId = openAmendment ? openAmendment.id : await insertSow(w, { labOrgId: project.labOrgId, projectId: project.id, kind: 'amendment', amendsSowId: initial.id, title: input.title });
      }
      const versions = await listSowVersions(w, sowId);
      const draft = versions.find((v) => v.status === 'draft');
      if (draft) return labsFail('SOW_VERSION_OPEN', { sowVersionId: draft.id });
      const base = versions.find((v) => v.status === 'sent' || v.status === 'changes_requested' || v.status === 'superseded') ?? null;
      const body = input.body ?? base?.body ?? sowSkeleton(DEFAULT_HEADINGS, '[to be drafted]');
      const versionNo = (await lastVersionNo(w, sowId)) + 1;
      const sowVersionId = await insertSowVersion(w, { labOrgId: project.labOrgId, sowId, versionNo, basedOnVersionId: base?.id ?? null, body, terms: toRepoTerms(input.terms, estimate), windDownEstimateAsOf: estimate === null ? null : ctx.now });
      if (input.kind === 'initial' && scope && scopeCanBeAccepted(scope.status)) await moveScope(w, scope.id, ['submitted', 'in_review'], { status: 'accepted', accepted: true });
      await setCurrentSow(w, project.id, sowId);
      await ctx.recordAudit({ action: 'create', objectType: 'sow_version', objectId: sowVersionId, labOrgId: project.labOrgId, projectId: project.id, details: { version_no: versionNo, wind_down_estimate: estimate === null ? 'unavailable' : 'computed' } });
      return ok({ sowId, sowVersionId, versionNo, windDownEstimateMinor: estimate === null ? null : estimate.toString() });
    });
  },
});

