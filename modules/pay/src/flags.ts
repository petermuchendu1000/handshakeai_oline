/**
 * Pay's feature flags (17 §5.1, §8; ADR-0029, 35 R-119). Stored in `platform.feature_flags`; these are the declared
 * defaults the flags client falls back to when a flag has no row. `pay.payouts_enabled` is the kill switch SendPayRun
 * and ExecutePayoutAttempt check: off pauses money movement (accruals, statements and late compensation still run).
 */
import { defineFlags } from '@pantheons/kernel';

export const flags = defineFlags({
  'pay.payouts_enabled': {
    kind: 'kill_switch',
    owner: 'pay',
    default: false,
    safeState: false,
    description: 'Send payout instructions to the rails. Off until a provider account and credentials exist (02 §3); a paused run still accrues statements and late compensation (R-119).',
    pages: ['A-16', 'S-09', 'S-12'],
  },
});
