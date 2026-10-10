/**
 * Legal-hub commands (23 §3.3, §4.4, §5.1; C19, C3; invariants CNT-3, CNT-4).
 *
 * `PublishLegalDocumentVersion` runs from the MDX sync on merge with the `legal_approver` of record. A material
 * change to practitioner-facing terms is consequential: it writes a `TERMS-CHANGE/publish` Decision Record before
 * the version row, and it is refused when the notice period is shorter than the published one
 * (`CONTENT.NOTICE_TOO_SHORT`). Only one scheduled version per document exists at a time (§10.2).
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { ContentLegalDocumentEffective, ContentLegalDocumentPublished, LEGAL_ACCEPTANCE_CONTEXTS, LEGAL_DOCUMENT_KEYS } from '@pantheons/contracts/content';
import { z } from 'zod';
import { checkNoticeAndStatus, checkPlainSummary, isPractitionerFacing } from '../domain/legal';
import {
  attachLegalRenderings, findLegalDocumentById, findLegalDocumentByKey, findLegalVersionById, insertAcceptance,
  insertLegalVersion, listLegalVersions, listScheduledDue, nextLegalVersionNo, setLegalPointers,
  setLegalVersionStatus,
} from '../infra/legal-repo';
import { revalidate } from '../infra/runtime';
import { CONTENT_ERRORS, commitmentParam, fail, isAnySystem, isLabMember, isPractitioner, isStaffWith, typed } from './_support';
import { decide } from './_decide';

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const civilDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const PublishLegalDocumentVersion = defineCommand({
  name: 'content.PublishLegalDocumentVersion',
  input: z.object({
    legalDocumentKey: z.enum(LEGAL_DOCUMENT_KEYS),
    versionLabel: z.string().regex(/^v[0-9]+\.[0-9]+$/),
    effectiveOn: civilDate,
    isMaterial: z.boolean(),
    nonMaterialReason: z.string().trim().min(3).max(500).nullable().default(null),
    plainSummary: z.array(z.string().trim().min(1).max(400)).min(1).max(8),
    changeSummary: z.string().trim().min(1).max(500),
    sourceSha256: sha256,
    gitCommitSha: z.string().regex(/^[0-9a-f]{40}$/),
    approvedByStaffId: z.uuid(),
    reasonCode: z.enum(['material_change', 'legal_requirement', 'clarification']).default('clarification'),
    reasoning: z.string().trim().min(1).max(4000).default('Published from the merged pull request.'),
  }),
  output: z.object({
    legalDocumentId: z.uuid(),
    versionId: z.uuid(),
    versionNo: z.number().int().positive(),
    status: z.enum(['scheduled', 'in_force']),
    decisionRecordId: z.uuid().nullable(),
  }),
  // Not declared `consequential`: 23 §5.1 writes the DR only for a MATERIAL change to practitioner-facing terms,
  // and the kernel's consequential guard would demand one for a first or non-material version too. The handler
  // records `TERMS-CHANGE/publish` itself exactly when the document document says it must (00 §12.1).
  consequential: false,
  commitments: ['C19', 'C3'],
  errors: ['CONTENT.NOTICE_TOO_SHORT', 'CONTENT.LEGAL_APPROVER_REQUIRED', 'CONTENT.PENDING_VERSION_EXISTS', 'CONTENT.NOT_FOUND', 'CONTENT.CONFLICT'],
  authorize: (actor) => isStaffWith(actor, ['legal_approver']) || isAnySystem(actor),
  handler: async (ctx, input) => {
    const doc = await findLegalDocumentByKey(ctx.tx, input.legalDocumentKey);
    if (!doc) return fail(CONTENT_ERRORS.notFound);
    const summary = checkPlainSummary(input.plainSummary);
    if (!summary.ok) return fail({ ...CONTENT_ERRORS.validation, details: { field: 'plainSummary', reason: summary.reason } });
    const existing = await listLegalVersions(ctx.tx, doc.id, 50);
    if (existing.some((v) => v.versionLabel === input.versionLabel)) {
      // Idempotent: the same label from a redeployed release is the version that is already there.
      const already = existing.find((v) => v.versionLabel === input.versionLabel);
      return ok({ legalDocumentId: doc.id, versionId: already?.id as string, versionNo: already?.versionNo as number, status: already?.status === 'in_force' ? 'in_force' : 'scheduled', decisionRecordId: already?.decisionRecordId ?? null });
    }
    // §10.2: only one pending version; the later one must withdraw or replace the pending one.
    if (existing.some((v) => v.status === 'scheduled')) return fail(CONTENT_ERRORS.pendingVersionExists);
    // C19's contracted period when 25 has it in force, 23's stopgap of the same value until then (see
    // `commitmentParam`). A material change never takes effect sooner than whichever is in force (CNT-4).
    const noticeDays = await commitmentParam(ctx, 'C19.terms_change_notice_days', 'content.terms_change_notice_days');
    if (!noticeDays.ok) return noticeDays;
    const versionNo = await nextLegalVersionNo(ctx.tx, doc.id);
    const checked = checkNoticeAndStatus({
      today: ctx.now.slice(0, 10),
      effectiveOn: input.effectiveOn,
      isMaterial: input.isMaterial,
      isFirstVersion: versionNo === 1,
      nonMaterialReason: input.nonMaterialReason,
      noticeDays: noticeDays.value,
    });
    if (!checked.ok) {
      if (checked.reason === 'notice_too_short') {
        return fail({ ...CONTENT_ERRORS.noticeTooShort, details: { noticeDays: checked.noticeDays, requiredDays: checked.requiredDays } });
      }
      return fail({ ...CONTENT_ERRORS.validation, details: { field: 'nonMaterialReason', reason: checked.reason } });
    }
    // 00 §12.1: a material change to practitioner-facing terms is a decision, so it carries a DR.
    const needsDr = input.isMaterial && versionNo > 1 && isPractitionerFacing(doc.key);
    let decisionRecordId: string | null = null;
    if (needsDr) {
      const dr = await decide(ctx, {
        action: 'TERMS-CHANGE/publish',
        reasonCode: input.reasonCode === 'clarification' ? 'material_change' : input.reasonCode,
        reasoning: input.reasoning,
        subject: { type: 'legal_document', id: doc.id },
        commitments: ['C19', 'C3'],
        facts: { legal_document_key: doc.key, version_label: input.versionLabel, effective_on: input.effectiveOn },
      });
      if (!dr.ok) return dr;
      // `ctx.recordDecision` answers the **typed** id `dcr_…` (00 §9.1) and Postgres rejects `'dcr_…'::uuid`
      // outright. Converted once, here, so only one form of the id exists below — two forms of one id inside a
      // single function is how a missed conversion survives a reading. Two of the sinks reject the typed form
      // outright: `legal_document_versions.decision_record_id` (a uuid column, and the failure arrives as an
      // opaque `25P02` from the aborted transaction) and this command's `z.uuid()` output. The audit row and the
      // outbox envelope happen to tolerate either form today — `packages/db/src/audit.ts` `uuidOrNull` and
      // `app.any_id_to_uuid` inside `platform.append_outbox_envelope` both normalise — but they are uuid sinks
      // all the same and are fed the uuid form rather than relying on that. The event *payload* is the one place
      // that wants the typed id, and it says so at the point of use by calling `typed.dr(...)`.
      decisionRecordId = toUuid(dr.value.decisionRecordId);
    }
    return ctx.asWriter('content', async (w) => {
      const versionId = await insertLegalVersion(w, {
        legalDocumentId: doc.id,
        versionNo,
        versionLabel: input.versionLabel,
        effectiveOn: input.effectiveOn,
        isMaterial: input.isMaterial,
        nonMaterialReason: input.nonMaterialReason,
        plainSummary: input.plainSummary,
        changeSummary: input.changeSummary,
        sourceSha256: input.sourceSha256,
        gitCommitSha: input.gitCommitSha,
        approvedByStaffId: input.approvedByStaffId,
        decisionRecordId,
        status: checked.status,
      });
      if (checked.status === 'in_force') {
        const previous = existing.find((v) => v.status === 'in_force');
        if (previous) await setLegalVersionStatus(w, previous.id, 'superseded');
        await setLegalPointers(w, doc.id, { currentVersionId: versionId, pendingVersionId: null });
      } else {
        await setLegalPointers(w, doc.id, { pendingVersionId: versionId });
      }
      await ctx.recordAudit({
        action: 'publish', objectType: 'legal_document_version', objectId: versionId,
        ...(decisionRecordId ? { decisionRecordId } : {}),
        details: { legal_document_key: doc.key, version_label: input.versionLabel, status: checked.status, is_material: input.isMaterial },
      });
      const emitted = await ctx.emit(
        ContentLegalDocumentPublished,
        {
          legal_document_key: doc.key,
          version_id: typed.legalVersion(versionId),
          version_label: input.versionLabel,
          effective_on: input.effectiveOn,
          is_material: input.isMaterial,
          audience: doc.audience,
          ...(decisionRecordId ? { decision_record_id: typed.dr(decisionRecordId) } : {}),
        },
        // The kernel copies the last recorded decision's **typed** id into the envelope unless the meta names
        // one (`packages/kernel/src/command.ts`), so name the uuid form: the envelope's `decision_record_id` is
        // a uuid column, and this does not lean on the platform function normalising it on the way in.
        { aggregateId: doc.id, decisionRecordId },
      );
      if (!emitted.ok) return emitted;
      await revalidate([`route:${doc.route}`, 'legal:hub', `legal:${doc.key}`]);
      return ok({ legalDocumentId: doc.id, versionId, versionNo, status: checked.status, decisionRecordId });
    });
  },
});

export const WithdrawLegalDocumentVersion = defineCommand({
  name: 'content.WithdrawLegalDocumentVersion',
  input: z.object({ versionId: z.uuid(), reason: z.string().trim().min(3).max(500) }),
  output: z.object({ versionId: z.uuid(), decisionRecordId: z.uuid().nullable() }),
  // As above: the reversal DR exists only when the publication recorded one (23 §5.1).
  consequential: false,
  commitments: ['C19'],
  errors: ['CONTENT.ALREADY_IN_FORCE', 'CONTENT.NOT_FOUND'],
  authorize: (actor) => isStaffWith(actor, ['legal_approver']),
  handler: async (ctx, input) => {
    const version = await findLegalVersionById(ctx.tx, input.versionId);
    if (!version) return fail(CONTENT_ERRORS.notFound);
    if (version.status !== 'scheduled') return fail(CONTENT_ERRORS.alreadyInForce);
    const doc = await findLegalDocumentById(ctx.tx, version.legalDocumentId);
    // The reversal DR is written only when the publication recorded one (23 §5.1).
    let decisionRecordId: string | null = null;
    if (version.decisionRecordId !== null) {
      const dr = await decide(ctx, {
        action: 'TERMS-CHANGE/withdraw',
        reasonCode: 'clarification',
        reasoning: input.reason,
        subject: { type: 'legal_document_version', id: version.id },
        commitments: ['C19'],
        reversesDrId: version.decisionRecordId,
        facts: { version_label: version.versionLabel },
      });
      if (!dr.ok) return dr;
      // Typed `dcr_…` in, uuid out, as above: the audit row and this command's `z.uuid()` output both take a uuid.
      decisionRecordId = toUuid(dr.value.decisionRecordId);
    }
    return ctx.asWriter('content', async (w) => {
      if (!(await setLegalVersionStatus(w, version.id, 'withdrawn'))) return fail(CONTENT_ERRORS.alreadyInForce);
      await setLegalPointers(w, version.legalDocumentId, { pendingVersionId: null });
      await ctx.recordAudit({
        action: 'edit', objectType: 'legal_document_version', objectId: version.id,
        ...(decisionRecordId ? { decisionRecordId } : {}),
        details: { status: 'withdrawn', version_label: version.versionLabel },
      });
      if (doc) await revalidate([`route:${doc.route}`, 'legal:hub', `legal:${doc.key}`]);
      return ok({ versionId: version.id, decisionRecordId });
    });
  },
});

export const RecordLegalAcceptance = defineCommand({
  name: 'content.RecordLegalAcceptance',
  input: z.object({
    legalDocumentVersionId: z.uuid(),
    context: z.enum(LEGAL_ACCEPTANCE_CONTEXTS),
    pageId: z.string().regex(/^[MESWLA]-[0-9]{2}$/),
    textSha256: sha256,
  }),
  output: z.object({ acceptanceId: z.uuid(), created: z.boolean() }),
  consequential: false,
  errors: ['CONTENT.VERSION_NOT_ACCEPTABLE', 'CONTENT.NOT_FOUND'],
  authorize: (actor) => isPractitioner(actor) || isLabMember(actor) || (actor.kind === 'staff' && actor.userId !== null),
  handler: async (ctx, input) => {
    const version = await findLegalVersionById(ctx.tx, input.legalDocumentVersionId);
    if (!version) return fail(CONTENT_ERRORS.notFound);
    if (version.status !== 'in_force' && version.status !== 'scheduled') return fail(CONTENT_ERRORS.versionNotAcceptable);
    return ctx.asWriter('content', async (w) => {
      const accepted = await insertAcceptance(w, {
        userId: ctx.actor.userId as string,
        legalDocumentVersionId: version.id,
        context: input.context,
        pageId: input.pageId,
        textSha256: input.textSha256,
      });
      if (accepted.created) {
        await ctx.recordAudit({
          action: 'create', objectType: 'legal_acceptance', objectId: accepted.id,
          actorKind: ctx.actor.kind, actorUserId: ctx.actor.userId,
          details: { context: input.context, page_id: input.pageId, version_label: version.versionLabel },
        });
      }
      return ok({ acceptanceId: accepted.id, created: accepted.created });
    });
  },
});

/** `content.legal_effective` (§7, daily 00:05 in the entity's zone): the pointer moves on `effective_on`. */
export const ApplyEffectiveLegalVersions = defineCommand({
  name: 'content.ApplyEffectiveLegalVersions',
  input: z.object({ batchSize: z.number().int().min(1).max(200).default(50) }),
  output: z.object({ applied: z.number().int().nonnegative() }),
  consequential: false,
  errors: [],
  authorize: (actor) => actor.kind === 'system' && actor.job === 'content.legal_effective',
  handler: async (ctx, input) => {
    const due = await listScheduledDue(ctx.tx, ctx.now.slice(0, 10), input.batchSize);
    let applied = 0;
    for (const version of due) {
      const doc = await findLegalDocumentById(ctx.tx, version.legalDocumentId);
      const versions = await listLegalVersions(ctx.tx, version.legalDocumentId, 50);
      const previous = versions.find((v) => v.status === 'in_force');
      const done = await ctx.asWriter('content', async (w) => {
        if (!(await setLegalVersionStatus(w, version.id, 'in_force'))) return ok(false);
        if (previous) await setLegalVersionStatus(w, previous.id, 'superseded');
        await setLegalPointers(w, version.legalDocumentId, { currentVersionId: version.id, pendingVersionId: null });
        await ctx.recordAudit({ action: 'edit', objectType: 'legal_document_version', objectId: version.id, details: { status: 'in_force', version_label: version.versionLabel } });
        const emitted = await ctx.emit(
          ContentLegalDocumentEffective,
          { legal_document_key: doc?.key ?? '', version_id: typed.legalVersion(version.id) },
          { aggregateId: version.legalDocumentId },
        );
        if (!emitted.ok) return emitted;
        return ok(true);
      });
      if (!done.ok) return done;
      if (done.value) {
        applied += 1;
        if (doc) await revalidate([`route:${doc.route}`, 'legal:hub', `legal:${doc.key}`]);
      }
    }
    return ok({ applied });
  },
});

/** `content.render_legal_pdf` (§7): attaches the tagged PDF and DOCX rendered from the same source. */
export const AttachLegalRenderings = defineCommand({
  name: 'content.AttachLegalRenderings',
  input: z.object({ versionId: z.uuid(), pdfFileId: z.uuid().nullable().default(null), docxFileId: z.uuid().nullable().default(null) }),
  output: z.object({ versionId: z.uuid() }),
  consequential: false,
  errors: ['CONTENT.NOT_FOUND'],
  authorize: (actor) => (actor.kind === 'system' && actor.job === 'content.render_legal_pdf') || isStaffWith(actor, ['legal_approver']),
  handler: async (ctx, input) => {
    const version = await findLegalVersionById(ctx.tx, input.versionId);
    if (!version) return fail(CONTENT_ERRORS.notFound);
    return ctx.asWriter('content', async (w) => {
      await attachLegalRenderings(w, version.id, { pdfFileId: input.pdfFileId, docxFileId: input.docxFileId });
      await ctx.recordAudit({ action: 'edit', objectType: 'legal_document_version', objectId: version.id, details: { attached: input.pdfFileId !== null ? 'pdf' : 'docx' } });
      return ok({ versionId: version.id });
    });
  },
});
