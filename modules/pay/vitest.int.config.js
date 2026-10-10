import { integrationConfig } from '@pantheons/vitest-config';

const base = integrationConfig();

/**
 * The money-path test walks accrual → cycle close → run preparation → two-person approval with statement publication
 * → send → settlement: ~15 command round-trips in one transaction, which does not fit vitest's 5s default on a cold
 * database. Everything else is inherited from the shared integration config.
 */
export default { ...base, test: { ...base.test, testTimeout: 30_000, hookTimeout: 30_000 } };
