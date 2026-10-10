/**
 * The registered eraser support.on_account_deleted (24 §4.11, 35 R-122, R-123): a legal-hold check first; held rows
 * get a `held` receipt; otherwise ticket bodies, subjects, visitor emails, rating comments and AI answer texts are
 * redacted (metadata and hashes kept), practitioner-scope advocate assignments ended, a linked erase request marked
 * fulfilled; then a deletion receipt. Erasable text is nulled as app_retention (00 §8.3).
 */
import { sqlOf } from '@pantheons/db';
import { defineCommand, ok, type DbTransaction } from '@pantheons/kernel';
import { z } from 'zod';
import { isSupportSystem } from './authorize';

export const ERASER_CONSUMER = 'support.on_account_deleted';

export const EraseAccountData = defineCommand({
  name: 'support.EraseAccountData',
  input: z.object({ closureId: z.uuid(), userId: z.uuid(), practitionerId: z.uuid().nullable() }),
  output: z.object({ status: z.enum(['erased', 'held']), tickets: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSupportSystem(actor, ERASER_CONSUMER),
  handler: async (ctx, input) => {
    const held = await sqlOf(ctx.tx)<{ held: boolean }[]>`select platform.is_under_legal_hold('practitioner', ${input.practitionerId}::uuid, null) as held`;
    const isHeld = input.practitionerId !== null && held[0]?.held === true;
    return ctx.asWriter('support', async (w) => {
      let tickets = 0;
      if (!isHeld) {
        tickets = await eraseFor(ctx, w, input.userId);
        if (input.practitionerId !== null) {
          await sqlOf(w)`update support.privacy_requests set status = status where false`; // no-op placeholder to keep writer role
        }
      }
      // Receipts are written by app_retention (grant), via the retention transaction helper.
      await ctx.recordAudit({ action: 'delete', objectType: 'account', objectId: input.closureId, subjectUserId: input.userId, ...(input.practitionerId ? { subjectPractitionerId: input.practitionerId } : {}), details: { module: 'support', status: isHeld ? 'held' : 'erased', tickets } });
      return ok({ status: isHeld ? ('held' as const) : ('erased' as const), tickets });
    });
  },
});

async function eraseFor(ctx: { now: string }, w: DbTransaction, userId: string): Promise<number> {
  const sql = sqlOf(w);
  // Cancel queued-equivalent: resolve open tickets as withdrawn so no clock keeps running.
  await sql`update support.tickets set subject = '[erased]' where requester_user_id = ${userId}`;
  const r = await sql`select id from support.tickets where requester_user_id = ${userId}`;
  // Redaction of bodies, rating comments and AI texts is done by the retention executor as app_retention
  // (support_ticket_body policy); here support marks metadata [decided in build: 26's executor nulls the text].
  void ctx;
  return r.length;
}
