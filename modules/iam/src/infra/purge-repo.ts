/**
 * The deletes behind `iam.purge_ephemeral` (10 §7, §2.2 retention). Every statement is bounded by
 * `batchSize`, so one run can never hold a long lock on the free database; the job runs hourly and catches up.
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export interface PurgeCounts {
  readonly throttles: number;
  readonly signInAttempts: number;
  readonly challenges: number;
  readonly recoveryCodes: number;
  readonly sessionContexts: number;
}

export async function purgeEphemeral(writer: DbTransaction, batchSize: number, sessionRetentionDays: number): Promise<PurgeCounts> {
  const sql = sqlOf(writer);
  // Throttles: gone once both the window and any lock have passed (10 §2.2 auth_throttles retention).
  const throttles = await sql<{ id: string }[]>`
    delete from iam.auth_throttles
     where id in (select id from iam.auth_throttles
                   where updated_at < now() - interval '2 hours'
                     and (locked_until is null or locked_until < now())
                   limit ${batchSize})
    returning id`;
  // Sign-in attempts: 24 hours after they stop working (10 §2.2 sign_in_attempts retention).
  const attempts = await sql<{ id: string }[]>`
    delete from iam.sign_in_attempts
     where id in (select id from iam.sign_in_attempts where expires_at < now() - interval '24 hours' limit ${batchSize})
    returning id`;
  // Phone-code challenges: 24 hours after expiry, consumed or not.
  const challenges = await sql<{ id: string }[]>`
    delete from iam.contact_point_challenges
     where id in (select id from iam.contact_point_challenges where expires_at < now() - interval '24 hours' limit ${batchSize})
    returning id`;
  // Superseded recovery-code batches: 30 days (10 §2.2 mfa_recovery_codes retention).
  const codes = await sql<{ id: string }[]>`
    delete from iam.mfa_recovery_codes
     where id in (select id from iam.mfa_recovery_codes where superseded_at < now() - interval '30 days' limit ${batchSize})
    returning id`;
  // Ended sessions past the retention window; a live session is never touched.
  const sessions = await sql<{ id: string }[]>`
    delete from iam.session_contexts
     where id in (select id from iam.session_contexts
                   where (revoked_at is not null or absolute_expires_at < now())
                     and greatest(coalesce(revoked_at, 'epoch'::timestamptz), absolute_expires_at)
                         < now() - make_interval(days => ${sessionRetentionDays})
                   limit ${batchSize})
    returning id`;
  return {
    throttles: throttles.length,
    signInAttempts: attempts.length,
    challenges: challenges.length,
    recoveryCodes: codes.length,
    sessionContexts: sessions.length,
  };
}
