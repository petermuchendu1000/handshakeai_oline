/** Who may act on a lab's webhooks (22 §6.1): lab members with `webhooks:configure`; security_admin may disable or revoke. */
import type { ActorContext, DbTransaction } from '@pantheons/kernel';
import { hasLabPermission } from '../infra/lab-permission';

export async function mayConfigure(tx: DbTransaction, actor: ActorContext, labOrgId: string, allowSecurityAdmin = false): Promise<boolean> {
  if (actor.kind === 'lab_member') return actor.labOrgId === labOrgId && (await hasLabPermission(tx, labOrgId, 'webhooks:configure'));
  if (allowSecurityAdmin && actor.kind === 'staff') return (actor.staffRoles ?? []).includes('security_admin');
  return actor.kind === 'system';
}

export function isWebhookActor(actor: ActorContext): boolean {
  return actor.kind === 'lab_member' || actor.kind === 'staff' || actor.kind === 'system';
}
