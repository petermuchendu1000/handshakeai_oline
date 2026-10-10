/**
 * The C5 closure guard and the C15 export and erasure promises against real Postgres (L5; 10 §1.3, §10.1).
 * Test IDs are the document's: `iam.closure_blocked_while_pay_owed`,
 * `iam.closure_fails_closed_when_pay_unknown`, `iam.execute_rechecks_pay_owed`, `iam.export_due_within_48h`,
 * `iam.deletion_writes_receipt`, `iam.closure_closed_only_with_all_receipts`.
 */
import { systemActor } from '@pantheons/kernel';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import {
  CancelAccountDeletion,
  CompleteAccountDeletion,
  CompleteSignIn,
  ConfirmAccountErasures,
  ExecuteAccountDeletion,
  ReevaluateAccountClosure,
  RequestDataExport,
  ScheduleAccountDeletion,
} from '../../src/registry';
import { ERASER_MODULES } from '../../src/domain/registries';
import { anonymous, closeDb, fixtureIds, hex64, payState, placementState, withRollback, type Harness } from './fixtures';

afterAll(closeDb);

beforeEach(() => {
  payState.value = { owedMinor: '0', currency: 'GBP' };
  placementState.count = 0;
});

async function signedIn(h: Harness) {
  const ids = fixtureIds();
  const email = `canary-${ids.userId.slice(0, 8)}@example.test`;
  const signedInResult = await h.command(CompleteSignIn, anonymous(), {
    host: 'app',
    userId: ids.userId,
    sessionId: ids.sessionId,
    aal: 'aal1',
    authMethod: 'email_code',
    emailNormalised: email,
    emailSha256: hex64(email),
    attemptId: null,
    deviceLabel: null,
    deviceSha256: null,
  });
  if (!signedInResult.ok) throw new Error(signedInResult.error.code);
  return {
    ids,
    actor: { kind: 'practitioner' as const, userId: ids.userId, sessionId: ids.sessionId, correlationId: ids.correlationId, locale: 'en', timeZone: 'UTC' },
  };
}

describe('iam.ScheduleAccountDeletion (C5, I-10-01)', () => {
  test('iam.closure_blocked_while_pay_owed: an owed amount blocks the closure and is listed as a fact', async () => {
    await withRollback(async (h) => {
      const { actor, ids } = await signedIn(h);
      // The user has no practitioner record in this fixture, so make one so 17 is consulted at all.
      await h.sql('writer_profile', "insert into profile.practitioners (user_id, status, professional_name) values ($1, 'active', 'Sample Practitioner')", [ids.userId]);
      payState.value = { owedMinor: '12500', currency: 'GBP', nextPayOn: '2026-11-02' };

      const result = await h.command(ScheduleAccountDeletion, actor, { confirmText: 'delete' });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.status).toBe('blocked');
      expect(result.value.blockers.map((b) => b['kind'])).toContain('pay_owed');
      const rows = await h.sql<{ status: string }>('app_system', 'select status from iam.account_closures where user_id = $1', [ids.userId]);
      expect(rows).toEqual([{ status: 'blocked' }]);
      // The person's own status says a deletion is pending, which is what the E-51 banner reads.
      const user = await h.sql<{ status: string }>('app_system', 'select status from iam.users where id = $1', [ids.userId]);
      expect(user).toEqual([{ status: 'active' }]);
    });
  });

  test('iam.closure_fails_closed_when_pay_unknown: a query we cannot reach blocks exactly as an amount does', async () => {
    await withRollback(async (h) => {
      const { actor, ids } = await signedIn(h);
      await h.sql('writer_profile', "insert into profile.practitioners (user_id, status, professional_name) values ($1, 'active', 'Sample Practitioner')", [ids.userId]);
      // 17 cannot answer: the closure must block on `pay_unknown`, never read silence as "nothing owed".
      payState.value = 'unavailable';
      const result = await h.command(ScheduleAccountDeletion, actor, { confirmText: 'delete' });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.status).toBe('blocked');
      expect(result.value.blockers.map((b) => b['kind'])).toContain('pay_unknown');
    });
  });

  test('iam.closure_blocked_while_pay_owed: a held amount blocks too (35 R-114)', async () => {
    await withRollback(async (h) => {
      const { actor, ids } = await signedIn(h);
      await h.sql('writer_profile', "insert into profile.practitioners (user_id, status, professional_name) values ($1, 'active', 'Sample Practitioner')", [ids.userId]);
      payState.value = { owedMinor: '0', currency: 'GBP', holdMinor: '4000' };
      const result = await h.command(ScheduleAccountDeletion, actor, { confirmText: 'delete' });
      expect(result.ok && result.value.status).toBe('blocked');
      if (!result.ok) return;
      expect(result.value.blockers.map((b) => b['kind'])).toContain('pay_held');
    });
  });

  test('an active engagement blocks, with the count the person needs to act on', async () => {
    await withRollback(async (h) => {
      const { actor, ids } = await signedIn(h);
      await h.sql('writer_profile', "insert into profile.practitioners (user_id, status, professional_name) values ($1, 'active', 'Sample Practitioner')", [ids.userId]);
      placementState.count = 2;
      const result = await h.command(ScheduleAccountDeletion, actor, { confirmText: 'delete' });
      expect(result.ok && result.value.status).toBe('blocked');
      if (!result.ok) return;
      const blocker = result.value.blockers.find((b) => b['kind'] === 'active_engagement');
      expect(blocker?.['count']).toBe(2);
    });
  });

  test('the typed confirmation is required (IAM.CONFIRMATION_MISMATCH) and nothing is written', async () => {
    await withRollback(async (h) => {
      const { actor, ids } = await signedIn(h);
      const result = await h.command(ScheduleAccountDeletion, actor, { confirmText: 'yes' });
      expect(!result.ok && result.error.code).toBe('IAM.CONFIRMATION_MISMATCH');
      expect(await h.sql('app_system', 'select 1 from iam.account_closures where user_id = $1', [ids.userId])).toHaveLength(0);
    });
  });

  test('one open closure per user, and cancelling restores the account', async () => {
    await withRollback(async (h) => {
      const { actor, ids } = await signedIn(h);
      const first = await h.command(ScheduleAccountDeletion, actor, { confirmText: 'delete' });
      expect(first.ok).toBe(true);
      if (!first.ok) return;
      expect(first.value.status).toBe('scheduled');
      const user = await h.sql<{ status: string }>('app_system', 'select status from iam.users where id = $1', [ids.userId]);
      expect(user).toEqual([{ status: 'deletion_scheduled' }]);

      const second = await h.command(ScheduleAccountDeletion, actor, { confirmText: 'delete' });
      expect(!second.ok && second.error.code).toBe('IAM.INVALID_STATE');

      const cancelled = await h.command(CancelAccountDeletion, actor, { closureId: first.value.closureId });
      expect(cancelled.ok).toBe(true);
      const after = await h.sql<{ status: string }>('app_system', 'select status from iam.users where id = $1', [ids.userId]);
      expect(after).toEqual([{ status: 'active' }]);
    });
  });
});

