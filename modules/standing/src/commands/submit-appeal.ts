/**
 * `standing.SubmitAppeal` (18 §3.3, §4.3; E-42 "Send my request"). The practitioner asks an uninvolved person to review
 * an account review or another reviewable decision. In one transaction: appeal, per-reason responses, attachments
 * (uploads become evidence through AttachEvidence; system-record pointers wait for capture), SLA-APPEAL started,
 * exclusions, account review `in_review`, Standing event and status, draft deleted, `standing.appeal.submitted`.
 * A late request is accepted with a late reason; if a default review is already open it is merged into it (18 §4.3
 * step 4). Idempotent per `idempotencyKey` (the appeal id is derived from it).
 */
import { defineCommand, fail, ok, toUuid, type CommandContext, type Result } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { appealSubjectForDr, checkSubmissionLimits, isLate, STANCES } from '../domain/appeals';
import { STANDING_ERRORS } from '../domain/errors';
import { EVIDENCE_MEDIA_KINDS } from '../domain/attach-evidence';
import { accountReview, appeal, appealsOfSubject, citeEvidence, deleteDraft, insertAttachment, insertReasonResponse, mergeIntoAppeal, newAppealRef, reviewReasons, setReviewStatus, storeText } from '../infra/case-repo';
import { createEvidenceAttacher } from '../infra/evidence-attacher';
import { readNumbers } from '../infra/parameters';
import { decisionRecordFacts, ownDecisionRecord } from '../infra/subject-repo';
import { appealSla, createAppeal } from './appeal-core';
import { isPractitioner } from './authorize';
import { apl, locale, uuidOf } from './shared';

export const POINTER_RECORD_TYPES = ['work_log_entry', 'brief_draft', 'submission', 'review_outcome', 'challenge_outcome', 'pay_line'] as const;

export const submitAppealInput = z.object({
  /** `account_review` with an account review id, or `decision` with the practitioner's own DR id (Q-9). */
  subject: z.object({ type: z.enum(['account_review', 'decision']), id: z.string().min(1) }),
  responses: z.array(z.object({ position: z.number().int().min(1).max(10), stance: z.enum(STANCES), text: z.string().max(20_000).optional() })).max(10).default([]),
  statement: z.string().max(20_000).optional(),
  attachments: z.array(z.object({ fileId: z.string().min(1), mediaKind: z.enum(EVIDENCE_MEDIA_KINDS), caption: z.string().max(500).optional(), description: z.string().max(2000).optional(), sizeBytes: z.number().int().nonnegative().optional() })).max(50).default([]),
  pointers: z.array(z.object({ recordType: z.enum(POINTER_RECORD_TYPES), recordId: z.string().min(1) })).max(50).default([]),
  wantsCall: z.boolean().default(false),
  lateReason: z.string().max(2000).optional(),
  idempotencyKey: z.uuid(),
});

export const submitAppealOutput = z.object({ appealId: z.string(), ref: z.string(), decisionDueAt: z.string(), merged: z.boolean(), isExisting: z.boolean() });

async function appealIdFor(ctx: CommandContext, key: string): Promise<string> {
  const rows = await sqlOf(ctx.tx)<{ id: string }[]>`select app.uuid_v5('standing.appeal', ${key}) as id`;
  return (rows[0] as { id: string }).id;
}

