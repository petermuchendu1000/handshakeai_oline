/**
 * Diligence library and document requests (23 §3.7, §3.9, §4.8, §5.1; C16; invariants CNT-9, CNT-10).
 *
 * A pending document states when it is expected and never claims a status it does not have (D-14): a
 * `security_attestation` whose status line disagrees with the Commitment Register is refused
 * (`CONTENT.STATUS_LINE_MISMATCH`). An `nda_request` item is released only after the NDA is signed, by signed URL,
 * with an audit record per release that is mirrored to the lab (C16).
 */
import { defineCommand, newRefCode, ok, webCryptoRandom, type CommandContext, type Result } from '@pantheons/kernel';
import { ContentDiligenceDocumentPublished, ContentDocumentRequestFulfilled, ContentDocumentRequestSubmitted, DILIGENCE_ACCESS_MODES, DILIGENCE_CATEGORIES, DOCUMENT_REQUEST_TYPES } from '@pantheons/contracts/content';
import { GetCommitmentStatus } from '@pantheons/contracts/ops';
import { z } from 'zod';
import {
  findDiligence, findDiligenceBySeriesAndLabel, findDocumentRequest, findRequestByEnvelope,
  insertDiligence, insertDocumentRequest, insertRequestItems, listOverdueRequests, listRequestItems,
  markItemReleased, promotePendingToCurrent, setRequestStatus, supersedeSeries, withdrawDiligence,
} from '../infra/diligence-repo';
import { staffMemberForUser } from '../infra/staff';
import { revalidate } from '../infra/runtime';
import { CONTENT_ERRORS, fail, isAnySystem, isLabMember, isStaffWith, param, typed } from './_support';

const civilDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Security attestation categories whose status line must agree with the Commitment Register (D-14, CNT-9). */
const ATTESTATION_CATEGORIES = new Set(['security_attestation']);

export const UploadDiligenceDocument = defineCommand({
  name: 'content.UploadDiligenceDocument',
  input: z.object({
    seriesKey: z.string().regex(/^[a-z][a-z0-9_]{1,80}$/),
    category: z.enum(DILIGENCE_CATEGORIES),
    title: z.string().trim().min(1).max(200),
    versionLabel: z.string().trim().min(1).max(40),
    documentOn: civilDate.nullable().default(null),
    statusLine: z.string().trim().min(1).max(200),
    accessMode: z.enum(DILIGENCE_ACCESS_MODES),
    fileId: z.uuid().nullable().default(null),
    jurisdiction: z.string().regex(/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/).nullable().default(null),
    expectedOn: civilDate.nullable().default(null),
    /** The commitment the status line is about, when the category is an attestation (C16, D-14). */
    commitmentId: z.string().regex(/^C([1-9]|1[0-9]|2[0-2])$/).nullable().default(null),
  }),
  output: z.object({ diligenceDocumentId: z.uuid(), status: z.enum(['pending', 'current']), created: z.boolean() }),
  consequential: false,
  errors: ['CONTENT.STATUS_LINE_MISMATCH', 'CONTENT.VALIDATION_FAILED', 'CONTENT.FORBIDDEN'],
  authorize: (actor) => isStaffWith(actor, ['security_admin', 'legal_approver', 'delivery_lead']),
  handler: async (ctx, input) => {
    const ownerStaffId = await staffMemberForUser(ctx.tx, ctx.actor.userId as string);
    if (ownerStaffId === null) return fail(CONTENT_ERRORS.forbidden);
    const status: 'pending' | 'current' = input.fileId === null && input.accessMode !== 'on_call' ? 'pending' : 'current';
    if (status === 'pending' && input.expectedOn === null) {
      return fail({ ...CONTENT_ERRORS.validation, details: { field: 'expectedOn', reason: 'pending_needs_expected_date' } });
    }
    // CNT-9: an attestation status line never claims more than the Commitment Register says (D-14).
    if (ATTESTATION_CATEGORIES.has(input.category)) {
      const claimed = /\b(?:certified|achieved|complete[d]?|in place|compliant)\b/i.test(input.statusLine);
      if (claimed) {
        if (input.commitmentId === null) return fail({ ...CONTENT_ERRORS.statusLineMismatch, details: { reason: 'commitment_not_named' } });
        const register = await ctx.query(GetCommitmentStatus, ctx.tx, { code: input.commitmentId });
        const registerStatus = register.ok ? (register.value.find((r) => r.code === input.commitmentId)?.claimability ?? 'unknown') : 'unknown';
        if (registerStatus !== 'claimed') {
          return fail({ ...CONTENT_ERRORS.statusLineMismatch, details: { commitmentId: input.commitmentId, registerStatus } });
        }
      }
    }
    const existing = await findDiligenceBySeriesAndLabel(ctx.tx, input.seriesKey, input.versionLabel);
    if (existing && existing.status === 'pending' && input.fileId !== null) {
      return ctx.asWriter('content', async (w) => {
        if (!(await promotePendingToCurrent(w, existing.id, { fileId: input.fileId as string, documentOn: input.documentOn, statusLine: input.statusLine }))) {
          return fail(CONTENT_ERRORS.conflict);
        }
        await supersedeSeries(w, input.seriesKey, existing.id);
        await ctx.recordAudit({ action: 'upload', objectType: 'diligence_document', objectId: existing.id, details: { series_key: input.seriesKey, status: 'current' } });
        const emitted = await publishEvent(ctx, existing.id, input.category, input.seriesKey);
        if (!emitted.ok) return emitted;
        await revalidate(['route:/trust', 'route:/labs/independence', 'diligence:library']);
        return ok({ diligenceDocumentId: existing.id, status: 'current' as const, created: false });
      });
    }
    if (existing) return ok({ diligenceDocumentId: existing.id, status: existing.status === 'pending' ? 'pending' : 'current', created: false });
    return ctx.asWriter('content', async (w) => {
      const diligenceDocumentId = await insertDiligence(w, { ...input, ownerStaffId, status });
      if (status === 'current') await supersedeSeries(w, input.seriesKey, diligenceDocumentId);
      await ctx.recordAudit({ action: 'upload', objectType: 'diligence_document', objectId: diligenceDocumentId, details: { series_key: input.seriesKey, category: input.category, status } });
      if (status === 'current') {
        const emitted = await publishEvent(ctx, diligenceDocumentId, input.category, input.seriesKey);
        if (!emitted.ok) return emitted;
      }
      await revalidate(['route:/trust', 'route:/labs/independence', 'diligence:library']);
      return ok({ diligenceDocumentId, status, created: true });
    });
  },
});

