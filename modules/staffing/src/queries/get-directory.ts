/**
 * staffing.GetDirectory (v1, 14 §5.2; L-08, L-09). Pseudonymous cards only under a named-panel contract (D-78, not
 * decided): until then labs see aggregates only (R-165), suppressed below 5, and never an individual (C20).
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetDirectory } from '@pantheons/contracts/staffing';
import { isLabMember } from '../domain/authz';
import { sql } from '../infra/db';
import { suppressSmallN } from './_shared';

export const getDirectory = defineQuery(GetDirectory, {
  authorize: isLabMember,
  handler: async (ctx, input) => {
    if (!input.fieldId) return ok({ contract: 'none' as const, cards: [], aggregates: { admitted: null, withAvailability: null } });
    const r = (await sql(ctx.tx)<{ admitted: number; with_availability: number }[]>`select admitted, with_availability from staffing.panel_builder_counts(${ctx.actor.labOrgId as string}, ${'00000000-0000-0000-0000-000000000000'}, ${input.fieldId})`)[0];
    return ok({ contract: 'none' as const, cards: [], aggregates: { admitted: r ? suppressSmallN(r.admitted) : null, withAvailability: r ? suppressSmallN(r.with_availability) : null } });
  },
});
