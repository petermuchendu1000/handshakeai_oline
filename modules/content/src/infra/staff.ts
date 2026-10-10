/**
 * Reads of 10's staff registry that 23 needs (no cross-module write, no cross-schema foreign key: 00 §4, R-021).
 * `staff_members.github_login` was added for this (Q-CNT-4, 35 R-089): the content sync maps the pull-request
 * approver to a staff member and refuses an unmapped one.
 */
import type { DbTransaction } from '@pantheons/kernel';
import { sql } from './sql';

export async function staffMemberForGithubLogin(tx: DbTransaction, githubLogin: string): Promise<string | null> {
  const s = sql(tx);
  const rows = await s<{ id: string }[]>`
    select id from iam.staff_members where lower(github_login) = lower(${githubLogin}) and status = 'active'`;
  return rows[0]?.id ?? null;
}

export async function staffMemberForUser(tx: DbTransaction, userId: string): Promise<string | null> {
  const s = sql(tx);
  const rows = await s<{ id: string }[]>`select id from iam.staff_members where user_id = ${userId} and status = 'active'`;
  return rows[0]?.id ?? null;
}

/** Whether a staff member holds a role through a live grant (10 §4.5); used for the two-person benchmark rule. */
export async function userHoldsRole(tx: DbTransaction, userId: string, roleCode: string): Promise<boolean> {
  const s = sql(tx);
  const rows = await s<{ ok: boolean }[]>`
    select true as ok
      from iam.staff_members sm
      join iam.access_grants g on g.staff_member_id = sm.id
      join iam.roles r on r.id = g.role_id
     where sm.user_id = ${userId} and sm.status = 'active' and r.code = ${roleCode}
       and g.starts_at <= now() and g.expires_at > now()
     limit 1`;
  return rows.length === 1;
}
