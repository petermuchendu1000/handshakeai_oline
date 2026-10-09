/**
 * Engagement notices (13 §2.2 engagement_notices, §3.15, §4.10; C2, C3; E-25): notice-days arithmetic in the
 * engagement's zone, the rules per type, the options shape and the acknowledgement-count suppression for labs. Pure.
 */
import { z } from 'zod';
import type { IssuableNoticeType, NoticeType } from './enums';

/** "What you can do" (E-25): accept, ask a question, decline and end with wind-down pay where terms allow. */
export const NOTICE_OPTIONS = ['accept', 'ask_question', 'decline_with_wind_down'] as const;
export const noticeOptionsSchema = z.array(z.enum(NOTICE_OPTIONS)).min(1).max(NOTICE_OPTIONS.length);
export const DEFAULT_NOTICE_OPTIONS: readonly (typeof NOTICE_OPTIONS)[number][] = ['accept', 'ask_question'];

/** Whole civil days between two civil dates (YYYY-MM-DD). */
export function civilDaysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** `notice_given_days`: civil days from the issue date to the effective date, both in the engagement's zone (LG-NOTICE). */
export function noticeGivenDays(issuedOnInZone: string, effectiveOnInZone: string): number {
  return Math.max(0, civilDaysBetween(issuedOnInZone, effectiveOnInZone));
}

/** DR action per notice type; `staffing_contact` and `general` carry none (13 §3.15). */
export function noticeDecisionAction(type: NoticeType): string | null {
  switch (type) {
    case 'staffing_contact':
    case 'general':
      return null;
    case 'rate_increase':
      return 'ENG-TERMS/rate_increase';
    case 'pause':
      return 'ENG-TERMS/client_pause';
    case 'resume':
      return 'ENG-TERMS/client_resume';
    case 'standard_release':
      return 'STD-CHANGE/release';
    case 'review_process':
      return 'STD-CHANGE/workflow_change';
    default:
      return 'ENG-TERMS/notice';
  }
}

export type IssueNoticeProblem = 'TIMELINE_SHORTENING_IS_ENDING' | 'HOURS_REDUCTION_IS_PARTIAL_ENDING' | 'NOTICE_TOO_SHORT';

/** §4.10 item 1 rules for the notice types IssueEngagementNotice accepts. */
export function issueNoticeProblems(input: {
  type: IssuableNoticeType;
  currentEndOn: string;
  newEndOn: string | null;
  hoursReductionBps: number | null;
  hoursReductionThresholdBps: number | null;
  noticeGivenDays: number;
  minChangeNoticeDays: number | null;
}): IssueNoticeProblem[] {
  const out: IssueNoticeProblem[] = [];
  if (input.type === 'timeline_change' && (input.newEndOn === null || input.newEndOn <= input.currentEndOn)) out.push('TIMELINE_SHORTENING_IS_ENDING');
  if (input.type === 'hours_change') {
    if (input.hoursReductionBps !== null && input.hoursReductionBps > 0 && (input.hoursReductionThresholdBps === null || input.hoursReductionBps >= input.hoursReductionThresholdBps)) {
      out.push('HOURS_REDUCTION_IS_PARTIAL_ENDING');
    }
    if (input.minChangeNoticeDays === null || input.noticeGivenDays < input.minChangeNoticeDays) out.push('NOTICE_TOO_SHORT');
  }
  return out;
}

/** Hours reduction as a share of the current maximum (bps); 0 for an increase. */
export function hoursReductionBps(currentMax: number, newMax: number): number {
  if (newMax >= currentMax || currentMax <= 0) return 0;
  return Math.round(((currentMax - newMax) * 10000) / currentMax);
}

/** Labs see aggregated acknowledgement counts only, suppressed below n (D-19 small-n, C20). */
export const SMALL_N = 5;

export function suppressSmallN(count: number, n = SMALL_N): number | null {
  return count < n ? null : count;
}

/** Practitioner-count band on wind-down invoice lines (D-19). */
export function practitionerCountBand(count: number): 'fewer_than_5' | '5_to_19' | '20_plus' {
  if (count < 5) return 'fewer_than_5';
  if (count < 20) return '5_to_19';
  return '20_plus';
}
