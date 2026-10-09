/**
 * Row-level authorisation facts read as the actor (the RLS helpers of 00 §5.3 decide; app code only asks).
 */
import type { ActorContext, DbTransaction } from '@pantheons/kernel';
import { hasStaffRole, isSystem } from '@pantheons/kernel';
import { q } from './sql';

export async function staffCan(tx: DbTransaction, permission: string, labOrgId: string | null = null, fieldId: string | null = null): Promise<boolean> {
  const rows = await q(tx)<{ ok: boolean }[]>`select coalesce(app.staff_can(${permission}, ${labOrgId}::uuid, ${fieldId}::uuid), false) as ok`;
  return rows[0]?.ok === true;
}

export async function labCan(tx: DbTransaction, labOrgId: string, permission: string, projectId: string | null = null): Promise<boolean> {
  const rows = await q(tx)<{ ok: boolean }[]>`select coalesce(app.has_lab_permission(${labOrgId}::uuid, ${permission}, ${projectId}::uuid), false) as ok`;
  return rows[0]?.ok === true;
}

/** Actor-level gates (row-level checks follow in the handler). */
export const isPractitioner = (a: ActorContext): boolean => a.kind === 'practitioner' && typeof a.practitionerId === 'string';
export const isLabMember = (a: ActorContext): boolean => a.kind === 'lab_member' && typeof a.labOrgId === 'string';
export const isQaLead = (a: ActorContext): boolean => hasStaffRole(a, 'qa_lead');
export const isDeliveryLead = (a: ActorContext): boolean => hasStaffRole(a, 'delivery_lead');
export const isDataOwner = (a: ActorContext): boolean => hasStaffRole(a, 'data_owner');
export const isAuthenticityStaff = (a: ActorContext): boolean => hasStaffRole(a, 'qa_lead') || hasStaffRole(a, 'ts_investigator') || hasStaffRole(a, 'ts_lead');
export const isQualityStaff = (a: ActorContext): boolean => isQaLead(a) || isDeliveryLead(a) || isDataOwner(a);
export const systemOr = (...gates: ((a: ActorContext) => boolean)[]) => (a: ActorContext): boolean => isSystem(a) || gates.some((g) => g(a));
export const anyOf = (...gates: ((a: ActorContext) => boolean)[]) => (a: ActorContext): boolean => gates.some((g) => g(a));
export const practitionerIdOf = (a: ActorContext): string => a.practitionerId as string;
