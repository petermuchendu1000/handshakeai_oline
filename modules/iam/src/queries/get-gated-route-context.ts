/** iam.GetGatedRouteContext (10 §5.2; S-05): pure registry lookup, no database read, any actor. */
import { defineQuery, ok } from '@pantheons/kernel';
import { contextKeyFor } from '../domain/gated-routes';
import { safeNextPath } from '../domain/next-path';
import { GetGatedRouteContext } from '@pantheons/contracts/iam';

export const getGatedRouteContext = defineQuery(GetGatedRouteContext, {
  handler: async (_ctx, input) => ok({ contextKey: contextKeyFor(safeNextPath(input.nextPath)) }),
});
