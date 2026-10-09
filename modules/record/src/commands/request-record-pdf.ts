/**
 * record.RequestRecordPdf (19 §3.10; E-35 "Download PDF", E-36 "PDF only"): a snapshot of own final entries (their
 * current versions) and signed letters, queued for `record.render_record_pdf`. HTML stays canonical.
 */
import { RecordSnapshotRequested } from '@pantheons/contracts/record';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { normaliseSections, PUBLIC_SECTIONS } from '../domain/sharing';
import { findCurrentVersion } from '../infra/entries';
import { findLetter, findRequest } from '../infra/letters';
import { insertSnapshot } from '../infra/sharing';
import { newId } from './_ops/entries';
import { fail, isPractitioner, ownPractitionerId, typed } from './_support';

export const RequestRecordPdf = defineCommand({
  name: 'record.RequestRecordPdf',
  input: z.object({
    sections: z.array(z.enum(PUBLIC_SECTIONS)).default(['masthead', 'engagements']),
    entryLineageIds: z.array(z.uuid()).max(200).default([]),
    letterIds: z.array(z.uuid()).max(50).default([]),
  }),
  output: z.object({ snapshotId: z.uuid() }),
  consequential: false,
  errors: ['RECORD.SNAPSHOT_SCOPE_EMPTY', 'RECORD.ITEM_NOT_OWN'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const practitionerId = ownPractitionerId(ctx);
    if (input.entryLineageIds.length === 0 && input.letterIds.length === 0) return fail(RECORD_ERRORS.snapshotScopeEmpty);
    const entryIds: string[] = [];
    for (const lineageId of input.entryLineageIds) {
      const e = await findCurrentVersion(ctx.tx, lineageId);
      if (!e || e.practitioner_id !== practitionerId || e.status !== 'final') return fail(RECORD_ERRORS.itemNotOwn);
      entryIds.push(e.id);
    }
    for (const letterId of input.letterIds) {
      const l = await findLetter(ctx.tx, letterId);
      const r = l ? await findRequest(ctx.tx, l.request_id) : null;
      if (!l || !r || r.practitioner_id !== practitionerId || l.status !== 'signed') return fail(RECORD_ERRORS.itemNotOwn);
    }
    const id = newId(ctx);
    return ctx.asWriter('record', async (w) => {
      await insertSnapshot(w, { id, practitionerId, sections: normaliseSections(input.sections), entryIds, letterIds: input.letterIds, isMvpBasic: false });
      const emitted = await ctx.emit(RecordSnapshotRequested, { snapshot_id: typed.snapshot(id) }, { aggregateId: id, subjectPractitionerId: practitionerId });
      if (!emitted.ok) return emitted;
      return ok({ snapshotId: id });
    });
  },
});
