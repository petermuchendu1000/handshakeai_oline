/**
 * Ending notices (C2, 14 §3.12, §3.13, §4.10, §4.11): default end date, shortfall, the two-person rule, the
 * amendment rule (I-11) and the batch status after a workflow pass. The wind-down amount itself is 17's
 * (`pay.CalculateWindDown`); this module only refuses to issue without it (X8).
 */
import { addDays, wholeDaysBetween } from './matching';

export const NOTICE_KINDS = ['planned_end', 'early_end', 'immediate_stop', 'hours_reduction', 'practitioner_request', 'cancel_before_start'] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

/**
 * The IssueEndingNoticesWorkflow's job name (14 §7, `35` R-134). It lives in the domain because four files name
 * the same job and none of them may import another: `jobs.ts` declares the schedule, `commands/ending-notice-pass.ts`
 * and `queries/list-ending-notice-work.ts` authorise only this job's system actor, and `flows/ending-notices.ts`
 * builds that actor.
 */
export const ISSUE_ENDING_NOTICES_JOB = 'staffing.issue_ending_notices';

/** Batch statuses the issuing pass may still act on (§3.13; the database allows only these transitions). */
export const PASSABLE_BATCH_STATUSES = ['approved', 'issuing', 'partially_blocked'] as const;

/** Default end date (§4.10 item 1): issue date + notice days, never earlier by default. */
export function defaultEndOn(issueOn: string, noticeDays: number): string {
  return addDays(issueOn, noticeDays);
}

export function shortfallDays(noticeDaysRequired: number, issuedOn: string, endOn: string): number {
  return Math.max(0, noticeDaysRequired - wholeDaysBetween(issuedOn, endOn));
}

/** The kind an ending takes from its reason and dates. */
export function noticeKind(reasonCode: string, placementStatus: string, shortfall: number, issuedOn: string, endOn: string): NoticeKind {
  if (reasonCode === 'ENG-END/practitioner_request') return 'practitioner_request';
  if (reasonCode === 'ENG-END/engagement_complete') return 'planned_end';
  if (placementStatus === 'onboarding') return 'cancel_before_start';
  if (endOn === issuedOn) return 'immediate_stop';
  return shortfall > 0 ? 'early_end' : 'planned_end';
}

/** Two-person rule (§4.10 item 2, Ops §0.5). */
export function requiresSecondApprover(rows: readonly { shortfallDays: number }[], reasonCode: string, totalWindDownMinor: bigint, financeThresholdMinor: bigint): boolean {
  return reasonCode === 'ENG-END/quality' || rows.some((r) => r.shortfallDays > 0) || totalWindDownMinor >= financeThresholdMinor;
}

/** I-11: amendments only extend the end date and never lower the promised amount. */
export function amendmentWorsens(oldEndOn: string, newEndOn: string, oldMinor: bigint, newMinor: bigint): boolean {
  return newEndOn < oldEndOn || newMinor < oldMinor;
}

/** Batch status once the workflow has tried every pending notice. */
export function batchStatusAfter(statuses: readonly string[]): 'issuing' | 'issued' | 'partially_blocked' {
  if (statuses.some((s) => s === 'pending')) return 'issuing';
  if (statuses.some((s) => s === 'blocked')) return 'partially_blocked';
  return 'issued';
}

/**
 * An hours reduction as 17 takes it. Staffing records the weekly seconds a practitioner loses; 17
 * `CalculateWindDown(mode = 'notice')` takes the reduction in basis points of the offer's hours, and treats `null`
 * as a full ending. Rounds to nearest, and clamps into 17's accepted 1–10000: a reduction that rounds to zero is
 * still a reduction (1 bp), and one at or beyond the whole offer is the whole offer (10000).
 */
export function hoursReductionBps(lostWeeklySeconds: number | null, offerSecondsPerWeek: number): number | null {
  if (lostWeeklySeconds === null || lostWeeklySeconds <= 0 || offerSecondsPerWeek <= 0) return null;
  return Math.min(10_000, Math.max(1, Math.round((lostWeeklySeconds / offerSecondsPerWeek) * 10_000)));
}

/** A wind-down result is usable only when a short notice carries an amount above zero and its calculation hash (X8). */
export function windDownUsable(shortfall: number, amountMinor: bigint, calcSha256: string | null): boolean {
  return shortfall === 0 || (amountMinor > 0n && calcSha256 !== null);
}

/** Ending reason codes seeded in 18's ENG-END family (Ops §0.6, `standing.reason_codes`). */
export const ENDING_REASON_CODES = [
  'ENG-END/client_scope_reduced',
  'ENG-END/client_paused',
  'ENG-END/engagement_complete',
  'ENG-END/quality',
  'ENG-END/practitioner_request',
] as const;
export type EndingReasonCode = (typeof ENDING_REASON_CODES)[number];
