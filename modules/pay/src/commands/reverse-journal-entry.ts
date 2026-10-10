/**
 * pay.ReverseJournalEntry (17 §2.2.7 rule 5): a finance_approver reverses one entry with its mirror image, at most
 * once, with a Decision Record (PAY-ADJ journal_correction). Corrections are reversals, never edits (principle 2).
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { isFinanceApprover } from '../domain/authz';
import { entryInfo, reverseEntry } from '../infra/journal';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();

export const ReverseJournalEntry = defineCommand({
  name: 'pay.ReverseJournalEntry',
  input: z.object({ journalEntryId: uuid, reasoning: z.string().min(10).max(4000), idempotencyKey: z.string().min(8).max(120) }),
  output: z.object({ reversalEntryId: uuid, decisionRecordId: uuid }),
  consequential: true,
  reasonFamily: 'PAY-ADJ',
  authorize: (actor) => isFinanceApprover(actor),
  handler: (ctx, input) =>
    guarded<{ reversalEntryId: string; decisionRecordId: string }>(async () => {
      const info = await entryInfo(ctx.tx, input.journalEntryId);
      if (!info) return payFail('notFound');
      if (info.reversed) return payFail('entryAlreadyReversed');
      return ctx.asWriter('pay', async (w) => {
        const dr = await ctx.recordDecision({ action: 'PAY-ADJ/supersede', reasonCode: 'PAY-ADJ/journal_correction', reasoning: input.reasoning, subject: { type: 'journal_entry', id: input.journalEntryId }, commitments: ['C1', 'C5'], facts: { idempotency_key: input.idempotencyKey } });
        if (!dr.ok) return dr;
        const reversalId = await reverseEntry(w, input.journalEntryId, `reverse:${input.idempotencyKey}`, toUuid(dr.value.decisionRecordId));
        await ctx.recordAudit({ action: 'create', objectType: 'journal_entry', objectId: reversalId, decisionRecordId: toUuid(dr.value.decisionRecordId) });
        return ok({ reversalEntryId: reversalId, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      });
    }),
});
