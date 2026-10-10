/** Query helpers: the caller's practitioner id, staff read checks (17 §6). */
import type { ActorContext } from '@pantheons/kernel';
import { anyRole, isPaySystem } from '../domain/authz';
import { q, type Tx } from '../infra/db';

export async function callerPractitionerId(tx: Tx): Promise<string | null> {
  const rows = await q(tx)<{ p: string | null }[]>`select app.practitioner_id() as p`;
  return rows[0]?.p ?? null;
}

export const canReadPay = (a: ActorContext): boolean => isPaySystem(a) || anyRole(a, ['finance_preparer', 'finance_approver', 'support_agent', 'ts_investigator', 'ts_lead', 'practitioner_advocate', 'appeals_reviewer', 'external_auditor']);
export const isPractitionerActor = (a: ActorContext): boolean => a.kind === 'practitioner';