/**
 * `content.diligence_document.published` (§4.8): 26 refreshes the tenant security profile, 22 notifies ownership
 * subscribers and every lab admin when the category is `ownership`.
 */
function publishEvent(ctx: CommandContext, id: string, category: string, seriesKey: string): Promise<Result<unknown>> {
  return ctx.emit(
    ContentDiligenceDocumentPublished,
    { document_id: typed.diligence(id), category, series_key: seriesKey },
    { aggregateId: id },
  );
}

export const WithdrawDiligenceDocument = defineCommand({
  name: 'content.WithdrawDiligenceDocument',
  input: z.object({ diligenceDocumentId: z.uuid(), reason: z.string().trim().min(3).max(500) }),
  output: z.object({ diligenceDocumentId: z.uuid() }),
  consequential: false,
  errors: ['CONTENT.NOT_FOUND', 'CONTENT.CONFLICT'],
  authorize: (actor) => isStaffWith(actor, ['security_admin', 'legal_approver', 'delivery_lead']),
  handler: async (ctx, input) => {
    const document = await findDiligence(ctx.tx, input.diligenceDocumentId);
    if (!document) return fail(CONTENT_ERRORS.notFound);
    return ctx.asWriter('content', async (w) => {
      if (!(await withdrawDiligence(w, document.id))) return fail(CONTENT_ERRORS.conflict);
      await ctx.recordAudit({ action: 'edit', objectType: 'diligence_document', objectId: document.id, details: { status: 'withdrawn', reason: input.reason.slice(0, 120) } });
      await revalidate(['route:/trust', 'route:/labs/independence', 'diligence:library']);
      return ok({ diligenceDocumentId: document.id });
    });
  },
});

