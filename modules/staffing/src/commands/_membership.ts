/** Shared membership writes for AdmitToPanel, WaitlistForPanel and RejoinPanel (14 §3.2, §4.1). */
import { formatTypedId, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { StaffingPanelIntakeChanged, StaffingPanelMembershipAdmitted, StaffingPanelMembershipWaitlisted } from '@pantheons/contracts/staffing';
import { expectedAdmissionOn } from '../domain/intake';
import { claimPlace, findMembership, findPanel, insertMembership, rejoinMembership, waitlistedMembers } from '../infra/panels-repo';
import { storedForecast } from './_waits';
import { decide, todayIn } from './_shared';

export interface AdmissionInput {
  applicationId: string;
  vettingDecisionId: string;
  panelId: string;
  practitionerId: string;
  /** 12's `APP/admit` or `APP/waitlist` DR (one decision, one DR, R-098). */
  vettingDrId: string;
}

export type AdmissionOutcome = { membershipId: string; status: 'admitted' | 'waitlisted'; duplicate: boolean };

/**
 * Applies a human vetting decision to the panel. `wantAdmit` = 12 decided admit; a full panel turns it into the
 * line (capacity race, DR `PANEL/waitlist` citing 12's DR); a waitlist decision always waitlists with its DR.
 */
export async function applyAdmission(ctx: CommandContext, input: AdmissionInput, wantAdmit: boolean): Promise<Result<AdmissionOutcome>> {
  const panel = await findPanel(ctx.tx, input.panelId);
  if (!panel) return ok({ membershipId: '', status: 'waitlisted', duplicate: true });
  const existing = await findMembership(ctx.tx, input.panelId, input.practitionerId);
  if (existing && existing.status !== 'inactive') return ok({ membershipId: existing.id, status: existing.status, duplicate: true });

  if (wantAdmit) {
    const admitted = await ctx.asWriter('staffing', async (w) => {
      if (!(await claimPlace(w, input.panelId))) return ok(null);
      const at = ctx.now;
      let id: string | null;
      if (existing) {
        await rejoinMembership(w, existing.id, { status: 'admitted', vettingDecisionId: input.vettingDecisionId, applicationId: input.applicationId, waitlistPosition: null, expectedAdmissionOn: null, decisionRecordId: input.vettingDrId, at });
        id = existing.id;
      } else {
        id = await insertMembership(w, { panelId: input.panelId, practitionerId: input.practitionerId, status: 'admitted', vettingDecisionId: input.vettingDecisionId, applicationId: input.applicationId, waitlistPosition: null, expectedAdmissionOn: null, decisionRecordId: input.vettingDrId, at });
      }
      if (id === null) return ok(null);
      const e = await ctx.emit(
        StaffingPanelMembershipAdmitted,
        { membership_id: formatTypedId('pmb', id), panel_id: formatTypedId('pnl', input.panelId), practitioner_id: formatTypedId('prc', input.practitionerId), from_waitlist: false, decision_record_id: input.vettingDrId },
        { aggregateId: id, subjectPractitionerId: input.practitionerId, decisionRecordId: input.vettingDrId },
      );
      if (!e.ok) return e;
      const after = await findPanel(w, input.panelId);
      if (after && after.intakeStatus === 'waitlist_only' && panel.intakeStatus === 'open') {
        const changed = await ctx.emit(
          StaffingPanelIntakeChanged,
          { panel_id: formatTypedId('pnl', panel.id), field_id: formatTypedId('fld', panel.fieldId), intake_status: 'waitlist_only', places_remaining: 0, reason: 'places_filled', intake_setting_id: formatTypedId('ins', panel.currentIntakeSettingId ?? panel.id) },
          { aggregateId: panel.id },
        );
        if (!changed.ok) return changed;
      }
      return ok(id);
    });
    if (!admitted.ok) return admitted;
    if (admitted.value !== null) return ok({ membershipId: admitted.value, status: 'admitted', duplicate: false });
  }

  // The line (capacity race or a human waitlist decision): position by arrival, expected date from the forecast.
  const position = (await waitlistedMembers(ctx.tx, input.panelId)).length + 1;
  const forecast = panel.forecastStatus === 'current' ? await storedForecast(ctx, panel.id) : null;
  const expected = forecast ? expectedAdmissionOn(position, 0, forecast, todayIn(ctx)) : null;
  const dr = await decide(ctx, {
    action: 'PANEL/waitlist',
    reasoning: wantAdmit ? 'Admitted by the vetting decision; the panel had no open place, so the practitioner joins the line for the next opening.' : 'Waitlisted by the vetting decision under Work-First Intake.',
    subject: { type: 'panel', id: input.panelId }, subjectPractitionerId: input.practitionerId, commitments: ['C7'],
    proposedByRule: 'capacity:claim_panel_place', facts: { related_dr_id: input.vettingDrId, vetting_decision_id: input.vettingDecisionId, capacity_race: wantAdmit },
  });
  if (!dr.ok) return dr;
  return ctx.asWriter('staffing', async (w) => {
    let id: string | null;
    if (existing) {
      await rejoinMembership(w, existing.id, { status: 'waitlisted', vettingDecisionId: input.vettingDecisionId, applicationId: input.applicationId, waitlistPosition: position, expectedAdmissionOn: expected, decisionRecordId: dr.value, at: ctx.now });
      id = existing.id;
    } else {
      id = await insertMembership(w, { panelId: input.panelId, practitionerId: input.practitionerId, status: 'waitlisted', vettingDecisionId: input.vettingDecisionId, applicationId: input.applicationId, waitlistPosition: position, expectedAdmissionOn: expected, decisionRecordId: dr.value, at: ctx.now });
    }
    if (id === null) return ok({ membershipId: '', status: 'waitlisted' as const, duplicate: true });
    const e = await ctx.emit(
      StaffingPanelMembershipWaitlisted,
      // The contract types expected_admission_on as a date; "no date yet" is the horizon end (reported).
      { membership_id: formatTypedId('pmb', id), panel_id: formatTypedId('pnl', input.panelId), expected_admission_on: expected ?? todayIn(ctx) },
      { aggregateId: id, subjectPractitionerId: input.practitionerId },
    );
    if (!e.ok) return e;
    return ok({ membershipId: id, status: 'waitlisted' as const, duplicate: false });
  });
}