describe('iam.ExecuteAccountDeletion (C5, C15)', () => {
  test('iam.execute_rechecks_pay_owed: pay found at execution puts the closure back to blocked', async () => {
    await withRollback(async (h) => {
      const { actor, ids } = await signedIn(h);
      await h.sql('writer_profile', "insert into profile.practitioners (user_id, status, professional_name) values ($1, 'active', 'Sample Practitioner')", [ids.userId]);
      const scheduled = await h.command(ScheduleAccountDeletion, actor, { confirmText: 'delete' });
      expect(scheduled.ok && scheduled.value.status).toBe('scheduled');
      if (!scheduled.ok) return;
      // Cooling-off has to be over for the job to try at all.
      await h.sql('writer_iam', "update iam.account_closures set cooling_off_ends_at = now() - interval '1 hour' where id = $1", [scheduled.value.closureId]);

      // 17 now reports money owed: the account must not be deleted.
      payState.value = { owedMinor: '900', currency: 'GBP' };
      const executed = await h.command(ExecuteAccountDeletion, systemActor('iam.execute_account_deletions', ids.correlationId), { closureId: scheduled.value.closureId });
      expect(executed.ok && executed.value.status).toBe('blocked');
      const rows = await h.sql<{ status: string; deleted: boolean }>(
        'app_system',
        'select c.status, (u.deleted_at is not null) as deleted from iam.account_closures c join iam.users u on u.id = c.user_id where c.id = $1',
        [scheduled.value.closureId],
      );
      expect(rows).toEqual([{ status: 'blocked', deleted: false }]);
    });
  });

  test('iam.deletion_writes_receipt and iam.closure_closed_only_with_all_receipts', async () => {
    await withRollback(async (h) => {
      const { actor, ids } = await signedIn(h);
      const scheduled = await h.command(ScheduleAccountDeletion, actor, { confirmText: 'delete' });
      if (!scheduled.ok) throw new Error(scheduled.error.code);
      await h.sql('writer_iam', "update iam.account_closures set cooling_off_ends_at = now() - interval '1 hour' where id = $1", [scheduled.value.closureId]);
      const system = systemActor('iam.execute_account_deletions', ids.correlationId);

      const executed = await h.command(ExecuteAccountDeletion, system, { closureId: scheduled.value.closureId });
      expect(executed.ok && executed.value.status).toBe('executing');
      // The sessions are gone and the contact values are erased, but the row and its id stay (00 §8.3).
      const points = await h.sql<{ status: string; value_normalised: string | null }>('app_system', 'select status, value_normalised from iam.contact_points where user_id = $1', [ids.userId]);
      expect(points).toEqual([{ status: 'erased', value_normalised: null }]);
      const fanout = await h.sql('app_system', "select 1 from platform.outbox_events where type = 'iam.account_deletion.completed' and aggregate_id = $1", [scheduled.value.closureId]);
      expect(fanout).toHaveLength(1);

      const completed = await h.command(CompleteAccountDeletion, systemActor('iam.complete_account_deletions', ids.correlationId), {
        closureId: scheduled.value.closureId,
        providerUserDeleted: true,
      });
      expect(completed.ok).toBe(true);
      if (!completed.ok) return;
      // iam.deletion_writes_receipt: IAM's own receipt is the ref the signed-out page shows (D-08).
      expect(completed.value.deletionReceiptId).not.toBeNull();
      expect(completed.value.status).toBe('erasing');

      // iam.closure_closed_only_with_all_receipts: one receipt is not enough.
      const tooEarly = await h.command(ConfirmAccountErasures, systemActor('iam.confirm_account_erasures', ids.correlationId), { batchSize: 10 });
      expect(tooEarly.ok && tooEarly.value.closed).toBe(0);
      expect(tooEarly.ok && tooEarly.value.stillErasing).toBe(1);

      // Every other registered eraser reports in, through the same scope digest the fan-out uses.
      const digest = await h.sql<{ digest: string }>('app_system', 'select platform.scope_digest(array[$1]::uuid[]) as digest', [scheduled.value.closureId]);
      for (const module of ERASER_MODULES.filter((m) => m !== 'iam')) {
        await h.sql(
          `writer_${module}` as never,
          "select platform.record_deletion_receipt(p_kind => 'account_deletion', p_owner_module => $1, p_scope_digest_sha256 => $2)",
          [module, digest[0]?.digest],
        );
      }
      const confirmed = await h.command(ConfirmAccountErasures, systemActor('iam.confirm_account_erasures', ids.correlationId), { batchSize: 10 });
      expect(confirmed.ok && confirmed.value.closed).toBe(1);
      const closure = await h.sql<{ status: string }>('app_system', 'select status from iam.account_closures where id = $1', [scheduled.value.closureId]);
      expect(closure).toEqual([{ status: 'closed' }]);
      const event = await h.sql('app_system', "select 1 from platform.outbox_events where type = 'iam.account_deletion.erasure_confirmed' and aggregate_id = $1", [scheduled.value.closureId]);
      expect(event).toHaveLength(1);
    });
  });
});

