/**
 * Diligence, request and press queries (23 §5.2): `ListDiligenceDocuments` (L-26 checklist, M-32 policy library),
 * `ListDocumentRequests` (L-26 and the staff console), `ListPressRequests` (M-23 staff route, A-01 tile).
 *
 * Visibility is RLS: public rows reach anyone, every other row's metadata reaches a lab member, and the file
 * itself is never handed out here — `isFileReadable` says whether a link may be offered at all, and a private file
 * still needs a request and a signed URL (CNT-10).
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { ListDiligenceDocuments, ListDocumentRequests, ListPressRequests, type DiligenceCategory } from '@pantheons/contracts/content';
import { countRequestItems, listDiligence, listDocumentRequestRows, listPressRequestRows } from '../infra/diligence-repo';

export const listDiligenceDocuments = defineQuery(ListDiligenceDocuments, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const categories = input.category === null ? input.categories : [...new Set([input.category, ...input.categories])];
    const rows = await listDiligence(ctx.tx, { categories, includePending: input.includePending });
    const isStaff = ctx.actor.kind === 'staff';
    return ok({
      items: rows.map((d) => {
        // A public current document may be linked straight away; anything else needs a request (L-26, M-32).
        const isFileReadable = d.fileId !== null && d.status === 'current' && (d.accessMode === 'public' || isStaff);
        return {
          diligenceDocumentId: d.id,
          seriesKey: d.seriesKey,
          category: d.category as DiligenceCategory,
          title: d.title,
          versionLabel: d.versionLabel,
          documentOn: d.documentOn,
          statusLine: d.statusLine,
          accessMode: d.accessMode,
          jurisdiction: d.jurisdiction,
          expectedOn: d.expectedOn,
          status: d.status === 'pending' ? 'pending' as const : 'current' as const,
          isFileReadable,
          fileId: isFileReadable ? d.fileId : null,
        };
      }),
    });
  },
});

export const listDocumentRequests = defineQuery(ListDocumentRequests, {
  authorize: (actor) => actor.kind === 'lab_member' || actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx, input) => {
    // A lab member sees only their own org, whichever id they ask for (RLS enforces it; this keeps the answer plain).
    const labOrgId = ctx.actor.kind === 'lab_member' ? (ctx.actor.labOrgId as string) : input.labOrgId;
    const rows = await listDocumentRequestRows(ctx.tx, { labOrgId, openOnly: input.openOnly, limit: input.limit });
    const items = [];
    for (const r of rows) {
      const counts = await countRequestItems(ctx.tx, r.id);
      items.push({
        documentRequestId: r.id,
        ref: r.ref,
        requesterKind: r.requesterKind,
        labOrgId: r.labOrgId,
        organisationName: r.organisationName,
        requestType: r.requestType,
        ndaStatus: r.ndaStatus,
        status: r.status,
        declineReason: r.declineReason,
        dueAt: r.dueAt,
        isOverdue: r.fulfilledAt === null && r.dueAt < ctx.now && ['submitted', 'nda_pending', 'in_progress'].includes(r.status),
        submittedAt: r.submittedAt,
        fulfilledAt: r.fulfilledAt,
        itemCount: counts.items,
        releasedCount: counts.released,
      });
    }
    return ok({ items });
  },
});

export const listPressRequests = defineQuery(ListPressRequests, {
  authorize: (actor) => actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx, input) => {
    const rows = await listPressRequestRows(ctx.tx, input);
    return ok({
      items: rows.map((p) => ({
        pressRequestId: p.id,
        ref: p.ref,
        requestKind: p.requestKind,
        outlet: p.outlet,
        beat: p.beat,
        topic: p.topic,
        fieldId: p.fieldId,
        deadlineOn: p.deadlineOn,
        status: p.status,
        ackDueAt: p.ackDueAt,
        isAckOverdue: p.status === 'submitted' && p.ackDueAt < ctx.now,
        forwardedCount: p.forwardedCount,
        createdAt: p.createdAt,
      })),
    });
  },
});
