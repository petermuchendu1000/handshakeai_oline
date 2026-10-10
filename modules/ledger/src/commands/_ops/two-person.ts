/**
 * Two-person approvals (20 §6.1 `2p`): the first person records an approval; a second, different person holding the
 * complementary role completes the action within `VALID_DAYS`. Each person acts as themselves, so both roles are
 * checked from their own sessions.
 */
import { hasStaffRole, ok, type CommandContext, type Result, type StaffRole } from '@pantheons/kernel';
import { LEDGER_ERRORS } from '../../domain/errors';
import { addDays, dayOf } from '../../domain/periods';
import { insertApproval, latestApprovals, type ApprovalAction } from '../../infra/misc';
import { fail } from '../_support';

/** Validity of a first approval (days). A product rule, not a commitment figure. */
const VALID_DAYS = 14;

export type TwoPersonOutcome = { readonly complete: false; readonly approvalId: string } | { readonly complete: true; readonly firstApproverUserId: string; readonly firstApprovalId: string };

/** Roles of the pair: the actor holds one; the other person held the other. */
export async function twoPerson(
  ctx: CommandContext,
  action: ApprovalAction,
  subjectId: string,
  pair: readonly [StaffRole, StaffRole],
  payload: Record<string, unknown> = {},
): Promise<Result<TwoPersonOutcome>> {
  const me = ctx.actor.userId as string;
  const myRoles = pair.filter((r) => hasStaffRole(ctx.actor, r));
  if (myRoles.length === 0) return fail(LEDGER_ERRORS.approverRoleMissing);
  const since = `${addDays(dayOf(ctx.now), -VALID_DAYS)}T00:00:00.000Z`;
  const prior = (await latestApprovals(ctx.tx, action, subjectId, since)).filter((a) => a.requested_by !== me);
  const match = prior.find((a) => myRoles.some((r) => r !== a.requested_role) && JSON.stringify(a.payload) === JSON.stringify(payload));
  if (match) return ok({ complete: true, firstApproverUserId: match.requested_by, firstApprovalId: match.id });
  if ((await latestApprovals(ctx.tx, action, subjectId, since)).some((a) => a.requested_by === me && JSON.stringify(a.payload) === JSON.stringify(payload))) {
    return fail({ ...LEDGER_ERRORS.sameApprover, details: { awaiting: 'second_person' } });
  }
  const id = await ctx.asWriter('ledger', async (w) => {
    const approvalId = await insertApproval(w, { action, subjectId, userId: me, role: myRoles[0]!, payload });
    await ctx.recordAudit({ action: 'edit', objectType: `ledger_${action}`, objectId: subjectId, details: { stage: 'first_approval' } });
    return approvalId;
  });
  return ok({ complete: false, approvalId: id });
}
