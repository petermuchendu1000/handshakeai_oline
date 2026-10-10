import { afterAll, expect, test } from 'vitest';
import { CreateAdjustment } from '../../src/commands/create-adjustment';
import { harness, practitioner, reference, staff } from './fixtures';
afterAll(async () => { await harness.closeDb(); });
test('diag', async () => {
  await harness.withRollback(async (h) => {
    await reference(h);
    const pr = await practitioner(h);
    const preparer = await staff(h, ['finance_preparer']);
    const approver = await staff(h, ['finance_approver']);
    const r = await h.command(CreateAdjustment, preparer.actor, { practitionerId: pr.practitionerId, direction: 'credit', amountMinor: '500', currency: 'GBP', reasonCode: 'remedy_compensation', reasoning: 'Canary make-good for a corrected rate', secondApproverUserId: approver.userId, idempotencyKey: 'canary-adj-1' });
    if (!r.ok) console.error('ADJ FAILED', JSON.stringify(r.error));
    expect(r.ok).toBe(true);
  });
});
