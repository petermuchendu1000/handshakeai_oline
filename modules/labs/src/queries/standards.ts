/**
 * Standards reads (13 §5.2, §4.6; L-05, A-09, E-24, E-46, W-01, W-05): versions with approvals and releases, one
 * version with clauses, per-clause diffs with the release reason and dates, the pinned version for a brief, and the
 * change-impact panel. Practitioners read only scheduled, live and superseded versions of a Standard they are
 * engaged on (RLS `app.can_read_standard`), never comments or approvals. Every lab or staff read of Standard
 * content writes an audit row (recipe access, L21, C16).
 */
import { defineQuery, ok, type QueryContext, type Result } from '@pantheons/kernel';
import { GetPinnedStandard, GetStandardChangeImpact, GetStandardDiff, GetStandardVersion, ListStandardVersions } from '@pantheons/contracts/labs';
import { labsFail } from '../domain/errors';
import { approvalState, diffClauses, minGraceParameterKey, versionIsPractitionerVisible } from '../domain/standards';
import { suppressSmallN } from '../domain/notices';
import { auditStandardRead } from '../infra/audit';
import {
  engagementsUsingStandard, getStandard, getStandardVersion, listApprovals, listClauseComments, listClauses, listStandardsForProject, listVersions, releaseForVersion,
  type ClauseRow, type StandardRow, type StandardVersionRow,
} from '../infra/standards-repo';
import { addBusinessDays, contractingCalendarId } from '../infra/clocks';
import { isLabOrStaff, isPractitioner, isSystemActor } from '../commands/_shared';
import { staffingCounts } from '../commands/_staffing';
import { projectFor, tenantAccess, type Audience } from './_access';
import { releaseInfo } from './_views';

function clauseOut(c: ClauseRow) {
  return { clauseId: c.id, clauseKey: c.clauseKey, number: c.number, parentClauseKey: c.parentClauseKey, kind: c.kind, title: c.title, body: c.body, appliesToBriefTypes: c.appliesToBriefTypes, sortOrder: c.sortOrder, changeMarker: c.changeMarker, draftRevision: c.draftRevision };
}

/** A version and its Standard, readable by this audience (practitioners: published states only). */
async function readableVersion(ctx: QueryContext, versionId: string, perms: { lab: string; staff: string }): Promise<Result<{ version: StandardVersionRow; standard: StandardRow; audience: Audience }>> {
  const version = await getStandardVersion(ctx.tx, versionId);
  if (!version) return labsFail('NOT_FOUND');
  const standard = await getStandard(ctx.tx, version.standardId);
  if (!standard) return labsFail('NOT_FOUND');
  const access = await tenantAccess(ctx, standard.labOrgId, standard.projectId, { ...perms, practitioner: true });
  if (!access.ok) return access;
  if (access.value === 'practitioner' && !versionIsPractitionerVisible(version.status)) return labsFail('NOT_FOUND');
  return ok({ version, standard, audience: access.value });
}

export const listStandardVersions = defineQuery(ListStandardVersions, {
  authorize: (a) => isLabOrStaff(a),
  handler: async (ctx, input) => {
    const access = await projectFor(ctx, input.projectId, { lab: 'standards:read', staff: 'standards:read' });
    if (!access.ok) return access;
    const standards = [];
    for (const s of await listStandardsForProject(ctx.tx, input.projectId)) {
      const versions = [];
      for (const v of await listVersions(ctx.tx, s.id)) {
        const approvals = approvalState(await listApprovals(ctx.tx, v.id), v.contentSha256);
        versions.push({
          standardVersionId: v.id, versionLabel: v.versionLabel, status: v.status, authorActorKind: v.authorActorKind, effectiveAt: v.effectiveAt, contentSha256: v.contentSha256,
          approvals: { lab: approvals.lab, platform: approvals.platform, legal: approvals.legal }, release: releaseInfo(await releaseForVersion(ctx.tx, v.id)),
        });
      }
      standards.push({ standardId: s.id, title: s.title, slug: s.slug, status: s.status, liveVersionId: s.liveVersionId, versions });
    }
    return ok({ standards });
  },
});

