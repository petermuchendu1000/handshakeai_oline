import { GetAppealDraft } from '@pantheons/contracts/standing';
import { defineQuery, formatTypedId, ok } from '@pantheons/kernel';
import { appealSubjectForDr, isLate } from '../domain/appeals';
import { CONTRACTING_ENTITY_CALENDAR } from '../infra/case-kernel';
import { accountReview, addBusinessDays, appealsOfSubject, calendarId, draft, practitionerTexts, reviewReasons } from '../infra/case-repo';
import { readNumbers } from '../infra/parameters';
import { ownDecisionRecord } from '../infra/subject-repo';
import { isPractitioner } from '../commands/authorize';
import { uuidOf } from '../commands/shared';
import { appealSummaryOf } from './views';

/** `GetAppealDraft` (18 §5.2; E-42): reasons, the autosaved draft, limits and the decision date if sent now. */
export const getAppealDraft = defineQuery(GetAppealDraft, {
  authorize: (actor) => isPractitioner(actor),
  handler: async (ctx, input) => {
    const pid = ctx.actor.practitionerId as string;
    const id = uuidOf(input.subject.id);
    if (!id) return ok(null);
    let subjectType: string;
    let subjectId: string;
    let subjectKey: string;
    let subjectRef: string | null = null;
    let respondByAt: string | null = null;
    let reasons: { position: number; reasonCode: string; labelKey: string | null; sentence: string | null }[] = [];
    if (input.subject.type === 'account_review') {
      const review = await accountReview(ctx.tx, id);
      if (!review || review.practitioner_id !== pid) return ok(null);
      const rows = await reviewReasons(ctx.tx, review.id);
      const texts = await practitionerTexts(ctx.tx, rows.map((r) => r.sentence_sha256));
      reasons = rows.map((r) => ({ position: r.position, reasonCode: `${r.family}/${r.code}`, labelKey: r.practitioner_label_key, sentence: texts.get(r.sentence_sha256) ?? null }));
      subjectType = 'account_review';
      subjectId = review.id;
      subjectKey = formatTypedId('arv', review.id);
      subjectRef = review.ref;
      respondByAt = review.respond_by_at;
    } else {
      const dr = await ownDecisionRecord(ctx.tx, id);
      const mapped = dr ? appealSubjectForDr(dr.subject_type) : null;
      if (!dr || !mapped) return ok(null);
      subjectType = mapped;
      subjectId = dr.subject_id;
      subjectKey = formatTypedId('dcr', dr.id);
      reasons = [{ position: 1, reasonCode: dr.reason_code, labelKey: null, sentence: null }];
    }
    const appeals = await appealsOfSubject(ctx.tx, subjectType, subjectId);
    const existing = appeals.find((a) => a.review_level === input.reviewLevel && a.status !== 'withdrawn') ?? null;
    const parent = input.reviewLevel === 2 ? (appeals.find((a) => a.review_level === 1 && a.status === 'decided') ?? null) : null;
    const d = await draft(ctx.tx, pid, subjectType, subjectId, input.reviewLevel);
    const limits = await readNumbers(ctx, ['standing.appeal_statement_max_chars', 'standing.appeal_max_attachments', 'standing.appeal_max_file_bytes']);
    // "They'll decide by …" (E-42 step 3): the date the SLA-APPEAL clock would give if sent now; null when C4 is not set.
    let decisionDue: string | null = null;
    const sla = await ctx.getParameter<unknown>('C4.appeal_sla_business_days', ctx.now);
    const cal = await calendarId(ctx.tx, CONTRACTING_ENTITY_CALENDAR);
    if (sla.ok && typeof sla.value.value === 'number' && cal) decisionDue = await addBusinessDays(ctx.tx, cal, ctx.now, sla.value.value);
    return ok({
      subjectKey, subjectRef, reasons,
      draft: d ? { step: d.current_step, content: d.content, revision: d.revision, savedAt: d.updated_at } : null,
      limits: limits.ok ? { maxChars: limits.value['standing.appeal_statement_max_chars'], maxAttachments: limits.value['standing.appeal_max_attachments'], maxFileBytes: limits.value['standing.appeal_max_file_bytes'] } : null,
      isLate: respondByAt !== null && isLate(Date.parse(ctx.now), respondByAt), respondByAt, decisionDueIfSentNow: decisionDue,
      existingAppeal: existing ? appealSummaryOf(existing) : null, parentAppealId: parent ? formatTypedId('apl', parent.id) : null,
    });
  },
});
