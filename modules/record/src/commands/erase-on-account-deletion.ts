/**
 * record.EraseOnAccountDeletion (19 §4.9; C15, D-08; REC-15 `record.deletion_revokes_entry_codes`): on
 * `iam.account_deletion.completed`, in one transaction: entry and snapshot codes revoked (`account_deleted`), letter
 * codes kept as "valid at issue" (provisional, R-132), share links revoked, the public handle released, open letter
 * requests and promotion applications withdrawn. Legal hold first: a held practitioner gets a `held` receipt and
 * nothing is revoked. The texts and PDFs are erased later by `record.erase_after_deletion` as app_retention.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { eraseCodesOnDeletion } from '../infra/codes';
import { listApplications, updateApplication } from '../infra/levels';
import { listRequests, updateRequest } from '../infra/letters';
import { isUnderLegalHold, recordDeletionReceipt } from '../infra/platform';
import { revokeAllLinks, setHandleStatus } from '../infra/sharing';
import { isAnySystem } from './_support';

export const EraseOnAccountDeletion = defineCommand({
  name: 'record.EraseOnAccountDeletion',
  input: z.object({ practitionerId: z.uuid(), closureId: z.uuid() }),
  output: z.object({ held: z.boolean(), codesRevoked: z.number().int(), lettersValidAtIssue: z.number().int(), linksRevoked: z.number().int(), receiptId: z.uuid() }),
  consequential: false,
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const held = await isUnderLegalHold(ctx.tx, input.practitionerId);
    return ctx.asWriter('record', async (w) => {
      if (held) {
        const receiptId = await recordDeletionReceipt(w, { practitionerId: input.practitionerId, ids: [input.closureId], status: 'held', rowCount: 0 });
        return ok({ held: true, codesRevoked: 0, lettersValidAtIssue: 0, linksRevoked: 0, receiptId });
      }
      const codes = await eraseCodesOnDeletion(w, input.practitionerId);
      const links = await revokeAllLinks(w, input.practitionerId);
      await setHandleStatus(w, input.practitionerId, ['enabled', 'disabled'], 'released');
      for (const r of await listRequests(w, { practitionerId: input.practitionerId, statuses: ['unassigned', 'with_signer', 'drafting'] })) {
        await updateRequest(w, r.id, ['unassigned', 'with_signer', 'drafting'], { status: 'withdrawn' });
      }
      for (const a of await listApplications(w, { practitionerId: input.practitionerId, open: true })) {
        await updateApplication(w, a.id, ['submitted', 'calibration_pending', 'under_review'], { status: 'withdrawn' });
      }
      const receiptId = await recordDeletionReceipt(w, { practitionerId: input.practitionerId, ids: [input.closureId, ...links], status: 'executed', rowCount: codes.revoked + links.length });
      await ctx.recordAudit({ action: 'delete', objectType: 'practice_record', objectId: input.practitionerId, subjectPractitionerId: input.practitionerId, details: { codes_revoked: codes.revoked, links_revoked: links.length } });
      return ok({ held: false, codesRevoked: codes.revoked, lettersValidAtIssue: codes.letters, linksRevoked: links.length, receiptId });
    });
  },
});