export const getStandardVersionQuery = defineQuery(GetStandardVersion, {
  authorize: (a, input) => (isLabOrStaff(a) || isPractitioner(a)) && (input.standardVersionId !== undefined || input.standardId !== undefined),
  handler: async (ctx, input) => {
    let versionId = input.standardVersionId ?? null;
    if (!versionId && input.standardId) {
      const s = await getStandard(ctx.tx, input.standardId);
      if (!s) return labsFail('NOT_FOUND');
      versionId = s.liveVersionId ?? (await listVersions(ctx.tx, s.id))[0]?.id ?? null;
    }
    if (!versionId) return labsFail('NOT_FOUND');
    const r = await readableVersion(ctx, versionId, { lab: 'standards:read', staff: 'standards:read' });
    if (!r.ok) return r;
    const { version: v, standard: s, audience } = r.value;
    const clauses = input.headerOnly ? [] : await listClauses(ctx.tx, v.id);
    const comments = input.headerOnly || audience === 'practitioner' ? [] : (await listClauseComments(ctx.tx, s.id)).filter((c) => c.versionId === v.id);
    if (!input.headerOnly) await auditStandardRead(ctx.tx, ctx.actor, { objectType: 'standard_version', standardVersionId: v.id, labOrgId: s.labOrgId, projectId: s.projectId, query: 'labs.GetStandardVersion' });
    return ok({
      standardId: s.id, standardVersionId: v.id, title: s.title, versionLabel: v.versionLabel, status: v.status, projectId: s.projectId, contentSha256: v.contentSha256,
      scoringScheme: v.scoringScheme, proposedChangeType: v.proposedChangeType, changeSummary: v.changeSummary, basedOnVersionId: v.basedOnVersionId,
      release: releaseInfo(await releaseForVersion(ctx.tx, v.id)), clauses: clauses.map(clauseOut), contentDeleted: v.contentDeletedAt !== null,
      comments: comments.map((c) => ({ commentId: c.id, clauseKey: c.clauseKey, kind: c.kind, authorActorKind: c.authorActorKind, body: c.body, resolvedAt: c.resolvedAt, createdAt: c.createdAt })),
    });
  },
});

export const getStandardDiff = defineQuery(GetStandardDiff, {
  authorize: (a) => isLabOrStaff(a) || isPractitioner(a),
  handler: async (ctx, input) => {
    const r = await readableVersion(ctx, input.standardVersionId, { lab: 'standards:read', staff: 'standards:read' });
    if (!r.ok) return r;
    const { version: v, standard: s } = r.value;
    const release = await releaseForVersion(ctx.tx, v.id);
    const againstId = input.againstVersionId ?? release?.previousVersionId ?? v.basedOnVersionId;
    let fromLabel: string | null = null;
    let before: ClauseRow[] = [];
    if (againstId) {
      const from = await readableVersion(ctx, againstId, { lab: 'standards:read', staff: 'standards:read' });
      if (!from.ok) return from;
      if (from.value.standard.id !== s.id) return labsFail('NOT_FOUND');
      fromLabel = from.value.version.versionLabel;
      before = await listClauses(ctx.tx, againstId);
    }
    const after = await listClauses(ctx.tx, v.id);
    const byKeyBefore = new Map(before.map((c) => [c.clauseKey, c]));
    const byKeyAfter = new Map(after.map((c) => [c.clauseKey, c]));
    const rows = diffClauses(before, after).map((d) => {
      const a = byKeyAfter.get(d.clauseKey) ?? null;
      const b = byKeyBefore.get(d.clauseKey) ?? null;
      return { clauseKey: d.clauseKey, change: d.change, number: (a ?? b)?.number ?? null, title: (a ?? b)?.title ?? null, before: b?.body ?? null, after: a?.body ?? null };
    });
    await auditStandardRead(ctx.tx, ctx.actor, { objectType: 'standard_diff', standardVersionId: v.id, labOrgId: s.labOrgId, projectId: s.projectId, query: 'labs.GetStandardDiff' });
    return ok({ fromVersionLabel: fromLabel, toVersionLabel: v.versionLabel, release: releaseInfo(release), rows });
  },
});

