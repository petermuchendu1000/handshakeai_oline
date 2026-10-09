/**
 * `labs.SubmitStandardVersionForApproval` (13 §5.1.4, §4.6 item 3): structure check (every criterion has score options,
 * numbers unique), the version hash over canonical clauses and scoring scheme, change markers against the base,
 * a proposed change type; `in_review`; `labs.standard_version.submitted`.
 */
import { LabsStandardVersionSubmitted } from '@pantheons/contracts/labs';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { changeTypeSchema } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { canonicalJson } from '../domain/canonical';
import { changeMarkers, diffClauses, nextVersionLabel, proposeChangeType, structureProblems, versionHashInput } from '../domain/standards';
import { sha256Hex } from '../infra/hash';
import { getStandard, getStandardVersion, listClauses, listVersions, setChangeMarker, submitVersion } from '../infra/standards-repo';
import { isLabOrStaff, tid, userOf } from './_shared';
import { standardsWriteAccess } from './_standards-access';

export const SubmitStandardVersionForApproval = defineCommand({
  name: 'labs.SubmitStandardVersionForApproval',
  input: z.object({ standardVersionId: z.uuid(), proposedChangeType: changeTypeSchema.nullable().default(null), changeSummary: z.string().trim().max(2000).nullable().default(null) }),
  output: z.object({ standardVersionId: z.uuid(), contentSha256: z.string(), proposedChangeType: changeTypeSchema, versionLabel: z.string() }),
  consequential: false,
  errors: labsCodes('STANDARD_STRUCTURE_INVALID', 'STANDARD_VERSION_IMMUTABLE'),
  authorize: (actor) => isLabOrStaff(actor),
  handler: async (ctx, input) => {
    const version = await getStandardVersion(ctx.tx, input.standardVersionId);
    if (!version) return labsFail('NOT_FOUND');
    const standard = await getStandard(ctx.tx, version.standardId);
    if (!standard) return labsFail('NOT_FOUND');
    const access = await standardsWriteAccess(ctx, standard.labOrgId, standard.projectId);
    if (!access.ok) return access;
    if (version.status !== 'draft') return labsFail('STANDARD_VERSION_IMMUTABLE', { status: version.status });
    const clauses = await listClauses(ctx.tx, version.id);
    const forHash = clauses.map((c) => ({ clauseKey: c.clauseKey, number: c.number, parentClauseKey: c.parentClauseKey, kind: c.kind, title: c.title, body: c.body, appliesToBriefTypes: c.appliesToBriefTypes, sortOrder: c.sortOrder }));
    const problems = structureProblems(forHash);
    if (problems.length > 0) return labsFail('STANDARD_STRUCTURE_INVALID', { problems });
    const base = version.basedOnVersionId ? await getStandardVersion(ctx.tx, version.basedOnVersionId) : null;
    const baseClauses = base ? await listClauses(ctx.tx, base.id) : null;
    const markers = changeMarkers(clauses, baseClauses);
    const diff = diffClauses(baseClauses ?? [], clauses);
    const scoringChanged = base !== null && canonicalJson(base.scoringScheme) !== canonicalJson(version.scoringScheme);
    const changeType = input.proposedChangeType ?? proposeChangeType(base !== null, diff, scoringChanged);
    const contentSha256 = await sha256Hex(versionHashInput(forHash, version.scoringScheme));
    // Clarifications bump the minor label; every other change bumps the major one (labels stay unique per Standard).
    const others = (await listVersions(ctx.tx, standard.id)).filter((v) => v.id !== version.id);
    const prior = others.find((v) => v.status === 'live' || v.status === 'scheduled' || v.status === 'superseded') ?? null;
    let versionLabel = prior ? nextVersionLabel(prior.versionLabel, changeType) : version.versionLabel;
    while (others.some((v) => v.versionLabel === versionLabel)) versionLabel = nextVersionLabel(versionLabel, 'clarification');
    return ctx.asWriter('labs', async (w) => {
      for (const [key, marker] of markers) await setChangeMarker(w, version.id, key, marker);
      if (!(await submitVersion(w, version.id, contentSha256, changeType, input.changeSummary, userOf(ctx.actor), versionLabel))) return labsFail('STANDARD_VERSION_IMMUTABLE');
      const emitted = await ctx.emit(LabsStandardVersionSubmitted, { standard_version_id: tid('std', version.id), standard_id: tid('stn', standard.id), proposed_change_type: changeType }, { aggregateId: version.id, tenantId: standard.labOrgId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'edit', objectType: 'standard_version', objectId: version.id, labOrgId: standard.labOrgId, projectId: standard.projectId, clientVisibility: 'visible', details: { status: 'in_review', content_sha256: contentSha256 } });
      return ok({ standardVersionId: version.id, contentSha256, proposedChangeType: changeType, versionLabel });
    });
  },
});
