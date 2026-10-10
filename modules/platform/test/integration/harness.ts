/**
 * Module 26's integration harness: `@pantheons/testing/db` bound to Platform's query registrations (37 §13).
 * Every test runs in one transaction that is always rolled back, so the shared stack is never changed.
 */
import { createDbHarness, dbActors } from '@pantheons/testing/db';
import { queries } from '../../src/registry';

export const { withRollback, closeDb } = createDbHarness({ name: 'platform', queries });
export { dbActors, fixtureIds, hex64, type Harness } from '@pantheons/testing/db';
export const anonymous = dbActors.anonymous;
