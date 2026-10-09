/**
 * The Protected Assignments consent ledger (25 §2.2.13, §3.6; C14): every change is a new row; the latest row is the
 * state. Stepping away is always allowed, needs no reason and writes no DR (no penalty). Pure.
 */
import { participationMachine, type Participation } from './state-machines';

export interface ConsentRow {
  readonly versionNo: number;
  readonly status: 'opted_in' | 'stepped_away';
  readonly categories: readonly string[];
  readonly personalDailyCapSeconds: number | null;
  readonly personalWeeklyCapSeconds: number | null;
  readonly warnBeforeEach: boolean;
}

export type ConsentAction = 'opt_in' | 'update' | 'step_away';

export function participationOf(latest: ConsentRow | null): Participation {
  return latest === null ? 'none' : latest.status;
}

export type NextConsent =
  | { readonly ok: true; readonly row: ConsentRow & { readonly action: ConsentAction } }
  | { readonly ok: false; readonly error: 'notOptedIn' | 'invalidTransition' | 'validation' | 'personalCapAboveDefault' | 'protectedNotEligible' };

export function nextConsent(
  latest: ConsentRow | null,
  action: ConsentAction,
  input: { categories?: readonly string[]; dailyCap?: number | null; weeklyCap?: number | null; warnBeforeEach?: boolean },
  ctx: { activeCategories: readonly string[]; defaultDailyCap: number | null; defaultWeeklyCap: number | null },
): NextConsent {
  const from = participationOf(latest);
  const to: Participation = action === 'step_away' ? 'stepped_away' : 'opted_in';
  if (action === 'update' && from !== 'opted_in') return { ok: false, error: 'notOptedIn' };
  if (action === 'step_away' && from !== 'opted_in') return { ok: false, error: 'notOptedIn' };
  if (action === 'opt_in' && from === 'opted_in') return { ok: false, error: 'invalidTransition' };
  if (!participationMachine.can(from, to)) return { ok: false, error: 'invalidTransition' };
  const versionNo = (latest?.versionNo ?? 0) + 1;
  if (action === 'step_away') {
    return { ok: true, row: { action, versionNo, status: 'stepped_away', categories: [], personalDailyCapSeconds: null, personalWeeklyCapSeconds: null, warnBeforeEach: latest?.warnBeforeEach ?? false } };
  }
  const categories = [...new Set(input.categories ?? latest?.categories ?? [])];
  if (categories.length === 0 || !categories.every((c) => ctx.activeCategories.includes(c))) return { ok: false, error: 'validation' };
  if (ctx.defaultDailyCap === null || ctx.defaultWeeklyCap === null) return { ok: false, error: 'protectedNotEligible' };
  const daily = input.dailyCap === undefined ? (latest?.personalDailyCapSeconds ?? null) : input.dailyCap;
  const weekly = input.weeklyCap === undefined ? (latest?.personalWeeklyCapSeconds ?? null) : input.weeklyCap;
  if ((daily !== null && (daily <= 0 || daily > ctx.defaultDailyCap)) || (weekly !== null && (weekly <= 0 || weekly > ctx.defaultWeeklyCap))) {
    return { ok: false, error: 'personalCapAboveDefault' };
  }
  return {
    ok: true,
    row: { action, versionNo, status: 'opted_in', categories, personalDailyCapSeconds: daily, personalWeeklyCapSeconds: weekly, warnBeforeEach: input.warnBeforeEach ?? latest?.warnBeforeEach ?? false },
  };
}
