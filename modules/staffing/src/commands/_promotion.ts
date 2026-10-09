/**
 * Promotion from the waitlist (14 §3.2, §4.2): in the published order rule, one `PANEL/admit_from_waitlist` DR per
 * member (system rule, causation = the intake DR), each taking one place through the capacity lock (X9).
 */
import { formatTypedId, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { StaffingPanelMembershipAdmitted } from '@pantheons/contracts/staffing';
import { waitlistOrder } from '../domain/intake';
import { admitMember, claimPlace, currentIntakeSetting, findPanel, waitlistedMembers } from '../infra/panels-repo';
import { decide } from './_shared';

export async function promoteWaitlisted(ctx: CommandContext, panelId: string, causationDrId: string | null): Promise<Result<{ promoted: number }>> {
  const panel = await findPanel(ctx.tx, panelId);
  if (!panel || panel.intakeStatus !== 'open' || panel.placesRemaining <= 0) return ok({ promoted: 0 });
  const setting = await currentIntakeSetting(ctx.tx, panelId);
  const members = waitlistOrder(
    (await waitlistedMembers(ctx.tx, panelId)).map((m) => ({ membershipId: m.id, waitlistedAt: m.waitlistedAt ?? '', subFieldIds: m.waitlistSubFieldIds, practitionerId: m.practitionerId })),
    setting?.waitlistOrderRule ?? 'first_come',
    [],
  ) as { membershipId: string; practitionerId: string }[];
  let promoted = 0;
  for (const m of members) {
    const dr = await decide(ctx, {
      action: 'PANEL/admit_from_waitlist', reasoning: 'A place opened under the published waitlist order rule.', subject: { type: 'panel_membership', id: m.membershipId },
      subjectPractitionerId: m.practitionerId, commitments: ['C7'], proposedByRule: `waitlist-order:${setting?.waitlistOrderRule ?? 'first_come'}`,
      ...(causationDrId ? { authorisedByDrId: causationDrId } : {}),
    });
    if (!dr.ok) return dr;
    const done = await ctx.asWriter('staffing', async (w) => {
      if (!(await claimPlace(w, panelId))) return ok(false);
      if (!(await admitMember(w, m.membershipId, ctx.now, dr.value))) return ok(false);
      const e = await ctx.emit(
        StaffingPanelMembershipAdmitted,
        { membership_id: formatTypedId('pmb', m.membershipId), panel_id: formatTypedId('pnl', panelId), practitioner_id: formatTypedId('prc', m.practitionerId), from_waitlist: true, decision_record_id: dr.value },
        { aggregateId: m.membershipId, subjectPractitionerId: m.practitionerId, decisionRecordId: dr.value },
      );
      return e.ok ? ok(true) : e;
    });
    if (!done.ok) return done;
    if (!done.value) break;
    promoted += 1;
  }
  return ok({ promoted });
}
