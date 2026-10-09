/**
 * IAM's integration harness: `@pantheons/testing/db` bound to IAM's query registrations (37 §13). Every test runs
 * in one transaction that is always rolled back.
 */
import { createDbHarness, dbActors } from '@pantheons/testing/db';
import { queries } from '../../src/registry';

export const { withRollback, closeDb } = createDbHarness({ name: 'iam', queries });
export { fixtureIds, hex64, type Harness } from '@pantheons/testing/db';
export const anonymous = dbActors.anonymous;
