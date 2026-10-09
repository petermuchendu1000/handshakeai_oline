/**
 * labs.GetProject (13 §5.2; L-04, A-07 header). Header, phase history, setup checklist, pause banner facts,
 * Standards with pending releases (effective and grace dates) and the engagements' terms chips. Headline figures
 * (20), delivery schedule (21), panel status (14) and open issues (16) come from those modules' queries on the page.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetProject } from '@pantheons/contracts/labs';
import { getScopeForProject, getWorkflowForProject, listPhaseChanges } from '../infra/projects-repo';
import { listEngagementsForProject } from '../infra/engagements-repo';
import { getStandardVersion, listReleases, listStandardsForProject } from '../infra/standards-repo';
import { listSowsForProject, listSowVersions } from '../infra/sow-repo';
import { isLabOrStaff } from '../commands/_shared';
import { projectFor } from './_access';
import { engagementChip, projectSummary } from './_views';

export const getProject = defineQuery(GetProject, {
  authorize: (a) => isLabOrStaff(a),
  handler: async (ctx, input) => {
    const access = await projectFor(ctx, input.projectId, { lab: 'projects:read', staff: 'projects:read' });
    if (!access.ok) return access;
    const p = access.value.project;
    const history = await listPhaseChanges(ctx.tx, p.id);
    const scope = await getScopeForProject(ctx.tx, p.id);
    const workflow = await getWorkflowForProject(ctx.tx, p.id);
    const engagements = await listEngagementsForProject(ctx.tx, p.id);
    const standards = [];
    for (const s of await listStandardsForProject(ctx.tx, p.id)) {
      const live = s.liveVersionId ? await getStandardVersion(ctx.tx, s.liveVersionId) : null;
      const pending = [];
      for (const r of (await listReleases(ctx.tx, s.id)).filter((x) => x.status === 'published')) {
        const v = await getStandardVersion(ctx.tx, r.standardVersionId);
        pending.push({ releaseId: r.id, versionLabel: v?.versionLabel ?? '', changeType: r.changeType, effectiveAt: r.effectiveAt, graceEndsAt: r.graceEndsAt, status: r.status });
      }
      standards.push({ standardId: s.id, title: s.title, liveVersionLabel: live?.versionLabel ?? null, pending });
    }
    const sows = await listSowsForProject(ctx.tx, p.id);
    const current = sows.find((s) => s.id === p.currentSowId) ?? sows[sows.length - 1] ?? null;
    let currentSow = null;
    if (current) {
      // RLS hides drafts from lab members, so the latest visible version is what this audience may see.
      const versions = await listSowVersions(ctx.tx, current.id);
      const latest = versions[0] ?? null; // newest first
      currentSow = { sowId: current.id, status: current.status, latestVersionId: latest?.id ?? null, latestVersionNo: latest?.versionNo ?? null, latestStatus: latest?.status ?? null };
    }
    return ok({
      project: {
        ...projectSummary(p),
        pauseReason: p.pauseReason,
        pausedAt: p.pausedAt,
        plannedStartOn: p.plannedStartOn,
        plannedEndOn: p.plannedEndOn,
        poNumber: p.poNumber,
        lockVersion: p.lockVersion,
        contentRetentionDays: p.contentRetentionDays,
        contentDeletedAt: p.contentDeletedAt,
        timeZone: p.timeZone,
      },
      phaseHistory: history.map((h) => ({ changeKind: h.changeKind, fromPhase: h.fromPhase, toPhase: h.toPhase, cause: h.cause, actorKind: h.actorKind, recordedAt: h.recordedAt })),
      setup: {
        sowSigned: sows.some((s) => s.status === 'signed'),
        standardLive: standards.some((s) => s.liveVersionLabel !== null),
        workflowActive: workflow?.activeVersionId !== null && workflow?.activeVersionId !== undefined,
        panelSpecConfirmed: p.panelSpecConfirmedAt !== null,
        scopeStatus: scope?.status ?? null,
      },
      standards,
      engagements: engagements.filter((e) => e.status !== 'draft' || access.value.audience !== 'lab').map(engagementChip),
      currentSow,
      workflowId: workflow?.id ?? null,
    });
  },
});
