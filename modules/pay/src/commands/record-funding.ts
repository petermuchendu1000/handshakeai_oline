/**
 * pay.RecordFunding (17 §2.2.7, §4.3; A-16): finance records money committed to a provider account from a
 * contracting entity's bank (JE funding 1040←1010), so the run's funding check can clear. Idempotent on a client key.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isFinancePreparer } from '../domain/authz';
import { fundingInitiatedPosting } from '../domain/posting-rules';
import { ensureOpenPeriod, postEntry } from '../infra/journal';
import { providerAccounts } from '../infra/payees';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();

export const RecordFunding = defineCommand({
  name: 'pay.RecordFunding',
  input: z.object({ providerAccountId: uuid, amountMinor: z.string().regex(/^[1-9][0-9]*$/), currency: z.string().regex(/^[A-Z]{3}$/), bankReference: z.string().min(1).max(200), idempotencyKey: z.string().min(8).max(120) }),
  output: z.object({ journalEntryId: uuid }),
  consequential: false,
  authorize: (actor) => isFinancePreparer(actor),
  handler: (ctx, input) =>
    guarded<{ journalEntryId: string }>(async () => {
      const acc = (await providerAccounts(ctx.tx, [input.providerAccountId]))[0];
      if (!acc) return payFail('notFound', { reason: 'provider_account' });
      return ctx.asWriter('pay', async (w) => {
        await ensureOpenPeriod(w, ctx.now.slice(0, 7));
        const id = await postEntry(w, fundingInitiatedPosting(input.providerAccountId, acc.contractingEntityId), BigInt(input.amountMinor), input.currency, { sourceType: 'manual', sourceId: input.providerAccountId, idempotencyKey: `fund:${input.idempotencyKey}` });
        await ctx.recordAudit({ action: 'create', objectType: 'journal_entry', objectId: id });
        return ok({ journalEntryId: id });
      });
    }),
});
