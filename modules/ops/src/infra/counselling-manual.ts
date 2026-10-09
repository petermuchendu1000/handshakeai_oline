/**
 * The launch adapter of `CounsellingReferralPort` (25 §8): the Welfare lead makes the referral by hand, so a manual
 * referral is always recorded as made; a `provider_portal` referral is `unavailable` until a provider is contracted
 * (D-54), which puts the request on the manual path (A-23 state "Counselling provider down").
 */
import type { CounsellingReferralPort } from '../domain/ports';

export const manualCounsellingPort: CounsellingReferralPort = {
  async refer(input) {
    return input.mode === 'manual' ? 'referred' : 'unavailable';
  },
};
