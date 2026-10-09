/**
 * staffing.CountDirectoryViews (v1, 14 §5.2; 19 in-process). The lab directory (L-08/L-09) is v1 behind a named-panel
 * contract (D-78) and records no views yet, so the answer says it is not tracked rather than reporting zero.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { CountDirectoryViews } from '@pantheons/contracts/staffing';
import { isSystemActor } from '../domain/authz';

export const countDirectoryViews = defineQuery(CountDirectoryViews, { authorize: isSystemActor, handler: async () => ok({ tracked: false, count: null }) });
