/**
 * Lab issue queries (16 §5.2; L-14). The lab sees owners as roles, never names; `internal` messages are hidden from
 * the lab. Access: tenant `quality:read`, the owner, or quality staff.
 */
import { defineQuery, ok, type QueryContext } from '@pantheons/kernel';
import { GetLabIssue, ListLabIssues } from '@pantheons/contracts/quality';
import { labIssueById, labIssueItemIds, labIssueMessages, labIssues, type LabIssueRow } from '../infra/lab-issues';
import { isLab, isoOrNull, isoReq, isPract, isStaff, labCan, staffCan } from './common';

const row = (l: LabIssueRow) => ({
  labIssueId: l.id, ref: l.ref, category: l.category, title: l.title, status: l.status, ownerRole: l.ownerKind,
  itemCount: l.itemCount, createdAt: isoReq(l.createdAt), firstResponseDueAt: isoOrNull(l.firstResponseDueAt), resolvedAt: isoOrNull(l.resolvedAt), resolutionType: l.resolutionType,
});

async function canRead(ctx: QueryContext, l: LabIssueRow): Promise<'lab' | 'owner_or_staff' | null> {
  if (isLab(ctx.actor)) return ctx.actor.labOrgId === l.labOrgId && (await labCan(ctx, l.labOrgId, 'quality:read', l.projectId)) ? 'lab' : null;
  if (isPract(ctx.actor) && l.ownerPractitionerId === ctx.actor.practitionerId) return 'owner_or_staff';
  if (isStaff(ctx.actor) && ((l.ownerUserId !== null && l.ownerUserId === ctx.actor.userId) || (await staffCan(ctx, 'quality:read', l.labOrgId)))) return 'owner_or_staff';
  return null;
}

export const listLabIssues = defineQuery(ListLabIssues, {
  authorize: (a) => isLab(a) || isPract(a) || isStaff(a),
  handler: async (ctx, input) => {
    const all = await labIssues(ctx.tx, input.projectId ?? null);
    const visible = [];
    for (const l of all) if (await canRead(ctx, l)) visible.push(row(l));
    return ok(visible);
  },
});

export const getLabIssue = defineQuery(GetLabIssue, {
  authorize: (a) => isLab(a) || isPract(a) || isStaff(a),
  handler: async (ctx, input) => {
    const l = await labIssueById(ctx.tx, input.labIssueId);
    if (!l) return ok(null);
    const access = await canRead(ctx, l);
    if (!access) return ok(null);
    const messages = (await labIssueMessages(ctx.tx, l.id)).filter((m) => access !== 'lab' || m.visibility === 'lab_and_staff');
    const itemIds = await labIssueItemIds(ctx.tx, l.id);
    return ok({
      ...row(l),
      projectId: l.projectId,
      description: l.description,
      linkedClauseId: l.linkedClauseId,
      resolutionNote: l.resolutionNote,
      itemIds,
      messages: messages.map((m) => ({ authorRole: m.authorKind, visibility: m.visibility, body: m.body, recordedAt: m.recordedAt })),
    });
  },
});
