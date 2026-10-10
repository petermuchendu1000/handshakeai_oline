/**
 * pay.AssignReconciliationException / pay.ResolveReconciliationException (17 §3.14; A-16): a finance_approver takes an
 * open exception (→ investigating) and resolves it. `journal_correction_posted` needs a correcting entry and a DR;
 * `provider_claim_opened`, `timing_difference` and `explained_other` are explained with a note. (§3.14)
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { isFinanceApprover } from '../domain/authz';
import { q } from '../infra/db';
import { getReconException } from '../infra/reconciliation';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();

export const AssignReconciliationException = defineCommand({
  name: 'pay.AssignReconciliationException',
  input: z.object({ exceptionId: uuid }),
  output: z.object({ exceptionId: uuid }),
  consequential: false,
  authorize: (actor) => isFinanceApprover(actor),
  handler: (ctx, input) =>
    guarded<{ exceptionId: string }>(async () => {
      const ex = await getReconException(ctx.tx, input.exceptionId);
      if (!ex) return payFail('notFound');
      if (ex.status !== 'open') return payFail('transitionInvalid', { status: ex.status });
      return ctx.asWriter('pay', async (w) => {
        await q(w)`update pay.reconciliation_exceptions set status = 'investigating' where id = ${ex.id} and status = 'open'`;
        await ctx.recordAudit({ action: 'edit', objectType: 'reconciliation_exception', objectId: ex.id });
        return ok({ exceptionId: ex.id });
      });
    }),
});

export const ResolveReconciliationException = defineCommand({
  name: 'pay.ResolveReconciliationException',
  input: z.object({ exceptionId: uuid, resolution: z.enum(['journal_correction_posted', 'provider_claim_opened', 'timing_difference', 'explained_other']), correctingJournalEntryId: uuid.nullable().default(null), expectedResolutionOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null), note: z.string().max(1000).nullable().default(null), reasoning: z.string().min(10).max(4000) }),
  output: z.object({ exceptionId: uuid, decisionRecordId: uuid.nullable() }),
  consequential: true,
  reasonFamily: 'PAY-ADJ',
  authorize: (actor) => isFinanceApprover(actor),
  handler: (ctx, input) =>
    guarded<{ exceptionId: string; decisionRecordId: string | null }>(async () => {
      const ex = await getReconException(ctx.tx, input.exceptionId);
      if (!ex) return payFail('notFound');
      if (ex.status === 'resolved' || ex.status === 'explained') return payFail('transitionInvalid', { status: ex.status });
      const status = input.resolution === 'journal_correction_posted' ? 'resolved' : 'explained';
      if (input.resolution === 'journal_correction_posted' && input.correctingJournalEntryId === null) return payFail('validation', { reason: 'correcting_entry_required' });
      if (input.resolution === 'timing_difference' && input.expectedResolutionOn === null) return payFail('validation', { reason: 'expected_resolution_required' });
      if (status === 'explained' && input.note === null) return payFail('validation', { reason: 'note_required' });
      return ctx.asWriter('pay', async (w) => {
        let drId: string | null = null;
        if (input.resolution === 'journal_correction_posted') {
          const dr = await ctx.recordDecision({ action: 'PAY-ADJ/supersede', reasonCode: 'PAY-ADJ/journal_correction', reasoning: input.reasoning, subject: { type: 'reconciliation_exception', id: ex.id }, commitments: ['C1', 'C5'] });
          if (!dr.ok) return dr;
          drId = toUuid(dr.value.decisionRecordId);
        }
        await q(w)`update pay.reconciliation_exceptions set status = ${status}, resolution = ${input.resolution}, correcting_journal_entry_id = ${input.correctingJournalEntryId}, resolution_dr_id = ${drId}, resolved_by = ${ctx.actor.userId}, resolution_note = ${input.note}, expected_resolution_on = ${input.expectedResolutionOn} where id = ${ex.id} and status in ('open','investigating')`;
        await ctx.recordAudit({ action: 'edit', objectType: 'reconciliation_exception', objectId: ex.id, ...(drId ? { decisionRecordId: drId } : {}) });
        return ok({ exceptionId: ex.id, decisionRecordId: drId });
      });
    }),
});
