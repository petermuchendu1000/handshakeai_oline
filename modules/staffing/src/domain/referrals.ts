/**
 * Referrals (v1, 14 §3.14, §3.15, §4.12) and the pre-account waitlist (§3.4). Pure rules: attribution window,
 * first touch, monthly cap, the referral status machine and the subscription states.
 */
import { addDays } from './matching';

export const REFERRAL_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  invited: ['signed_up', 'expired'],
  signed_up: ['applied', 'not_eligible'],
  applied: ['admitted', 'not_eligible'],
  admitted: ['started', 'not_eligible'],
  started: ['qualified', 'not_eligible'],
  qualified: [],
  not_eligible: [],
  expired: [],
};

export function referralCanMove(from: string, to: string): boolean {
  return (REFERRAL_TRANSITIONS[from] ?? []).includes(to);
}

export const DISQUALIFY_REASON_CODES = ['REFERRAL/self_referral', 'REFERRAL/spam', 'REFERRAL/outside_window'] as const;

/** Attribution (§3.15): within the window, first touch, never self. */
export function attributionAllowed(input: { invitedAt: string; now: string; windowDays: number; referrerPractitionerId: string; inviteePractitionerId: string; alreadyAttributed: boolean }): boolean {
  if (input.alreadyAttributed) return false;
  if (input.referrerPractitionerId === input.inviteePractitionerId) return false;
  return input.now.slice(0, 10) <= addDays(input.invitedAt.slice(0, 10), input.windowDays);
}

export function underMonthlyCap(usedThisMonth: number, cap: number): boolean {
  return usedThisMonth < cap;
}

/** 10 Crockford characters from 7 random bytes (`/invite/:code`, M-18). */
export function referralCodeFrom(bytes: Uint8Array): string {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = '';
  for (let i = 0; i < 10; i += 1) {
    out = (alphabet[Number(n & 31n)] as string) + out;
    n >>= 5n;
  }
  return out;
}

export type SubscriptionStatus = 'pending_confirmation' | 'confirmed' | 'unsubscribed' | 'suppressed';

/** §3.4: a confirmed subscription for the same panel and email is "already on this list"; others may (re)start. */
export function subscribeOutcome(existing: SubscriptionStatus | null): 'new' | 'renew_pending' | 'already' {
  if (existing === null || existing === 'unsubscribed') return 'new';
  if (existing === 'pending_confirmation') return 'renew_pending';
  return 'already';
}

/** Hours band mapping from the M-19 form values. */
export const HOURS_BANDS = ['lt_10', '10_20', 'gt_20'] as const;
export type HoursBand = (typeof HOURS_BANDS)[number];
