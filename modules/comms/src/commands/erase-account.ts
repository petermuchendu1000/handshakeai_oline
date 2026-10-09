/**
 * comms.EraseAccountData (registered eraser `comms.on_account_deleted`, 22 §5.4; 35 R-122, R-123): legal hold first;
 * queued and deferred messages are cancelled; preferences, quiet hours, in-app notifications and message bodies are
 * deleted as app_retention; message metadata and suppression hashes are kept; then the deletion receipt.
 */
import { defineCommand, ok, type DbTransaction } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { isCommsSystem } from './authorize';

export const ERASER_CONSUMER = 'comms.on_account_deleted';

interface RetentionCapable extends DbTransaction {
  asRetention<T>(fn: (retention: DbTransaction) => Promise<T>): Promise<T>;
}

function retention(tx: DbTransaction): RetentionCapable {
  if (typeof (tx as Partial<RetentionCapable>).asRetention !== 'function') throw new Error('app_retention is not reachable from this transaction');
  return tx as RetentionCapable;
}

export const EraseAccountData = defineCommand({
  name: 'comms.EraseAccountData',
  input: z.object({ closureId: z.uuid(), userId: z.uuid(), practitionerId: z.uuid().nullable() }),
  output: z.object({ status: z.enum(['erased', 'held']), rows: z.number().int() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor, ERASER_CONSUMER),
  handler: async (ctx, input) => {
    const sql = sqlOf(ctx.tx);
    const held = input.practitionerId
      ? (await sql<{ held: boolean }[]>`select platform.is_under_legal_hold('practitioner', ${input.practitionerId}::uuid) as held`)[0]?.held === true
      : false;
    if (held) {
      await retention(ctx.tx).asRetention(async (rt) => {
        await sqlOf(rt)`select platform.record_deletion_receipt(p_kind => 'account_deletion', p_owner_module => 'comms',
          p_scope_digest_sha256 => platform.scope_digest(array[${input.userId}::uuid]), p_status => 'held', p_subject_practitioner_id => ${input.practitionerId}::uuid)`;
      });
      return ok({ status: 'held' as const, rows: 0 });
    }
    const cancelled = await ctx.asWriter('comms', async (w) => {
      const r = await sqlOf(w)`update comms.messages set status = 'cancelled', status_reason = 'recipient_closed'
                               where recipient_user_id = ${input.userId} and status in ('queued','deferred')`;
      return r.count;
    });
    const erased = await retention(ctx.tx).asRetention(async (rt) => {
      const s = sqlOf(rt);
      const a = await s`delete from comms.in_app_notifications where recipient_user_id = ${input.userId}`;
      const b = await s`delete from comms.notification_preferences where user_id = ${input.userId}`;
      const c = await s`delete from comms.quiet_hours where user_id = ${input.userId}`;
      const d = await s`delete from comms.message_bodies mb where exists (select 1 from comms.messages m where m.body_id = mb.id and m.recipient_user_id = ${input.userId})
                          and not exists (select 1 from comms.messages m2 where m2.body_id = mb.id and m2.recipient_user_id is distinct from ${input.userId})`;
      return a.count + b.count + c.count + d.count;
    });
    await retention(ctx.tx).asRetention(async (rt) => {
      await sqlOf(rt)`select platform.record_deletion_receipt(p_kind => 'account_deletion', p_owner_module => 'comms',
        p_scope_digest_sha256 => platform.scope_digest(array[${input.userId}::uuid]), p_status => 'executed',
        p_subject_practitioner_id => ${input.practitionerId}::uuid, p_row_count => ${erased + cancelled})`;
    });
    return ok({ status: 'erased' as const, rows: erased + cancelled });
  },
});
