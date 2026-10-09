/**
 * record.RequestReferenceLetter (19 §3.7, §4.6; E-37, C11): eligible after a final engagement entry or
 * `record.letter_min_active_days` since admission; coverage is the owner's own final engagement and level entries in
 * the field. The draft is generated from Record facts in the same transaction (no LLM, P2); the practitioner can add
 * a note to the signer but never edit the signer's text.
 */
import { RecordLetterRequested } from '@pantheons/contracts/record';
import { defineCommand, ok, secondsBetween, type Instant } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { LETTER_PURPOSES } from '../domain/letters';
import { findCurrentVersion, findSettings, listCurrentEntries } from '../infra/entries';
import { holderName } from '../infra/issue-code';
import { countOpenRequests, insertRequest, upsertDraft } from '../infra/letters';
import { listAssignments } from '../infra/levels';
import { putText } from '../infra/sql';
import { newId } from './_ops/entries';
import { draftFor } from './_ops/letters';
import { fail, isPractitioner, ownPractitionerId, params, typed } from './_support';

export const RequestReferenceLetter = defineCommand({
  name: 'record.RequestReferenceLetter',
  input: z.object({
    fieldId: z.uuid(),
    purpose: z.enum(LETTER_PURPOSES),
    addressee: z.string().trim().max(300).nullable().default(null),
    coveredLineageIds: z.array(z.uuid()).min(1).max(20),
    emphasis: z.string().trim().max(500).nullable().default(null),
    noteToSigner: z.string().trim().max(1000).nullable().default(null),
  }),
  output: z.object({ requestId: z.uuid(), letterId: z.uuid() }),
  consequential: false,
  errors: ['RECORD.LETTER_NOT_ELIGIBLE', 'RECORD.LETTER_COVERAGE_INVALID', 'RECORD.TOO_MANY_OPEN_REQUESTS', 'RECORD.TEXT_TOO_LONG'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const practitionerId = ownPractitionerId(ctx);
    const p = await params(ctx, ['record.letter_min_active_days', 'record.letter_open_requests_max']);
    if (!p.ok) return p;
    const entries = await listCurrentEntries(ctx.tx, practitionerId);
    const completed = entries.some((e) => e.entry_type === 'engagement' && e.status === 'final');
    const admittedAt = (await listAssignments(ctx.tx, practitionerId)).find((a) => a.direction === 'initial')?.effective_at ?? null;
    const activeLongEnough = admittedAt !== null && secondsBetween(admittedAt as Instant, ctx.now) >= p.value['record.letter_min_active_days'] * 86400;
    if (!completed && !activeLongEnough) return fail(RECORD_ERRORS.letterNotEligible);
    for (const lineageId of input.coveredLineageIds) {
      const e = await findCurrentVersion(ctx.tx, lineageId);
      if (!e || e.practitioner_id !== practitionerId || e.status !== 'final' || !['engagement', 'level'].includes(e.entry_type) || e.field_id !== input.fieldId) {
        return fail({ ...RECORD_ERRORS.letterCoverageInvalid, details: { lineageId } });
      }
    }
    if ((await countOpenRequests(ctx.tx, practitionerId)) >= p.value['record.letter_open_requests_max']) return fail(RECORD_ERRORS.tooManyOpenRequests);
    const settings = await findSettings(ctx.tx, practitionerId);
    const draft = await draftFor(ctx, { purpose: input.purpose, holder: await holderName(ctx, practitionerId), recordRef: settings?.record_ref ?? 'RC-', lineageIds: input.coveredLineageIds });
    const id = newId(ctx);
    return ctx.asWriter('record', async (w) => {
      const [addresseeSha, emphasisSha, noteSha] = [
        input.addressee ? await putText(w, 'addressee', input.addressee, practitionerId) : null,
        input.emphasis ? await putText(w, 'emphasis', input.emphasis, practitionerId) : null,
        input.noteToSigner ? await putText(w, 'note_to_signer', input.noteToSigner, practitionerId) : null,
      ];
      await insertRequest(w, { id, practitionerId, fieldId: input.fieldId, purpose: input.purpose, addresseeSha, covered: input.coveredLineageIds, emphasisSha, noteSha });
      const letter = await upsertDraft(w, id, draft.templateVersion, draft.body, draft.claims);
      const emitted = await ctx.emit(RecordLetterRequested, { request_id: typed.request(id), field_id: typed.field(input.fieldId), purpose: input.purpose }, { aggregateId: id, subjectPractitionerId: practitionerId });
      if (!emitted.ok) return emitted;
      return ok({ requestId: id, letterId: letter.id });
    });
  },
});
