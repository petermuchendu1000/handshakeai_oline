/** iam.ListSessions (10 §5.2; E-50): the request user's live sessions (owner RLS). */
import { defineQuery, ok } from '@pantheons/kernel';
import { isSignedIn } from '../commands/authorize';
import { listOwnSessions } from '../infra/actor-repo';
import { ListSessions } from '@pantheons/contracts/iam';

export const listSessions = defineQuery(ListSessions, {
  authorize: isSignedIn,
  handler: async (ctx) => ok(await listOwnSessions(ctx.tx, ctx.actor.sessionId as string)),
});