export const getPinnedStandard = defineQuery(GetPinnedStandard, {
  authorize: (a) => isSystemActor(a) || isPractitioner(a) || isLabOrStaff(a),
  handler: async (ctx, input) => {
    const r = await readableVersion(ctx, input.standardVersionId, { lab: 'standards:read', staff: 'standards:read' });
    if (!r.ok) return r;
    const { version: v, standard: s } = r.value;
    if (v.status === 'draft' || v.status === 'in_review') return labsFail('NOT_FOUND');
    await auditStandardRead(ctx.tx, ctx.actor, { objectType: 'pinned_standard', standardVersionId: v.id, labOrgId: s.labOrgId, projectId: s.projectId, query: 'labs.GetPinnedStandard' });
    return ok({ standardVersionId: v.id, standardId: s.id, title: s.title, versionLabel: v.versionLabel, status: v.status, clauses: (await listClauses(ctx.tx, v.id)).map(clauseOut) });
  },
});

export const getStandardChangeImpact = defineQuery(GetStandardChangeImpact, {
  authorize: (a) => isLabOrStaff(a),
  handler: async (ctx, input) => {
    const r = await readableVersion(ctx, input.standardVersionId, { lab: 'standards:write', staff: 'standards:read' });
    if (!r.ok) return r;
    const { version: v, standard: s } = r.value;
    const unavailable: string[] = [];
    const after = await listClauses(ctx.tx, v.id);
    const before = v.basedOnVersionId ? await listClauses(ctx.tx, v.basedOnVersionId) : [];
    const diff = diffClauses(before, after);
    const count = (k: string): number => diff.filter((d) => d.change === k).length;
    const engagements = (await engagementsUsingStandard(ctx.tx, s.id)).filter((e) => e.status === 'open' || e.status === 'closed');
    let practitioners: number | null = null;
    const counts = await staffingCounts(ctx, engagements.map((e) => ({ id: e.id, labOrgId: s.labOrgId })));
    if (counts.ok) practitioners = suppressSmallN([...counts.value.values()].reduce((n, c) => n + c.placementsNotEnded, 0));
    else unavailable.push('practitioners_to_notify');
    // 15's GetEngagementQueue is the practitioner's own queue; no aggregate in-flight count per Standard version is
    // published yet, so the panel shows it as unavailable (13 §8: informative, publish still allowed).
    unavailable.push('in_flight_briefs');
    let minimumGraceDays: number | null = null;
    let earliestEffectiveAt: string | null = null;
    if (v.proposedChangeType && v.proposedChangeType !== 'initial' && v.proposedChangeType !== 'safety_urgent') {
      const p = await ctx.getParameter<unknown>(minGraceParameterKey(v.proposedChangeType), ctx.now);
      if (p.ok && typeof p.value.value === 'number') {
        minimumGraceDays = p.value.value;
        const calendar = await contractingCalendarId(ctx.tx);
        if (calendar) earliestEffectiveAt = await addBusinessDays(ctx.tx, calendar, ctx.now, minimumGraceDays);
      } else unavailable.push('minimum_grace');
    } else if (v.proposedChangeType) {
      minimumGraceDays = 0;
      earliestEffectiveAt = ctx.now;
    }
    return ok({
      clausesChanged: count('added') + count('removed') + count('modified'), added: count('added'), removed: count('removed'), modified: count('modified'),
      affectedEngagements: engagements.length, practitionersToNotify: practitioners, inFlightBriefs: null, proposedChangeType: v.proposedChangeType,
      minimumGraceDays, earliestEffectiveAt, unavailable,
    });
  },
});
