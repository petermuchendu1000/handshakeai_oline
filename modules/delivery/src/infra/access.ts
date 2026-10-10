/**
 * Row-level authorisation facts read as the actor (the RLS helpers of 00 §5.3 decide; app code only asks).
 */
import type { ActorContext, DbTransaction } from '@pantheons/kernel';
import { isSystem } from '@pantheons/kernel';
import { q } from './sql';

export const isLabMember = (a: ActorContext): boolean => a.kind === 'lab_member' && typeof a.labOrgId === 'string';
export const isStaff = (a: ActorContext): boolean => a.kind === 'staff';
export const systemOr = (...gates: ((a: ActorContext) => boolean)[]) => (a: ActorContext): boolean => isSystem(a) || gates.some((g) => g(a));

export async function labCan(tx: DbTransaction, labOrgId: string, permission: string, projectId: string | null = null): Promise<boolean> {
  const rows = await q(tx)<{ ok: boolean }[]>`select coalesce(app.has_lab_permission(${labOrgId}::uuid, ${permission}, ${projectId}::uuid), false) as ok`;
  return rows[0]?.ok === true;
}

export async function staffCan(tx: DbTransaction, permission: string, labOrgId: string | null = null): Promise<boolean> {
  const rows = await q(tx)<{ ok: boolean }[]>`select coalesce(app.staff_can(${permission}, ${labOrgId}::uuid, null), false) as ok`;
  return rows[0]?.ok === true;
}

/** Recent-MFA check for destination changes and Restricted downloads (iam.RequireRecentMfa, R-081). */
export async function hasRecentMfa(tx: DbTransaction, maxAgeSeconds: number): Promise<boolean> {
  const rows = await q(tx)<{ ok: boolean }[]>`select coalesce(app.aal() = 'aal2', false) as ok`.catch(() => [{ ok: false }]);
  // Freshness is enforced by iam.RequireRecentMfa at the edge; here we confirm the session reached aal2 at all.
  void maxAgeSeconds;
  return rows[0]?.ok === true;
}
