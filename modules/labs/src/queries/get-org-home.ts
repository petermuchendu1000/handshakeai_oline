/**
 * labs.GetOrgHome (13 §5.2; L-01). The tenant's needs-your-decision rows from 13 (SOW to sign, Standard versions
 * awaiting the lab's approval, scopes returned for changes), the projects table, spend only with `billing:read`
 * (D-82) and recent phase activity. Rows from other modules' queries (pilot go/no-go 16, delivery acceptance 21,
 * clause escalations 16, Ledger figures 20) are composed by the page from those modules' own queries.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetOrgHome } from '@pantheons/contracts/labs';
import { labsFail } from '../domain/errors';
import { approvalState } from '../domain/standards';
import { getLabOrg } from '../infra/orgs-repo';
import { getScopeForProject, listPhaseChanges, listProjectsForOrg } from '../infra/projects-repo';
import { listEngagementsForProject } from '../infra/engagements-repo';
import { getStandardVersion, listApprovals, listStandardsForProject, openVersionFor } from '../infra/standards-repo';
import { listSignatures, listSowsForProject, openVersion } from '../infra/sow-repo';
import { committedByProject, getBillingAccountForOrg, spendByProjectMonth } from '../infra/billing-repo';
import { isLabMember, labCan } from '../commands/_shared';
import { civilDateIn } from './_access';
import { projectSummary } from './_views';

export const getOrgHome = defineQuery(GetOrgHome, {
  authorize: (a) => isLabMember(a),
  handler: async (ctx) => {
    const labOrgId = ctx.actor.labOrgId as string;
    const org = await getLabOrg(ctx.tx, labOrgId);
    if (!org) return labsFail('NOT_FOUND');
    const canSign = await labCan(ctx.tx, labOrgId, 'sow:approve');
    const canApprove = await labCan(ctx.tx, labOrgId, 'standards:approve');
    const showSpend = await labCan(ctx.tx, labOrgId, 'billing:read');
    const projects = (await listProjectsForOrg(ctx.tx, labOrgId)).filter((p) => p.archivedAt === null);

    const decisions: { kind: 'sow_signature' | 'standard_approval' | 'scope_returned'; projectId: string; projectName: string; objectId: string; label: string; dueAt: string | null }[] = [];
    const rows = [];
    const activity: { at: string; projectId: string; kind: string; from: string | null; to: string | null; actorKind: string }[] = [];
    for (const p of projects) {
      const engagements = await listEngagementsForProject(ctx.tx, p.id);
      const standards = await listStandardsForProject(ctx.tx, p.id);
      const first = standards.find((s) => s.status === 'active') ?? null;
      const live = first?.liveVersionId ? await getStandardVersion(ctx.tx, first.liveVersionId) : null;
      const scope = await getScopeForProject(ctx.tx, p.id);
      rows.push({
        ...projectSummary(p),
        engagementsOpen: engagements.filter((e) => e.status === 'open').length,
        standardVersionLabel: live?.versionLabel ?? null,
        scopeStatus: scope?.status ?? null,
        scopeCompletionBps: scope?.completionBps ?? null,
      });
      if (scope?.status === 'returned') decisions.push({ kind: 'scope_returned', projectId: p.id, projectName: p.name, objectId: scope.id, label: scope.returnedReason ?? '', dueAt: null });
      if (canSign) {
        for (const sow of await listSowsForProject(ctx.tx, p.id)) {
          const v = sow.status === 'negotiating' ? await openVersion(ctx.tx, sow.id) : null;
          if (v?.status !== 'sent') continue;
          const labSigs = (await listSignatures(ctx.tx, v.id)).filter((s) => s.party === 'lab').length;
          if (labSigs < v.terms.required_lab_signatures) decisions.push({ kind: 'sow_signature', projectId: p.id, projectName: p.name, objectId: v.id, label: `${sow.title} v${v.versionNo}`, dueAt: null });
        }
      }
      if (canApprove) {
        for (const s of standards) {
          const v = await openVersionFor(ctx.tx, s.id);
          if (v?.status !== 'in_review') continue;
          if (!approvalState(await listApprovals(ctx.tx, v.id), v.contentSha256).lab) decisions.push({ kind: 'standard_approval', projectId: p.id, projectName: p.name, objectId: v.id, label: `${s.title} ${v.versionLabel}`, dueAt: null });
        }
      }
      for (const c of (await listPhaseChanges(ctx.tx, p.id)).slice(-5)) activity.push({ at: c.recordedAt, projectId: p.id, kind: c.changeKind, from: c.fromPhase, to: c.toPhase, actorKind: c.actorKind });
    }

    let spend: { currency: string; thisMonthMinor: string; committedMinor: string } | null = null;
    if (showSpend) {
      const account = await getBillingAccountForOrg(ctx.tx, labOrgId);
      const month = civilDateIn(ctx.now, 'Europe/London').slice(0, 7);
      const byMonth = await spendByProjectMonth(ctx.tx, labOrgId);
      const committed = await committedByProject(ctx.tx, labOrgId);
      const currency = account?.defaultCurrency ?? byMonth[0]?.currency ?? committed[0]?.currency ?? null;
      if (currency) {
        const thisMonth = byMonth.filter((r) => r.month === month && r.currency === currency).reduce((s, r) => s + BigInt(r.amountMinor), 0n);
        const committedTotal = committed.filter((r) => r.currency === currency).reduce((s, r) => s + BigInt(r.totalMinor ?? 0n), 0n);
        spend = { currency, thisMonthMinor: thisMonth.toString(), committedMinor: committedTotal.toString() };
      }
    }

    activity.sort((a, b) => (a.at < b.at ? 1 : -1));
    return ok({ labOrgId, orgName: org.name, orgStatus: org.status, sectorLabel: org.sectorLabel, decisions, projects: rows, showSpend, spend, recentActivity: activity.slice(0, 10) });
  },
});
