/**
 * Job commands for 19's sweeps (19 §7): `record.refresh_entry_facts` (nightly), `record.finalise_sweep` (missed or
 * dead-lettered ends; also the code backfill of 19 §8), `record.assign_letter_signers` (unassigned requests) and
 * `record.letter_signing_watch` (reassign past sign_by_on + grace). Each item runs the item command's own handler, so
 * the guards are the same as the event path; one item's failure does not stop the sweep (it is counted and retried
 * on the next run). [decided in build: 19 §7 describes the effects; these are their commands.]
 */
import { sqlOf } from '@pantheons/db';
import { defineCommand, isSystem, ok, type CommandContext } from '@pantheons/kernel';
import { z } from 'zod';
import { addBusinessDays, dayOf } from '../domain/calendar';
import { listCodesForPractitioner } from '../infra/codes';
import { listCurrentEntries, listInProgressEntries } from '../infra/entries';
import { listOverdueRequests, listRequests } from '../infra/letters';
import { AssignLetterSigner } from './assign-letter-signer';
import { FinaliseRecordEntry } from './finalise-record-entry';
import { IssueVerifyCode } from './issue-verify-code';
import { ReassignLetterSigner } from './reassign-letter-signer';
import { RefreshEntryFacts } from './refresh-entry-facts';
import { RECORD_JOBS } from './_jobs';
import { param } from './_support';

const sweepOutput = z.object({ processed: z.number().int(), failed: z.number().int() });

class RollbackItem extends Error {}

/**
 * Runs each item in a SAVEPOINT of the job's transaction: an item that fails (error result or SQL error) is rolled
 * back alone, so a sweep never commits half an item.
 */
export async function each<T>(ctx: CommandContext, items: readonly T[], run: (item: T) => Promise<{ ok: boolean }>) {
  let processed = 0;
  let failed = 0;
  const s = sqlOf(ctx.tx);
  for (const item of items) {
    let result: { ok: boolean } = { ok: false };
    try {
      await s.savepoint(async () => {
        result = await run(item);
        if (!result.ok) throw new RollbackItem();
      });
    } catch {
      result = { ok: false };
    }
    if (result.ok) processed += 1;
    else failed += 1;
  }
  return { processed, failed };
}

export const RefreshEntryFactsSweep = defineCommand({
  name: 'record.RefreshEntryFactsSweep',
  input: z.object({ batchSize: z.number().int().min(1).max(1000).default(200) }),
  output: sweepOutput,
  consequential: false,
  authorize: (actor) => isSystem(actor, RECORD_JOBS.refreshEntryFacts),
  handler: async (ctx, input) => ok(await each(ctx, await listInProgressEntries(ctx.tx, input.batchSize), (e) => RefreshEntryFacts.handler(ctx, { entryId: e.id }))),
});

export const FinaliseSweep = defineCommand({
  name: 'record.FinaliseSweep',
  input: z.object({ batchSize: z.number().int().min(1).max(1000).default(200), practitionerIds: z.array(z.uuid()).max(200).default([]) }),
  output: z.object({ finalised: z.number().int(), failed: z.number().int(), codesIssued: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, RECORD_JOBS.finaliseSweep),
  handler: async (ctx, input) => {
    const fin = await each(ctx, await listInProgressEntries(ctx.tx, input.batchSize), (e) => FinaliseRecordEntry.handler(ctx, { placementId: e.source_id }));
    let codesIssued = 0;
    for (const practitionerId of input.practitionerIds) {
      const codes = new Set((await listCodesForPractitioner(ctx.tx, practitionerId)).map((c) => c.target_id));
      for (const e of await listCurrentEntries(ctx.tx, practitionerId)) {
        if (e.status !== 'final' || codes.has(e.id) || (e.entry_type === 'engagement' && e.description_state !== 'resolved')) continue;
        codesIssued += (await each(ctx, [e], (x) => IssueVerifyCode.handler(ctx, { targetType: 'record_entry', targetId: x.id }))).processed;
      }
    }
    return ok({ finalised: fin.processed, failed: fin.failed, codesIssued });
  },
});

export const AssignLetterSignersSweep = defineCommand({
  name: 'record.AssignLetterSignersSweep',
  input: z.object({}),
  output: sweepOutput,
  consequential: false,
  authorize: (actor) => isSystem(actor, RECORD_JOBS.assignLetterSigners),
  handler: async (ctx) => ok(await each(ctx, await listRequests(ctx.tx, { statuses: ['unassigned'] }), (r) => AssignLetterSigner.handler(ctx, { requestId: r.id }))),
});

export const LetterSigningWatch = defineCommand({
  name: 'record.LetterSigningWatch',
  input: z.object({}),
  output: sweepOutput,
  consequential: false,
  authorize: (actor) => isSystem(actor, RECORD_JOBS.letterSigningWatch),
  handler: async (ctx: CommandContext) => {
    const grace = await param(ctx, 'record.letter_reassign_grace_business_days');
    if (!grace.ok) return grace;
    // Overdue when sign_by_on + grace business days is before today: compare sign_by_on with today − grace.
    const today = dayOf(ctx.now);
    const overdue = (await listOverdueRequests(ctx.tx, today)).filter((r) => r.sign_by_on !== null && addBusinessDays(r.sign_by_on, grace.value) < today);
    return ok(await each(ctx, overdue, (r) => ReassignLetterSigner.handler(ctx, { requestId: r.id })));
  },
});
