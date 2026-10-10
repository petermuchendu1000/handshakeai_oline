/**
 * Freeze checklist and sign-off rules (20 §3.5, §4.4, LED-8, LED-9): pure evaluation over rows the command reads.
 */

export const SIGNOFF_ROLES = ['data', 'legal', 'finance'] as const;
export type SignoffRole = (typeof SIGNOFF_ROLES)[number];

/** Staff role that may sign each sign-off role. */
export const SIGNOFF_STAFF_ROLE: Readonly<Record<SignoffRole, 'data_owner' | 'legal_approver' | 'finance_approver'>> = {
  data: 'data_owner',
  legal: 'legal_approver',
  finance: 'finance_approver',
};

export interface SignoffRow {
  readonly computationRunId: string;
  readonly role: SignoffRole;
  readonly userId: string;
  readonly decision: 'approved' | 'rejected';
  readonly recordedAt: string;
}

export interface SignoffState {
  readonly approvedRoles: SignoffRole[];
  readonly rejectedRoles: SignoffRole[];
  readonly distinctApprovers: number;
  readonly complete: boolean;
}

/** The latest decision per role on the current run counts; three roles approved by three distinct people, no rejection. */
export function signoffState(rows: readonly SignoffRow[], currentRunId: string | null): SignoffState {
  const onRun = rows.filter((r) => r.computationRunId === currentRunId).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  const latest = new Map<SignoffRole, SignoffRow>();
  for (const r of onRun) latest.set(r.role, r);
  const approved = [...latest.values()].filter((r) => r.decision === 'approved');
  const rejected = [...latest.values()].filter((r) => r.decision === 'rejected');
  const distinct = new Set(approved.map((r) => r.userId)).size;
  const approvedRoles = SIGNOFF_ROLES.filter((role) => approved.some((r) => r.role === role));
  return {
    approvedRoles,
    rejectedRoles: SIGNOFF_ROLES.filter((role) => rejected.some((r) => r.role === role)),
    distinctApprovers: distinct,
    complete: approvedRoles.length === 3 && distinct === 3 && rejected.length === 0,
  };
}

export interface Checklist {
  readonly allMetricsPresent: boolean;
  readonly dqBlockingPassed: boolean;
  readonly breachesExplained: boolean;
  readonly definitionsNoted: boolean;
  readonly shortfallsWritten: boolean;
}

export const CHECKLIST_ITEMS: readonly (keyof Checklist)[] = ['allMetricsPresent', 'dqBlockingPassed', 'breachesExplained', 'definitionsNoted', 'shortfallsWritten'];

export function missingItems(c: Checklist): (keyof Checklist)[] {
  return CHECKLIST_ITEMS.filter((k) => !c[k]);
}

export interface RequiredComputation {
  readonly versionId: string;
  readonly metricKey: string;
}

export interface FreezeComputationRow {
  readonly versionId: string;
  readonly status: 'succeeded' | 'checks_failed' | 'failed';
  readonly blockingFailed: boolean;
}

/** LED-8: every required version has a computation that is not `failed`; the DQ item needs every one `succeeded`. */
export function evaluateComputations(required: readonly RequiredComputation[], rows: readonly FreezeComputationRow[]): { allPresent: boolean; dqPassed: boolean; missing: string[] } {
  const missing: string[] = [];
  let dqPassed = true;
  for (const r of required) {
    const mine = rows.filter((x) => x.versionId === r.versionId);
    if (!mine.some((x) => x.status !== 'failed')) missing.push(r.metricKey);
    if (mine.length === 0 || mine.some((x) => x.status !== 'succeeded' || x.blockingFailed)) dqPassed = false;
  }
  return { allPresent: missing.length === 0, dqPassed: dqPassed && missing.length === 0, missing };
}
