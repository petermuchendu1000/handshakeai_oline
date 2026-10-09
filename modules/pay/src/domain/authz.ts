/**
 * Actor-level authorisation of 17 §6.1 (role × action matrix). Row-level visibility is RLS; separation of duties is
 * checked in the commands and recorded on the DR (two people, never one's own pay).
 */
import { hasStaffRole, isSystem, type ActorContext, type StaffRole } from '@pantheons/kernel';

export function anyRole(actor: ActorContext, roles: readonly StaffRole[]): boolean {
  return actor.kind === 'staff' && roles.some((r) => hasStaffRole(actor, r));
}

export const isFinancePreparer = (a: ActorContext): boolean => anyRole(a, ['finance_preparer', 'finance_approver']);
export const isFinanceApprover = (a: ActorContext): boolean => anyRole(a, ['finance_approver']);
export const isPractitioner = (a: ActorContext): boolean => a.kind === 'practitioner' && a.practitionerId !== undefined;
export const isPaySystem = (a: ActorContext): boolean => isSystem(a);

/** System actor whose job is one of pay's jobs or consumers. */
export function isPayJobOrConsumer(a: ActorContext): boolean {
  return a.kind === 'system' && (a.job ?? '').startsWith('pay.');
}

export const canPrepareRuns = (a: ActorContext): boolean => isPaySystem(a) || isFinancePreparer(a);
export const canWriteHolds = (a: ActorContext): boolean => isPaySystem(a) || anyRole(a, ['finance_preparer', 'finance_approver', 'ts_lead']);
export const canReleaseHolds = (a: ActorContext): boolean => isPaySystem(a) || isFinancePreparer(a);
export const canDecideDisputes = (a: ActorContext): boolean => isFinancePreparer(a);
export const canReadStaffPay = (a: ActorContext): boolean =>
  isPaySystem(a) || anyRole(a, ['finance_preparer', 'finance_approver', 'support_agent', 'ts_investigator', 'ts_lead', 'practitioner_advocate', 'appeals_reviewer', 'external_auditor']);
export const canReadJournal = (a: ActorContext): boolean => isPaySystem(a) || anyRole(a, ['finance_preparer', 'finance_approver', 'external_auditor']);
export const canWriteRates = (a: ActorContext): boolean => anyRole(a, ['finance_preparer', 'finance_approver']);
export const canReadRates = (a: ActorContext): boolean => isPaySystem(a) || anyRole(a, ['finance_preparer', 'finance_approver', 'legal_approver', 'delivery_lead']);
export const canApproveRates = (a: ActorContext): boolean => anyRole(a, ['finance_approver', 'legal_approver']);

/** Staff never act on their own pay (17 §6.1, 00 §5.1). */
export function actsOnOwnPay(actor: ActorContext, subjectUserId: string | null): boolean {
  return actor.userId !== null && subjectUserId !== null && actor.userId === subjectUserId;
}
