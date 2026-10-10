/** The staff author's public label, "Sam · Support" (E-54): first name from 10, else the role alone. */
import type { CommandContext } from '@pantheons/kernel';
import { staffPublicLabel } from '../domain/ticket';
import { currentStaffMemberId } from '../infra/authz';
import { ListEligibleStaff } from '../infra/upstream';
import { roleLabelOf } from './authorize';

export async function staffAuthor(ctx: CommandContext): Promise<{ staffMemberId: string | null; label: string }> {
  const staffMemberId = await currentStaffMemberId(ctx.tx);
  let firstName: string | null = null;
  const role = (ctx.actor.staffRoles ?? [])[0];
  if (role !== undefined && staffMemberId !== null) {
    const r = await ctx.query(ListEligibleStaff, ctx.tx, { role });
    if (r.ok) firstName = r.value.staff.find((s) => s.staffMemberId === staffMemberId)?.firstName ?? null;
  }
  return { staffMemberId, label: staffPublicLabel(firstName, roleLabelOf(ctx.actor)) };
}