describe('iam.RequestDataExport (C15)', () => {
  test('iam.export_due_within_48h: the promise is a stored due_at, and a second request is refused', async () => {
    await withRollback(async (h) => {
      const { actor, ids } = await signedIn(h);
      const first = await h.command(RequestDataExport, actor, {});
      expect(first.ok).toBe(true);
      if (!first.ok) return;
      const rows = await h.sql<{ within48: boolean; status: string }>(
        'app_system',
        "select (due_at - requested_at) <= interval '48 hours' as within48, status from iam.data_export_requests where id = $1",
        [first.value.requestId],
      );
      expect(rows).toEqual([{ within48: true, status: 'requested' }]);
      const second = await h.command(RequestDataExport, actor, {});
      expect(!second.ok && second.error.code).toBe('IAM.EXPORT_IN_PROGRESS');
      const started = await h.sql('app_system', "select 1 from platform.outbox_events where type = 'iam.data_export.requested' and aggregate_id = $1", [first.value.requestId]);
      expect(started).toHaveLength(1);
      expect(ids.userId).toBeTruthy();
    });
  });
});

describe('iam.ReevaluateAccountClosure (C5)', () => {
  test('a blocked closure becomes schedulable when the last pay lands', async () => {
    await withRollback(async (h) => {
      const { actor, ids } = await signedIn(h);
      await h.sql('writer_profile', "insert into profile.practitioners (user_id, status, professional_name) values ($1, 'active', 'Sample Practitioner')", [ids.userId]);
      payState.value = { owedMinor: '5000', currency: 'GBP' };
      const scheduled = await h.command(ScheduleAccountDeletion, actor, { confirmText: 'delete' });
      expect(scheduled.ok && scheduled.value.status).toBe('blocked');

      payState.value = { owedMinor: '0', currency: 'GBP' };
      const again = await h.command(ReevaluateAccountClosure, systemActor('iam.reevaluate_account_closures', ids.correlationId), { userId: ids.userId });
      expect(again.ok && again.value.status).toBe('scheduled');
    });
  });
});
