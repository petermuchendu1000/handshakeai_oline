/**
 * @pantheons/staffing: module 14. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/staffing, never this package.
 *
 * What the composition root wires: `commands`, `queries` (+ `makeGetWaitlistContact(tokens)`), `subscribers`,
 * `jobs`, `workflows` (the `kind: 'workflow'` jobs' flows, run outside any transaction), and the flows the Server
 * Actions call with a `StaffingRuntime`.
 */
import 'server-only';
export { manifest } from './manifest';
export * from './registry';
export { confirmWaitlist, normaliseEmail, subscribeToWaitlist, unsubscribeWaitlist, unsubscribeWaitlistByEmail, type WaitlistForm } from './flows/waitlist';
export { createReferralLink, sendReferralInvite } from './flows/referrals';
export type { StaffingRuntime } from './flows/runtime';
export type { BotCheckPort, KeyedHasher, RandomBytes, WaitlistTokens } from './flows/ports';
export { HmacKeyedHasher, HmacWaitlistTokens, turnstileBotCheck } from './infra/keyed-hash';
export { STAFFING_ERRORS } from './domain/errors';
export { onboardingSummary } from './domain/placements';
export { WITHDRAW_REASONS } from './commands/withdraw-offer';
export { PREVIEW_CHECKLIST } from './commands/issue-ending-notices';
export { SKIP_REASON_CODES } from './domain/offers';
export { ENDING_REASON_CODES, ISSUE_ENDING_NOTICES_JOB } from './domain/endings';
