/**
 * `standing.capture_system_record_evidence` (18 §7, on `standing.appeal.submitted` with pointers): each "look at
 * something we have" pointer is captured as a JSON snapshot through its owner's query. The owners' read queries for
 * these records (`work.GetWorkLog`, `quality.GetReviewDetail`, `pay.GetStatement`) are not registered with typed
 * snapshot outputs yet, so this takes the document's permanent-failure path: a `system_notice` on the appeal thread
 * tells the reviewer to read the record in its own module. Idempotent per attachment.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { appeal, attachmentsOf, insertMessage, messagesOf, storeText } from '../infra/case-repo';
import { uuidOf } from './shared';

export const ON_APPEAL_SUBMITTED = 'standing.on_appeal_submitted';

export const CaptureSystemRecordEvidence = defineCommand({
  name: 'standing.CaptureSystemRecordEvidence',
  consequential: false,
  input: z.object({ appealId: z.string().min(1) }),
  output: z.object({ pointers: z.number().int(), noticed: z.number().int() }),
  authorize: (actor) => isSystem(actor, ON_APPEAL_SUBMITTED),
  handler: async (ctx, input) => {
    const id = uuidOf(input.appealId);
    const a = id ? await appeal(ctx.tx, id) : null;
    if (!a) return ok({ pointers: 0, noticed: 0 });
    const pointers = (await attachmentsOf(ctx.tx, a.id)).filter((x) => x.kind === 'system_record' && !x.captured_evidence_item_id);
    if (pointers.length === 0) return ok({ pointers: 0, noticed: 0 });
    const already = (await messagesOf(ctx.tx, { reviewId: null, appealIds: [a.id] })).some((m) => m.kind === 'system_notice' && m.author_kind === 'system');
    if (already) return ok({ pointers: pointers.length, noticed: 0 });
    return ctx.asWriter('standing', async (w) => {
      const list = pointers.map((p) => `${p.record_type} ${p.record_id}`).join(', ');
      const sha = await storeText(w, 'message_body', `The practitioner pointed to records Standing could not capture as snapshots: ${list}. Read them in their own module before deciding.`, 'en', a.practitioner_id);
      await insertMessage(w, { threadType: 'appeal', threadId: a.id, kind: 'system_notice', authorKind: 'system', authorUserId: null, visibility: 'internal', bodySha256: sha });
      return ok({ pointers: pointers.length, noticed: 1 });
    });
  },
});