export const RequestDocument = defineCommand({
  name: 'content.RequestDocument',
  input: z.object({
    requestType: z.enum(DOCUMENT_REQUEST_TYPES),
    diligenceDocumentIds: z.array(z.uuid()).max(50).default([]),
    questionnaireFileId: z.uuid().nullable().default(null),
    /** Prospect fields; a lab member's identity comes from the actor. */
    contactName: z.string().trim().min(1).max(200).nullable().default(null),
    contactEmail: z.string().trim().max(320).nullable().default(null),
    organisationName: z.string().trim().max(200).nullable().default(null),
    leadId: z.uuid().nullable().default(null),
    botCheckPassed: z.boolean().default(false),
  }),
  output: z.object({ documentRequestId: z.uuid(), ref: z.string(), dueAt: z.iso.datetime({ offset: true }), itemCount: z.number().int().nonnegative() }),
  consequential: false,
  errors: ['CONTENT.BOT_CHECK_FAILED', 'CONTENT.VALIDATION_FAILED', 'CONTENT.QUESTIONNAIRE_REQUIRED'],
  authorize: (actor) => isLabMember(actor) || actor.kind === 'anonymous' || isAnySystem(actor),
  handler: async (ctx, input) => {
    const isProspect = ctx.actor.kind !== 'lab_member';
    if (isProspect) {
      if (!input.botCheckPassed) return fail(CONTENT_ERRORS.botCheckFailed);
      if (input.contactName === null || input.contactEmail === null) {
        return fail({ ...CONTENT_ERRORS.validation, details: { reason: 'prospect_contact_required' } });
      }
    }
    if (input.requestType === 'questionnaire' && input.questionnaireFileId === null) {
      return fail(CONTENT_ERRORS.questionnaireRequired);
    }
    if (input.requestType === 'documents' && input.diligenceDocumentIds.length === 0) {
      return fail({ ...CONTENT_ERRORS.validation, details: { reason: 'no_items' } });
    }
    const businessDays = await param(ctx, 'content.document_request_business_days');
    if (!businessDays.ok) return businessDays;
    // Business-calendar arithmetic without weekends (00 §7.2): five business days is at most seven calendar days.
    const dueAt = addBusinessDays(ctx.now, businessDays.value);
    const ref = newRefCode('DQ', webCryptoRandom);
    return ctx.asWriter('content', async (w) => {
      const documentRequestId = await insertDocumentRequest(w, {
        ref,
        requesterKind: isProspect ? 'prospect' : 'lab_member',
        labOrgId: isProspect ? null : (ctx.actor.labOrgId as string),
        leadId: input.leadId,
        requesterUserId: isProspect ? null : ctx.actor.userId,
        contactName: isProspect ? input.contactName : null,
        contactEmail: isProspect ? input.contactEmail : null,
        organisationName: input.organisationName,
        requestType: input.requestType,
        questionnaireFileId: input.questionnaireFileId,
        dueAt,
      });
      const itemCount = await insertRequestItems(w, documentRequestId, input.diligenceDocumentIds);
      // `clientVisibility` needs a tenant (platform.audit_log ck_audit_log__client_visibility_tenant): a lab
      // member's request is mirrored to their L-19 log; a prospect has no org to mirror it to yet.
      await ctx.recordAudit({
        action: 'create', objectType: 'document_request', objectId: documentRequestId,
        ...(isProspect ? {} : { clientVisibility: 'visible' as const, labOrgId: ctx.actor.labOrgId as string }),
        actorKind: ctx.actor.kind, actorUserId: ctx.actor.userId,
        details: { ref, request_type: input.requestType, items: itemCount },
      });
      const emitted = await ctx.emit(
        ContentDocumentRequestSubmitted,
        {
          document_request_id: typed.documentRequest(documentRequestId),
          ...(isProspect ? {} : { lab_org_id: typed.labOrg(ctx.actor.labOrgId as string) }),
          request_type: input.requestType,
          due_at: dueAt,
        },
        { aggregateId: documentRequestId },
      );
      if (!emitted.ok) return emitted;
      return ok({ documentRequestId, ref, dueAt, itemCount });
    });
  },
});

