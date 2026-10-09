/**
 * Expected waits (14 §4.2): the computed wait for the next applicant, W(L + 1), and each waitlisted member's
 * expected date with slip events (D-41). Shared by PublishExpectedWait, PublishExpectedWaits and ReorderWaitlist.
 */
import { formatTypedId, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { StaffingPanelMembershipExpectedWaitSlipped } from '@pantheons/contracts/staffing';
import { expectedAdmissionOn, hasSlipped, waitlistOrder, type Forecast } from '../domain/intake';
import { currentIntakeSetting, latestForecast, markSlipNotified, setWaitlistPosition, waitlistedMembers, type PanelRow } from '../infra/panels-repo';
import { todayIn } from './_shared';

/** The stored forecast as the cumulative series the waits use (departures not re-added: waits only lengthen). */
export async function storedForecast(ctx: CommandContext, panelId: string): Promise<Forecast | null> {
  const f = await latestForecast(ctx.tx, panelId);
  if (!f) return null;
  let cum = 0;
  return {
    status: 'current',
    placesRecommended: 0,
    weeks: f.weeks.map((w) => {
      cum = Math.max(cum, w.newPlacesForecast);
      return { weekOn: w.weekOn, horizonWeek: w.horizonWeek, signedSowSeconds: w.signedSowSeconds, pipelineWeightedSeconds: w.pipelineWeightedSeconds, capacitySeconds: w.capacitySeconds, availabilityFactorBps: 0, medianWeeklySecondsPerActive: 1, newPlacesForecast: w.newPlacesForecast, cumulativePlaces: cum };
    }),
  };
}

export async function computedWaitFor(ctx: CommandContext, panel: PanelRow): Promise<string | null> {
  if (panel.forecastStatus !== 'current') return null;
  const forecast = await storedForecast(ctx, panel.id);
  if (!forecast) return null;
  const line = (await waitlistedMembers(ctx.tx, panel.id)).length;
  return expectedAdmissionOn(line + 1, panel.intakeStatus === 'open' ? panel.placesRemaining : 0, forecast, todayIn(ctx));
}

/** ReorderWaitlist: positions by the order rule, expected dates, slip events beyond the threshold (writer role). */
export async function reorderPanel(ctx: CommandContext, panel: PanelRow, slipNotifyDays: number): Promise<Result<{ members: number; slipped: number }>> {
  const forecast = panel.forecastStatus === 'current' ? await storedForecast(ctx, panel.id) : null;
  const setting = await currentIntakeSetting(ctx.tx, panel.id);
  const rows = await waitlistedMembers(ctx.tx, panel.id);
  const ordered = waitlistOrder(rows.map((m) => ({ membershipId: m.id, waitlistedAt: m.waitlistedAt ?? '', subFieldIds: m.waitlistSubFieldIds })), setting?.waitlistOrderRule ?? 'first_come', []);
  const today = todayIn(ctx);
  let slipped = 0;
  const result = await ctx.asWriter('staffing', async (w) => {
    for (const [i, o] of ordered.entries()) {
      const m = rows.find((r) => r.id === o.membershipId);
      if (!m) continue;
      const expected = forecast ? expectedAdmissionOn(i + 1, panel.intakeStatus === 'open' ? panel.placesRemaining : 0, forecast, today) : null;
      await setWaitlistPosition(w, m.id, i + 1, expected);
      if (hasSlipped(m.expectedAdmissionNotifiedOn, expected, slipNotifyDays)) {
        // The contract types new_on as a date; "no date yet" is sent as the horizon end it can no longer meet.
        if (expected !== null && m.expectedAdmissionNotifiedOn !== null) {
          const e = await ctx.emit(
            StaffingPanelMembershipExpectedWaitSlipped,
            { membership_id: formatTypedId('pmb', m.id), old_on: m.expectedAdmissionNotifiedOn, new_on: expected },
            { aggregateId: m.id, subjectPractitionerId: m.practitionerId },
          );
          if (!e.ok) return e;
          await markSlipNotified(w, m.id, expected);
          slipped += 1;
        }
      }
    }
    return ok({ members: ordered.length, slipped });
  });
  return result;
}
