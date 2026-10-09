/**
 * Full execution of a SOW version (13 §4.3 item 5): when the required lab signatures and the countersignature over
 * the hash exist, in the same transaction: version and lineage `signed`, project terms copied, phase
 * `contracting → panel_forming` (initial SOW), lab org `active`, `labs.sow.signed` and `labs.project.phase_changed`.
 */
import { LabsProjectPhaseChanged, LabsSowSigned } from '@pantheons/contracts/labs';
import { ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { signaturesComplete } from '../domain/sow';
import { moveLabOrg } from '../infra/orgs-repo';
import { applySignedSow, getProject, insertPhaseChange, setPhase } from '../infra/projects-repo';
import { getSow, getSowVersion, listSignatures, markSowSigned, moveVersion } from '../infra/sow-repo';
import { guarded } from '../infra/sql';
import { tid } from './_shared';

export async function completeIfExecuted(ctx: CommandContext, w: DbTransaction, versionId: string): Promise<Result<{ executed: boolean }>> {
  const version = await getSowVersion(w, versionId);
  if (!version || version.status !== 'sent' || version.contentSha256 === null) return ok({ executed: false });
  const signatures = await listSignatures(w, versionId);
  if (!signaturesComplete(signatures, version.contentSha256, version.terms.required_lab_signatures)) return ok({ executed: false });
  const sow = await getSow(w, version.sowId);
  if (!sow) return ok({ executed: false });
  const moved = await guarded(w, async () => moveVersion(w, versionId, ['sent'], 'signed'));
  if (!moved.ok) return moved;
  if (!(await markSowSigned(w, sow.id, versionId))) return ok({ executed: false });
  await applySignedSow(w, sow.projectId, sow.id, version.terms.security_tier, version.terms.content_retention_days);
  const project = await getProject(w, sow.projectId);
  if (sow.kind === 'initial' && project && project.phase === 'contracting') {
    if (await setPhase(w, project.id, 'contracting', 'panel_forming', false)) {
      const phaseChangeId = await insertPhaseChange(w, { labOrgId: project.labOrgId, projectId: project.id, changeKind: 'phase', fromPhase: 'contracting', toPhase: 'panel_forming', cause: 'sow_signed', causeEventId: null, reasonCode: null, decisionRecordId: null, actorKind: ctx.actor.kind === 'lab_member' ? 'lab_member' : ctx.actor.kind === 'staff' ? 'staff' : 'system', recordedBy: ctx.actor.userId });
      const phased = await ctx.emit(LabsProjectPhaseChanged, { project_id: tid('prj', project.id), from_phase: 'contracting', to_phase: 'panel_forming', cause: 'sow_signed', phase_change_id: tid('phc', phaseChangeId) }, { aggregateId: project.id, tenantId: project.labOrgId });
      if (!phased.ok) return phased;
    }
    await moveLabOrg(w, project.labOrgId, ['onboarding'], 'active');
  }
  const signed = await ctx.emit(LabsSowSigned, { sow_id: tid('sowd', sow.id), sow_version_id: tid('sow', versionId), project_id: tid('prj', sow.projectId), kind: sow.kind }, { aggregateId: sow.id, tenantId: sow.labOrgId });
  if (!signed.ok) return signed;
  await ctx.recordAudit({ action: 'edit', objectType: 'sow', objectId: sow.id, labOrgId: sow.labOrgId, projectId: sow.projectId, clientVisibility: 'visible', details: { status: 'signed', version_no: version.versionNo } });
  return ok({ executed: true });
}
