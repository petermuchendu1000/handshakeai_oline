/**
 * `standing.SubmitFurtherReview` (18 §3.3, §4.9): a level-2 review on new evidence after a decision. Requires new
 * evidence (at least one new attachment, pointer or a statement of the new facts); level-1 deciders are excluded
 * (`decided_earlier_level`); a new SLA-APPEAL clock starts. Beyond level 2 there is no in-product route (Q-3.8).
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { STANDING_ERRORS } from '../domain/errors';
import { EVIDENCE_MEDIA_KINDS } from '../domain/attach-evidence';
import { appeal, appealsOfSubject, decisionOf, deleteDraft, newAppealRef, storeText } from '../infra/case-repo';
import { readNumber } from '../infra/parameters';
import { appealSla, createAppeal } from './appeal-core';
import { isPractitioner } from './authorize';
import { locale, uuidOf } from './shared';
import { POINTER_RECORD_TYPES, recordRequestParts } from './submit-appeal';

export const SubmitFurtherReview = defineCommand({
  name: 'standing.SubmitFurtherReview',
  consequential: false,
  input: z.object({
    parentAppealId: z.string().min(1),
    statement: z.string().max(20_000).optional(),
    attachments: z.array(z.object({ fileId: z.string().min(1), mediaKind: z.enum(EVIDENCE_MEDIA_KINDS), caption: z.string().max(500).optional(), description: z.string().max(2000).optional() })).max(10).default([]),
    pointers: z.array(z.object({ recordType: z.enum(POINTER_RECORD_TYPES), recordId: z.string().min(1) })).max(10).default([]),
    idempotencyKey: z.uuid(),
  }),
  output: z.object({ appealId: z.string(), ref: z.string(), decisionDueAt: z.string() }),
  errors: ['STANDING.NEW_EVIDENCE_REQUIRED', 'STANDING.REVIEW_LEVELS_EXHAUSTED'],
  authorize: (actor) => isPractitioner(actor),
  handler: async (ctx, input) => {
    const pid = uuidOf(input.parentAppealId);
    const parent = pid ? await appeal(ctx.tx, pid) : null;
    if (!parent || parent.practitioner_id !== ctx.actor.practitionerId) return fail(STANDING_ERRORS.notFound);
    const decided = await decisionOf(ctx.tx, parent.id);
    if (parent.status !== 'decided' || decided?.status !== 'published') return fail(STANDING_ERRORS.subjectNotReviewable);
    const levelsMax = await readNumber(ctx, 'C4.appeal_levels_max');
    if (!levelsMax.ok) return levelsMax;
    if (parent.review_level >= levelsMax.value + 1) return fail(STANDING_ERRORS.reviewLevelsExhausted);
    if (!input.statement?.trim() && input.attachments.length === 0 && input.pointers.length === 0) return fail(STANDING_ERRORS.newEvidenceRequired);
    if ((await appealsOfSubject(ctx.tx, parent.subject_type, parent.subject_id)).some((a) => a.review_level === 2 && a.status !== 'withdrawn')) return fail(STANDING_ERRORS.appealAlreadyOpen);
    const sla = await appealSla(ctx);
    if (!sla.ok) return sla;
    const rows = await sqlOf(ctx.tx)<{ id: string }[]>`select app.uuid_v5('standing.appeal', ${input.idempotencyKey}) as id`;
    const appealId = (rows[0] as { id: string }).id;
    return ctx.asWriter('standing', async (w) => {
      const statementSha = input.statement?.trim() ? await storeText(w, 'appeal_statement', input.statement, locale(ctx), parent.practitioner_id) : null;
      const baseRef = parent.ref.replace(/-R\d$/, '');
      const exclusions = [
        ...(ctx.actor.userId ? [{ userId: ctx.actor.userId, rule: 'is_subject' }] : []),
        ...(parent.assigned_reviewer_user_id ? [{ userId: parent.assigned_reviewer_user_id, rule: 'decided_earlier_level', sourceRefType: 'appeal', sourceRefId: parent.id }] : []),
        ...(decided.decided_by_user_id ? [{ userId: decided.decided_by_user_id, rule: 'decided_earlier_level', sourceRefType: 'appeal', sourceRefId: parent.id }] : []),
      ];
      const created = await createAppeal(ctx, w, {
        id: appealId, ref: await newAppealRef(w, baseRef, 2), practitionerId: parent.practitioner_id, subjectType: parent.subject_type, subjectId: parent.subject_id,
        accountReviewId: parent.account_review_id, originalDrId: decided.dr_id ?? parent.original_dr_id, reviewLevel: 2, parentAppealId: parent.id, origin: 'practitioner_request',
        statementSha256: statementSha, hasNewEvidence: true, isLate: false, lateReasonSha256: null, wantsCall: false, fieldId: parent.field_id,
        requiresFieldQualification: parent.requires_field_qualification, exclusionFacts: exclusions,
      }, sla.value);
      if (!created.ok) return created;
      const parts = await recordRequestParts(ctx, w, appealId, parent.practitioner_id, { responses: [], attachments: input.attachments, pointers: input.pointers }, new Map());
      if (!parts.ok) return parts;
      await deleteDraft(w, parent.practitioner_id, parent.subject_type, parent.subject_id, 2);
      return ok({ appealId: created.value.appealId, ref: created.value.ref, decisionDueAt: created.value.decisionDueAt });
    });
  },
});