export const AssignDocumentRequest = defineCommand({
  name: 'content.AssignDocumentRequest',
  input: z.object({ documentRequestId: z.uuid(), ndaEnvelopeRef: z.string().trim().max(200).nullable().default(null) }),
  output: z.object({ documentRequestId: z.uuid(), status: z.enum(['nda_pending', 'in_progress']) }),
  consequential: false,
  errors: ['CONTENT.NOT_FOUND', 'CONTENT.CONFLICT', 'CONTENT.FORBIDDEN'],
  authorize: (actor) => isStaffWith(actor, ['security_admin', 'legal_approver', 'delivery_lead']),
  handler: async (ctx, input) => {
    const request = await findDocumentRequest(ctx.tx, input.documentRequestId);
    if (!request) return fail(CONTENT_ERRORS.notFound);
    if (request.status !== 'submitted') return fail(CONTENT_ERRORS.conflict);
    const assignedStaffId = await staffMemberForUser(ctx.tx, ctx.actor.userId as string);
    if (assignedStaffId === null) return fail(CONTENT_ERRORS.forbidden);
    const items = await listRequestItems(ctx.tx, request.id);
    const needsNda = items.some((i) => i.accessMode === 'nda_request') && request.ndaStatus !== 'signed';
    const status = needsNda ? 'nda_pending' : 'in_progress';
    return ctx.asWriter('content', async (w) => {
      const moved = await setRequestStatus(w, request.id, {
        status, from: ['submitted'], assignedStaffId,
        ...(needsNda ? { ndaStatus: 'pending' as const, ndaEnvelopeRef: input.ndaEnvelopeRef } : {}),
      });
      if (!moved) return fail(CONTENT_ERRORS.conflict);
      await ctx.recordAudit({ action: 'edit', objectType: 'document_request', objectId: request.id, ...tenant(request.labOrgId), details: { status, nda: needsNda } });
      return ok({ documentRequestId: request.id, status });
    });
  },
});

export const RecordNdaSigned = defineCommand({
  name: 'content.RecordNdaSigned',
  input: z.object({ documentRequestId: z.uuid().nullable().default(null), ndaEnvelopeRef: z.string().trim().min(1).max(200) }),
  output: z.object({ documentRequestId: z.uuid() }),
  consequential: false,
  errors: ['CONTENT.NOT_FOUND', 'CONTENT.CONFLICT'],
  authorize: (actor) => isAnySystem(actor) || isStaffWith(actor, ['security_admin', 'legal_approver']),
  handler: async (ctx, input) => {
    const request = input.documentRequestId === null
      ? await findRequestByEnvelope(ctx.tx, input.ndaEnvelopeRef)
      : await findDocumentRequest(ctx.tx, input.documentRequestId);
    if (!request) return fail(CONTENT_ERRORS.notFound);
    if (request.ndaStatus === 'signed') return ok({ documentRequestId: request.id });
    if (request.status !== 'nda_pending') return fail(CONTENT_ERRORS.conflict);
    return ctx.asWriter('content', async (w) => {
      if (!(await setRequestStatus(w, request.id, { status: 'in_progress', from: ['nda_pending'], ndaStatus: 'signed', ndaEnvelopeRef: input.ndaEnvelopeRef }))) {
        return fail(CONTENT_ERRORS.conflict);
      }
      await ctx.recordAudit({ action: 'edit', objectType: 'document_request', objectId: request.id, ...tenant(request.labOrgId), details: { nda_status: 'signed' } });
      return ok({ documentRequestId: request.id });
    });
  },
});