/** Shared by SubmitAppeal and SubmitFurtherReview: responses, attachments and pointers of a request. */
export async function recordRequestParts(ctx: CommandContext, w: Parameters<typeof storeText>[0], appealId: string, practitionerId: string, input: { responses: readonly { position: number; stance: string; text?: string | undefined }[]; attachments: readonly { fileId: string; mediaKind: (typeof EVIDENCE_MEDIA_KINDS)[number]; caption?: string | undefined; description?: string | undefined }[]; pointers: readonly { recordType: string; recordId: string }[] }, reasonIds: ReadonlyMap<number, string>): Promise<Result<void>> {
  const loc = locale(ctx);
  for (const r of input.responses) {
    const sha = r.text?.trim() ? await storeText(w, 'appeal_response', r.text, loc, practitionerId) : null;
    await insertReasonResponse(w, { appealId, reasonId: reasonIds.get(r.position) ?? null, position: r.position, stance: r.stance, responseSha256: sha });
  }
  const attacher = createEvidenceAttacher({ tx: w, actor: ctx.actor, module: 'standing' });
  let pos = 0;
  for (const a of input.attachments) {
    const ev = await attacher.attachEvidence({ fileId: a.fileId, source: 'practitioner_upload', mediaKind: a.mediaKind, ...(a.description ? { description: a.description } : {}), subjectPractitionerId: practitionerId });
    if (!ev.ok) return ev;
    const caption = a.caption?.trim() ? await storeText(w, 'evidence_description', a.caption, loc, practitionerId) : null;
    const attachmentId = await insertAttachment(w, { appealId, kind: 'file', evidenceItemId: toUuid(ev.value.evidenceItemId), recordType: null, recordId: null, captionSha256: caption });
    pos += 1;
    await citeEvidence(w, { citedByType: 'appeal_attachment', citedById: attachmentId, evidenceItemId: toUuid(ev.value.evidenceItemId), position: pos, visible: true, locale: loc });
  }
  for (const p of input.pointers) {
    const recordId = uuidOf(p.recordId);
    if (!recordId) return fail({ ...STANDING_ERRORS.subjectNotReviewable, details: { pointer: p.recordType } });
    await insertAttachment(w, { appealId, kind: 'system_record', evidenceItemId: null, recordType: p.recordType, recordId, captionSha256: null });
  }
  return ok(undefined);
}

