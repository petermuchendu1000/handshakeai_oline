/**
 * Staff reads (13 §5.2; A-06, A-07): the projects list (client name masked unless the reader is the project's
 * delivery lead, A-29), leads with their SLA clock (delivery_lead, `leads:read`), the control room and the
 * demand schedule per field and ISO week for 14 (system only; no practitioner data).
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetControlRoom, GetLead, ListDemandSchedule, ListLeads, ListProjects } from '@pantheons/contracts/labs';
import { demandWeeks, weekWindow } from '../domain/demand';
import { labsFail } from '../domain/errors';
import { getLabOrg, getLead, listLeads } from '../infra/orgs-repo';
import { getScopeForProject, getWorkflowForProject, listVisibleProjects, listWorkflowVersions } from '../infra/projects-repo';
import { getListingForEngagement, listEngagementsForProject, listNotices } from '../infra/engagements-repo';
import { listReleases, listStandardsForProject } from '../infra/standards-repo';
import { demandSources, listSignatures, listSowVersions, listSowsForProject } from '../infra/sow-repo';
import { countUnbilledUsage, listInvoicesForOrg } from '../infra/billing-repo';
import { isStaff, isSystemActor, staffCan } from '../commands/_shared';
import { projectFor } from './_access';
import { engagementChip, projectSummary } from './_views';

export const listProjects = defineQuery(ListProjects, {
  authorize: (a) => isStaff(a),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'projects:read'))) return labsFail('FORBIDDEN');
    const rows = [];
    for (const p of (await listVisibleProjects(ctx.tx, input.limit)).filter((x) => !input.phase || x.phase === input.phase)) {
      const org = await getLabOrg(ctx.tx, p.labOrgId);
      const engagements = await listEngagementsForProject(ctx.tx, p.id);
      let inGrace = 0;
      for (const s of await listStandardsForProject(ctx.tx, p.id)) inGrace += (await listReleases(ctx.tx, s.id)).filter((r) => r.status !== 'withdrawn' && Date.parse(r.graceEndsAt) > Date.parse(ctx.now)).length;
      const scope = await getScopeForProject(ctx.tx, p.id);
      const assigned = p.deliveryLeadStaffUserId !== null && p.deliveryLeadStaffUserId === ctx.actor.userId;
      rows.push({
        ...projectSummary(p),
        clientName: assigned ? (org?.name ?? null) : null,
        sectorLabel: org?.sectorLabel ?? '',
        engagementsOpen: engagements.filter((e) => e.status === 'open').length,
        standardsInGrace: inGrace,
        scopeStatus: scope?.status ?? null,
        deliveryLeadAssigned: p.deliveryLeadStaffUserId !== null,
      });
    }
    return ok({ projects: rows });
  },
});

export const listLeadsQuery = defineQuery(ListLeads, {
  authorize: (a) => isStaff(a),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'leads:read'))) return labsFail('FORBIDDEN');
    const leads = await listLeads(ctx.tx, input.statuses, input.limit);
    return ok({ leads: leads.map((l) => ({ leadId: l.id, ref: l.ref, organisationName: l.organisationName, organisationType: l.organisationType, emailDomain: l.emailDomain, needs: l.needs, status: l.status, submittedAt: l.submittedAt, bookingAttached: l.bookingRef !== null, replyDueAt: l.clockDueAt, clockStatus: l.clockStatus })) });
  },
});

export const getLeadQuery = defineQuery(GetLead, {
  authorize: (a) => isStaff(a),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'leads:read'))) return labsFail('FORBIDDEN');
    const l = await getLead(ctx.tx, input.leadId);
    if (!l) return labsFail('LEAD_NOT_FOUND');
    return ok({ leadId: l.id, ref: l.ref, workEmail: l.workEmail, fullName: l.fullName, roleTitle: l.roleTitle, organisationName: l.organisationName, organisationType: l.organisationType, needs: l.needs, fieldIds: l.fieldIds, timeline: l.timeline, securityNeed: l.securityNeed, notes: l.notes, status: l.status, disqualifiedReason: l.disqualifiedReason, bookingRef: l.bookingRef, convertedLabOrgId: l.convertedLabOrgId, submittedAt: l.submittedAt });
  },
});

export const getControlRoom = defineQuery(GetControlRoom, {
  authorize: (a) => isStaff(a),
  handler: async (ctx, input) => {
    const access = await projectFor(ctx, input.projectId, { staff: 'projects:read' });
    if (!access.ok) return access;
    const p = access.value.project;
    const org = await getLabOrg(ctx.tx, p.labOrgId);
    const scope = await getScopeForProject(ctx.tx, p.id);
    const obligations: { at: string; lane: 'practitioner' | 'client'; kind: string; label: string }[] = [];
    if (p.isPaused && p.pauseDecideByAt) obligations.push({ at: p.pauseDecideByAt, lane: 'client', kind: 'pause_decide_by', label: p.pauseReason ?? '' });

    const sows = [];
    for (const s of await listSowsForProject(ctx.tx, p.id)) {
      const versions = [];
      for (const v of await listSowVersions(ctx.tx, s.id)) {
        versions.push({ sowVersionId: v.id, versionNo: v.versionNo, status: v.status, windDownEstimateMinor: v.terms.wind_down_estimate_minor?.toString() ?? null, contentSha256: v.contentSha256, pdfAvailable: v.pdfFileId !== null, signatures: (await listSignatures(ctx.tx, v.id)).length });
        if (v.sentAt) obligations.push({ at: v.sentAt, lane: 'client', kind: 'sow_sent', label: `${s.title} v${v.versionNo}` });
        if (v.signedAt) obligations.push({ at: v.signedAt, lane: 'client', kind: 'sow_signed', label: `${s.title} v${v.versionNo}` });
      }
      sows.push({ sowId: s.id, kind: s.kind, status: s.status, versions });
    }
    for (const st of await listStandardsForProject(ctx.tx, p.id)) {
      for (const r of (await listReleases(ctx.tx, st.id)).filter((x) => x.status !== 'withdrawn')) {
        obligations.push({ at: r.effectiveAt, lane: 'practitioner', kind: 'standard_effective', label: st.title });
        obligations.push({ at: r.graceEndsAt, lane: 'practitioner', kind: 'standard_grace_ends', label: st.title });
      }
    }
    const engagements = [];
    for (const e of await listEngagementsForProject(ctx.tx, p.id)) {
      const listing = await getListingForEngagement(ctx.tx, e.id);
      const notices = await listNotices(ctx.tx, e.id);
      engagements.push({ ...engagementChip(e), listingStatus: listing?.status ?? null, listingSlug: listing?.slug ?? null, lockVersion: e.lockVersion, noticeCount: notices.length });
      if (e.status === 'open' || e.status === 'closed') obligations.push({ at: `${e.expectedEndOn}T00:00:00.000Z`, lane: 'practitioner', kind: 'engagement_expected_end', label: e.title });
      for (const n of notices.filter((x) => x.status === 'issued')) obligations.push({ at: n.effectiveAt, lane: 'practitioner', kind: `notice_${n.noticeType}`, label: n.title });
    }
    const invoices = (await listInvoicesForOrg(ctx.tx, p.labOrgId, true)).map((i) => ({ invoiceId: i.id, invoiceNumber: i.invoiceNumber, kind: i.kind, status: i.status, totalMinor: i.totalMinor.toString(), currency: i.currency, dueOn: i.dueOn }));
    for (const i of invoices) if (i.dueOn && (i.status === 'issued' || i.status === 'overdue')) obligations.push({ at: `${i.dueOn}T00:00:00.000Z`, lane: 'client', kind: 'invoice_due', label: i.invoiceNumber ?? '' });
    const workflow = await getWorkflowForProject(ctx.tx, p.id);
    const active = workflow?.activeVersionId ? (await listWorkflowVersions(ctx.tx, workflow.id)).find((v) => v.id === workflow.activeVersionId) ?? null : null;
    obligations.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    return ok({
      project: { ...projectSummary(p), clientName: org?.name ?? '', sectorLabel: org?.sectorLabel ?? '', timeZone: p.timeZone, lockVersion: p.lockVersion },
      scope: scope ? { scopeId: scope.id, status: scope.status, completionBps: scope.completionBps, submittedAt: scope.submittedAt } : null,
      sows,
      engagements,
      obligations,
      invoices,
      unbilledUsage: await countUnbilledUsage(ctx.tx, p.id),
      workflowVersionLabel: active ? `v${active.versionNo}` : null,
    });
  },
});

/**
 * Demand per field and ISO week for 14's forecast (13 §5.2; 14 §4.2 S(w) and P(w)).
 *
 * This used to answer one row per signed SOW carrying that version's free-form `delivery_schedule` jsonb, which the
 * schema constrains only to an array or an object and which holds planned batches of items, never hours per field.
 * Its one consumer needs signed and pipeline seconds per field per week, so it had to guess and then fall back to
 * "unavailable". The hours are now computed from the terms the lab actually signed — each live engagement's places
 * × hours per week, attributed to its Standard's field for every week it runs.
 *
 * `pipelineWeighting` is `weights_not_decided` because the probability weights for pipeline deals are owned per
 * D-38, which is still open; the unweighted pipeline hours are published as themselves so nothing is invented and
 * nothing is lost. An empty answer means no engagement is running in the window, which is an absence of demand and
 * not an outage — the difference matters, because 14 closes intake on "no demand".
 */
export const listDemandSchedule = defineQuery(ListDemandSchedule, {
  authorize: (a) => isSystemActor(a),
  handler: async (ctx, input) => {
    const weeks = weekWindow(ctx.now.slice(0, 10), input.weeks);
    return ok({
      pipelineWeighting: 'weights_not_decided' as const,
      rows: (await demandSources(ctx.tx)).map((r) => ({
        projectId: r.projectId,
        labOrgId: r.labOrgId,
        sowStatus: r.sowStatus,
        signed: r.signed,
        plannedStartOn: r.plannedStartOn,
        plannedEndOn: r.plannedEndOn,
        schedule: demandWeeks(r.engagements, weeks, r.signed),
      })),
    });
  },
});
