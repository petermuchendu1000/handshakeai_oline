/**
 * labs.GetSow and labs.GetSowDiff (13 §5.2, §4.3; L-03, A-07). One version with clauses and plain summaries, the
 * terms, signatures (typed names from the erasable companion), comments by clause, the pay-share disclosure for its
 * mode (D-32: a value or band only when that mode is chosen) and the wind-down estimate with its as-of (C2).
 * Drafts are staff-only (RLS `status <> 'draft'` for the tenant).
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetSow, GetSowDiff } from '@pantheons/contracts/labs';
import { labsFail } from '../domain/errors';
import { diffSowBodies } from '../domain/sow';
import { getProject } from '../infra/projects-repo';
import { getSow as findSow, getSowVersion, listSignatures, listSowComments, listSowVersions, listSowsForProject, type SowVersionRow } from '../infra/sow-repo';
import { isLabOrStaff, requireAccess } from '../commands/_shared';

function clauseOut(c: { clause_key: string; section: string; heading: string; legal_text: string; plain_summary: string }) {
  return { clauseKey: c.clause_key, section: c.section, heading: c.heading, legalText: c.legal_text, plainSummary: c.plain_summary };
}

function termsOut(v: SowVersionRow): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v.terms)) out[k] = typeof val === 'bigint' ? val.toString() : val;
  return out;
}

export const getSow = defineQuery(GetSow, {
  authorize: (a, input) => isLabOrStaff(a) && (input.projectId !== undefined || input.sowVersionId !== undefined),
  handler: async (ctx, input) => {
    let version: SowVersionRow | null = null;
    let sowId: string | null = null;
    if (input.sowVersionId) {
      version = await getSowVersion(ctx.tx, input.sowVersionId);
      sowId = version?.sowId ?? null;
    } else if (input.projectId) {
      const project = await getProject(ctx.tx, input.projectId);
      if (!project) return labsFail('NOT_FOUND');
      const sows = await listSowsForProject(ctx.tx, project.id);
      sowId = (sows.find((s) => s.id === project.currentSowId) ?? sows[sows.length - 1])?.id ?? null;
    }
    const sow = sowId ? await findSow(ctx.tx, sowId) : null;
    if (!sow) return labsFail('NOT_FOUND');
    const access = await requireAccess(ctx, { lab: 'sow:read', staff: 'sow:read' }, sow.labOrgId, sow.projectId);
    if (!access.ok) return access;
    const versions = await listSowVersions(ctx.tx, sow.id);
    version ??= versions[0] ?? null;
    if (!version) return labsFail('NOT_FOUND');
    const v = version;
    const sigs = await listSignatures(ctx.tx, v.id);
    const comments = await listSowComments(ctx.tx, sow.id);
    const labSigs = sigs.filter((s) => s.party === 'lab').length;
    const mode = v.terms.pay_share_disclosure;
    return ok({
      sowId: sow.id,
      projectId: sow.projectId,
      title: sow.title,
      kind: sow.kind,
      lineageStatus: sow.status,
      version: {
        sowVersionId: v.id,
        versionNo: v.versionNo,
        status: v.status,
        contentSha256: v.contentSha256,
        sentAt: v.sentAt,
        signedAt: v.signedAt,
        updatedAt: v.updatedAt,
        clauses: v.body.clauses.map(clauseOut),
        terms: termsOut(v),
        windDownEstimateMinor: v.terms.wind_down_estimate_minor?.toString() ?? null,
        windDownEstimateAsOf: v.windDownEstimateAsOf,
        payShare: {
          mode,
          bps: mode === 'value' ? v.terms.pay_share_bps : null,
          bandMinBps: mode === 'band' ? v.terms.pay_share_band_min_bps : null,
          bandMaxBps: mode === 'band' ? v.terms.pay_share_band_max_bps : null,
        },
        requiredLabSignatures: v.terms.required_lab_signatures,
      },
      versions: versions.map((x) => ({ sowVersionId: x.id, versionNo: x.versionNo, status: x.status, sentAt: x.sentAt })),
      signatures: sigs.map((s) => ({ party: s.party, signerRole: s.signerRole, method: s.method, typedName: s.typedName, signerTitle: s.signerTitle, recordedAt: s.recordedAt, isOwn: s.signerUserId !== null && s.signerUserId === ctx.actor.userId })),
      comments: comments.map((c) => ({ commentId: c.id, clauseKey: c.clauseKey, parentCommentId: c.parentCommentId, authorSide: c.authorActorKind, body: c.body, isChangeRequest: c.isChangeRequest, resolvedAt: c.resolvedAt, createdAt: c.createdAt, versionNo: c.versionNo })),
      countersignaturePending: v.status === 'sent' && labSigs >= v.terms.required_lab_signatures && !sigs.some((s) => s.party === 'pantheons'),
    });
  },
});

export const getSowDiff = defineQuery(GetSowDiff, {
  authorize: (a) => isLabOrStaff(a),
  handler: async (ctx, input) => {
    const from = await getSowVersion(ctx.tx, input.fromVersionId);
    const to = await getSowVersion(ctx.tx, input.toVersionId);
    if (!from || !to || from.sowId !== to.sowId) return labsFail('NOT_FOUND');
    const sow = await findSow(ctx.tx, to.sowId);
    if (!sow) return labsFail('NOT_FOUND');
    const access = await requireAccess(ctx, { lab: 'sow:read', staff: 'sow:read' }, sow.labOrgId, sow.projectId);
    if (!access.ok) return access;
    return ok({ rows: diffSowBodies(from.body, to.body).map((r) => ({ clauseKey: r.clauseKey, heading: r.heading, change: r.change, before: r.before ? clauseOut(r.before) : null, after: r.after ? clauseOut(r.after) : null })) });
  },
});