export const SubmitAppeal = defineCommand({
  name: 'standing.SubmitAppeal',
  consequential: false,
  input: submitAppealInput,
  output: submitAppealOutput,
  errors: ['STANDING.SUBJECT_NOT_REVIEWABLE', 'STANDING.APPEAL_ALREADY_OPEN', 'STANDING.LATE_REASON_REQUIRED', 'STANDING.TOO_MANY_ATTACHMENTS', 'STANDING.FILE_TOO_LARGE', 'STANDING.RESPONSE_TOO_LONG'],
  authorize: (actor) => isPractitioner(actor),
  handler: async (ctx, input) => {
    const practitionerId = ctx.actor.practitionerId as string;
    const appealId = await appealIdFor(ctx, input.idempotencyKey);
    const existing = await appeal(ctx.tx, appealId);
    if (existing) return ok({ appealId: apl(existing.id), ref: existing.ref, decisionDueAt: existing.decision_due_at, merged: false, isExisting: true });

    const limits = await readNumbers(ctx, ['standing.appeal_statement_max_chars', 'standing.appeal_max_attachments', 'standing.appeal_max_file_bytes']);
    if (!limits.ok) return limits;
    const subjectUuid = uuidOf(input.subject.id);
    if (!subjectUuid) return fail(STANDING_ERRORS.subjectNotReviewable);

    // Resolve the subject as the practitioner (RLS: only their own rows are visible).
    let subject: { type: string; id: string; accountReviewId: string | null; originalDrId: string; subjectRef: string | null; respondByAt: string | null; drAction: string | null; reasons: Map<number, string> };
    if (input.subject.type === 'account_review') {
      const review = await accountReview(ctx.tx, subjectUuid);
      if (!review || review.practitioner_id !== practitionerId || review.kind !== 'review' || !['open', 'in_review'].includes(review.status)) return fail(STANDING_ERRORS.subjectNotReviewable);
      const reasons = await reviewReasons(ctx.tx, review.id);
      subject = { type: 'account_review', id: review.id, accountReviewId: review.id, originalDrId: review.opened_dr_id, subjectRef: review.ref, respondByAt: review.respond_by_at, drAction: 'REVIEW/open', reasons: new Map(reasons.map((r) => [r.position, r.id])) };
    } else {
      const dr = await ownDecisionRecord(ctx.tx, subjectUuid);
      const mapped = dr ? appealSubjectForDr(dr.subject_type) : null;
      if (!dr || !mapped || dr.review_route_type !== 'appeal') return fail(STANDING_ERRORS.subjectNotReviewable);
      subject = { type: mapped, id: dr.subject_id, accountReviewId: null, originalDrId: dr.id, subjectRef: null, respondByAt: null, drAction: dr.action, reasons: new Map() };
    }
    const late = subject.respondByAt !== null && isLate(Date.parse(ctx.now), subject.respondByAt);
    const limitFailure = checkSubmissionLimits({
      responses: input.responses, statement: input.statement, attachments: input.attachments, pointers: input.pointers,
      maxChars: limits.value['standing.appeal_statement_max_chars'], maxAttachments: limits.value['standing.appeal_max_attachments'],
      maxFileBytes: limits.value['standing.appeal_max_file_bytes'], late, lateReason: input.lateReason,
    });
    if (limitFailure) return fail({ ...limitFailure.error, ...(limitFailure.details ? { details: limitFailure.details } : {}) });

    const live = (await appealsOfSubject(ctx.tx, subject.type, subject.id)).find((a) => a.review_level === 1 && a.status !== 'withdrawn');
    if (live && (live.origin === 'practitioner_request' || live.status === 'decided')) return fail(STANDING_ERRORS.appealAlreadyOpen);
    const sla = live ? null : await appealSla(ctx);
    if (sla && !sla.ok) return sla;

    return ctx.asWriter('standing', async (w) => {
      const loc = locale(ctx);
      const statementSha = input.statement?.trim() ? await storeText(w, 'appeal_statement', input.statement, loc, practitionerId) : null;
      const lateSha = late && input.lateReason?.trim() ? await storeText(w, 'late_reason', input.lateReason, loc, practitionerId) : null;
      if (live) {
        // A late request after the default review opened: its statement, responses and files join that review.
        await mergeIntoAppeal(w, live.id, { statementSha256: statementSha, isLate: late, lateReasonSha256: lateSha, wantsCall: input.wantsCall });
        const parts = await recordRequestParts(ctx, w, live.id, practitionerId, input, subject.reasons);
        if (!parts.ok) return parts;
        await deleteDraft(w, practitionerId, subject.type, subject.id, 1);
        return ok({ appealId: apl(live.id), ref: live.ref, decisionDueAt: live.decision_due_at, merged: true, isExisting: false });
      }
      const facts = await decisionRecordFacts(w, subject.originalDrId);
      const created = await createAppeal(ctx, w, {
        id: appealId, ref: await newAppealRef(w, subject.subjectRef, 1), practitionerId, subjectType: subject.type, subjectId: subject.id,
        accountReviewId: subject.accountReviewId, originalDrId: subject.originalDrId, reviewLevel: 1, parentAppealId: null, origin: 'practitioner_request',
        statementSha256: statementSha, hasNewEvidence: false, isLate: late, lateReasonSha256: lateSha, wantsCall: input.wantsCall, fieldId: null,
        requiresFieldQualification: facts?.is_field_gated ?? false,
        exclusionFacts: ctx.actor.userId ? [{ userId: ctx.actor.userId, rule: 'is_subject' }] : [],
      }, (sla as { ok: true; value: { value: number; ref: string; calendarId: string } }).value);
      if (!created.ok) return created;
      const parts = await recordRequestParts(ctx, w, appealId, practitionerId, input, subject.reasons);
      if (!parts.ok) return parts;
      if (subject.accountReviewId) await setReviewStatus(w, subject.accountReviewId, ['open'], 'in_review', { decidingAppealId: appealId });
      await deleteDraft(w, practitionerId, subject.type === 'account_review' ? 'account_review' : subject.type, subject.id, 1);
      return ok({ appealId: created.value.appealId, ref: created.value.ref, decisionDueAt: created.value.decisionDueAt, merged: false, isExisting: false });
    });
  },
});
