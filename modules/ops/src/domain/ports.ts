/** Ports used only by module 25 (37 §8): implemented in `infra/`, faked in tests. */

/**
 * Counselling referral (25 §8, D-54): the provider learns that a referral was made and how many sessions are
 * offered, never what was discussed. `manual` at launch (A-23 "manual referral path"); a provider adapter replaces it
 * when D-54 contracts one.
 */
export interface CounsellingReferralPort {
  refer(input: { readonly providerKey: string; readonly mode: 'provider_portal' | 'manual'; readonly sessionsOffered: number }): Promise<'referred' | 'unavailable'>;
}