export const FulfilDocumentRequest = defineCommand({
  name: 'content.FulfilDocumentRequest',
  input: z.object({ documentRequestId: z.uuid(), responseFileIds: z.array(z.uuid()).max(50).default([]) }),
  output: z.object({ documentRequestId: z.uuid(), releasedItemCount: z.number().int().nonnegative() }),
  consequential: false,
  errors: ['CONTENT.NDA_REQUIRED', 'CONTENT.ITEM_NOT_CURRENT', 'CONTENT.QUESTIONNAIRE_REQUIRED', 'CONTENT.NOT_FOUND', 'CONTENT.CONFLICT'],
  authorize: (actor) => isStaffWith(actor, ['security_admin', 'legal_approver', 'delivery_lead']),
  handler: async (ctx, input) => {
    const request = await findDocumentRequest(ctx.tx, input.documentRequestId);
    if (!request) return fail(CONTENT_ERRORS.notFound);
    if (request.status !== 'in_progress') return fail(CONTENT_ERRORS.conflict);
    const items = await listRequestItems(ctx.tx, request.id);
    // CNT-10: an NDA item is released only after a signed NDA.
    if (items.some((i) => i.accessMode === 'nda_request') && request.ndaStatus !== 'signed') return fail(CONTENT_ERRORS.ndaRequired);
    const notCurrent = items.find((i) => i.status !== 'current');
    if (notCurrent !== undefined) return fail({ ...CONTENT_ERRORS.itemNotCurrent, details: { title: notCurrent.title, status: notCurrent.status } });
    if (request.requestType === 'questionnaire' && input.responseFileIds.length === 0) return fail(CONTENT_ERRORS.questionnaireRequired);
    return ctx.asWriter('content', async (w) => {
      if (!(await setRequestStatus(w, request.id, { status: 'fulfilled', from: ['in_progress'], fulfilled: true, responseFileIds: input.responseFileIds }))) {
        return fail(CONTENT_ERRORS.conflict);
      }
      // One audit record per release, mirrored to the lab's L-19 when the requester is a tenant member (C16).
      for (const item of items) {
        await markItemReleased(w, item.id);
        await ctx.recordAudit({
          action: 'download', objectType: 'diligence_document', objectId: item.diligenceDocumentId,
          ...tenant(request.labOrgId),
          details: { document_request_ref: request.ref, title: item.title, access_mode: item.accessMode },
        });
      }
      await ctx.recordAudit({ action: 'edit', objectType: 'document_request', objectId: request.id, ...tenant(request.labOrgId), details: { status: 'fulfilled', items: items.length } });
      const emitted = await ctx.emit(
        ContentDocumentRequestFulfilled,
        { document_request_id: typed.documentRequest(request.id), ...(request.labOrgId ? { lab_org_id: typed.labOrg(request.labOrgId) } : {}) },
        { aggregateId: request.id },
      );
      if (!emitted.ok) return emitted;
      return ok({ documentRequestId: request.id, releasedItemCount: items.length });
    });
  },
});

export const DeclineDocumentRequest = defineCommand({
  name: 'content.DeclineDocumentRequest',
  input: z.object({ documentRequestId: z.uuid(), reason: z.string().trim().min(10).max(500) }),
  output: z.object({ documentRequestId: z.uuid() }),
  consequential: false,
  errors: ['CONTENT.NOT_FOUND', 'CONTENT.CONFLICT'],
  authorize: (actor) => isStaffWith(actor, ['security_admin', 'legal_approver', 'delivery_lead']),
  handler: async (ctx, input) => {
    const request = await findDocumentRequest(ctx.tx, input.documentRequestId);
    if (!request) return fail(CONTENT_ERRORS.notFound);
    return ctx.asWriter('content', async (w) => {
      if (!(await setRequestStatus(w, request.id, { status: 'declined', from: ['submitted', 'nda_pending', 'in_progress'], declineReason: input.reason }))) {
        return fail(CONTENT_ERRORS.conflict);
      }
      await ctx.recordAudit({ action: 'edit', objectType: 'document_request', objectId: request.id, ...tenant(request.labOrgId), details: { status: 'declined' } });
      return ok({ documentRequestId: request.id });
    });
  },
});

/** `content.document_request_sla` (§7, hourly): requests past `due_at` for the A-01 tile and a staff reminder. */
export const WatchDocumentRequestSla = defineCommand({
  name: 'content.WatchDocumentRequestSla',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ overdue: z.number().int().nonnegative() }),
  consequential: false,
  errors: [],
  authorize: (actor) => actor.kind === 'system' && actor.job === 'content.document_request_sla',
  handler: async (ctx, input) => {
    const overdue = await listOverdueRequests(ctx.tx, ctx.now, input.batchSize);
    for (const request of overdue) {
      await ctx.recordAudit({ action: 'view', objectType: 'document_request', objectId: request.id, details: { overdue: true, due_at: request.dueAt, ref: request.ref } });
    }
    return ok({ overdue: overdue.length });
  },
});

/** A staff action on a tenant's request is mirrored to that lab's L-19 log (C16); a prospect has no org yet. */
function tenant(labOrgId: string | null): { clientVisibility: 'visible'; labOrgId: string } | Record<string, never> {
  return labOrgId === null ? {} : { clientVisibility: 'visible', labOrgId };
}

/** Business days without a holiday calendar yet: weekends are skipped (reported for 26's business calendar). */
export function addBusinessDays(fromIso: string, days: number): string {
  const d = new Date(fromIso);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) left -= 1;
  }
  return d.toISOString();
}
