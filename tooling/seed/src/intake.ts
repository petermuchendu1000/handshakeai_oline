/**
 * Opening a panel's intake (14 §3.1–§3.3, §4.2; C7 Work-First Intake), for the seed profiles.
 *
 * `staffing.SetPanelIntake` to `open` has three preconditions that nothing in a seeded world produces by
 * itself, and each one was an opaque refusal before it was named here:
 *
 * 1. **A current demand forecast.** `panels.forecast_status` defaults to `none` and the ONLY transition into
 *    `current` is the job `staffing.compute_demand_forecasts` (14 §3.3), which runs daily on cron and on
 *    `labs.sow.signed`. In the seeded journey the SOW is signed before the panel exists, so that subscriber run
 *    has no panel to forecast and nothing else recomputes until the next cron tick. Without this the command
 *    refuses `STAFFING.FORECAST_NOT_CURRENT`.
 * 2. **A second approver holding `intake:approve`, who is not the actor.** A panel with no members has no
 *    `h_med` (14 §4.2), so the forecast recommends 0 places and any `places_set > 0` is above the
 *    recommendation — which 14 §3.1 and §4.2 route through a second approver. Without one the command refuses
 *    `STAFFING.SECOND_APPROVER_REQUIRED`. This is the real control, not a seeding artefact: the first intake
 *    decision on a brand-new panel is a two-person judgement, because nothing has yet measured how many hours
 *    one practitioner works.
 * 3. **That approver must be MFA-enrolled.** `iam.eligible_staff_rows` requires `iam.users.mfa_enrolled_at`,
 *    because staff permissions never apply below `aal2` (10 §4.1, I-10-05), so a staff member who cannot reach
 *    `aal2` is not an eligible approver. No seeded persona had it, which made EVERY two-person control that
 *    goes through `iam.ListEligibleStaff` unsatisfiable in a seeded world — the second-approver refusal then
 *    carries no `details`, which is how to tell it apart from refusal 2.
 *
 * `enrolStaffMfa` and `openPanelIntake` below are the two calls a profile needs. Both drive real commands.
 */
import type { CommandDefinition, Result } from '@pantheons/kernel';
import * as iam from '@pantheons/iam';
import * as staffing from '@pantheons/staffing';
import type { SeedRuntime } from './composition';
import type { Persona } from './personas';
import { StepFailure, type StepContext } from './steps';

/** Ten keyed-hash placeholders: `EnrollMfaFactor` stores hashes only, never a usable code (I-10-13). */
function recoveryCodeHashes(seed: string, userId: string): string[] {
  return Array.from({ length: 10 }, (_, i) => {
    // A deterministic 64 hex characters per (seed, user, index). Never a real recovery code: nothing can
    // present the pre-image, so these grant no access to anybody.
    let h = `${seed}:${userId}:${i}`;
    let out = '';
    for (let n = 0; out.length < 64; n += 1) {
      let acc = 2166136261;
      for (const ch of `${h}:${n}`) acc = Math.imul(acc ^ ch.charCodeAt(0), 16777619) >>> 0;
      out += acc.toString(16).padStart(8, '0');
    }
    h = out.slice(0, 64);
    return h;
  });
}

/**
 * Marks each staff persona MFA-enrolled through `iam.EnrollMfaFactor`, which is what the sign-in flow calls once
 * Supabase has verified the first TOTP code (10 §5.1). A local seeded world has no Supabase, so the seeder
 * supplies the `factorId` and the `aal2` the flow would have been handed. Without this no staff persona is an
 * eligible approver for ANY two-person control (see the file header, item 3).
 *
 * Soft: a persona that is already enrolled, or that has no staff session, is reported and skipped.
 */
export async function enrolStaffMfa(rt: SeedRuntime, ctx: StepContext, personas: readonly Persona[]): Promise<number> {
  let enrolled = 0;
  for (const persona of personas) {
    if (persona.actor.kind !== 'staff') continue;
    const r = await rt.command(iam.EnrollMfaFactor as unknown as CommandDefinition<string, never, unknown>, persona.actor, {
      factorId: rt.newId(),
      sessionAal: 'aal2',
      recoveryCodeSha256s: recoveryCodeHashes(rt.seed, persona.userId),
    } as never);
    if (r.ok) enrolled += 1;
    else ctx.note(`[soft] iam.EnrollMfaFactor(${persona.key}) → ${r.error.code}${r.error.details ? ` ${JSON.stringify(r.error.details)}` : ''}`);
  }
  const rows = await rt.sql<{ n: string }>(
    `select count(*)::text as n from iam.users u where u.mfa_enrolled_at is not null
       and exists (select 1 from iam.staff_members sm where sm.user_id = u.id)`,
  );
  ctx.note(`staff personas MFA-enrolled: ${enrolled} this run, ${rows[0]?.n ?? '0'} in total (eligible approvers for every two-person control)`);
  return enrolled;
}

export interface OpenIntakeInput {
  readonly panelId: string;
  readonly placesSet: number;
  /** The supply_ops persona that decides. */
  readonly actor: Persona;
  /** A DIFFERENT staff persona holding `intake:approve` (role `supply_ops` or `delivery_lead`), MFA-enrolled. */
  readonly secondApprover: Persona;
  readonly reasoning: string;
  readonly waitlistOrderRule?: 'first_come' | 'sub_field_need';
}

/**
 * Computes the demand forecast, then opens the panel's intake. Returns `SetPanelIntake`'s own output.
 *
 * The forecast run is the real job command as the real system actor, so it reads 13's `ListDemandSchedule` and
 * 15's `GetWeeklyHoursByField` exactly as the cron run does. `ComputeDemandForecasts` is not consequential and
 * writes no Decision Record unless a panel's forecast lapses, so running it is safe to repeat.
 */
export async function openPanelIntake(rt: SeedRuntime, ctx: StepContext, input: OpenIntakeInput): Promise<{ intakeSettingId: string; versionNo: number; placesRemaining: number; promoted: number }> {
  const run = await rt.command(
    staffing.ComputeDemandForecasts as unknown as CommandDefinition<string, never, unknown>,
    rt.systemActor('staffing.compute_demand_forecasts', rt.newId()),
    { runId: rt.newId() } as never,
  );
  if (!run.ok) throw new StepFailure(`staffing.ComputeDemandForecasts → ${run.error.code}${run.error.details ? ` ${JSON.stringify(run.error.details)}` : ''}`);
  const counts = run.value as { computed: number; none: number; stale: number; lapsed: number; unavailable: number };
  ctx.note(`forecast run: computed ${counts.computed}, none ${counts.none}, stale ${counts.stale}, lapsed ${counts.lapsed}, unavailable ${counts.unavailable}`);
  const panel = await rt.sql<{ forecast_status: string; forecast_as_of: string | null }>(
    `select forecast_status, forecast_as_of::text from staffing.panels where id = $1`,
    [input.panelId],
  );
  if (panel[0]?.forecast_status !== 'current') {
    throw new StepFailure(`panel ${input.panelId} forecast_status is ${panel[0]?.forecast_status ?? 'missing'} after the forecast run, so intake cannot open (14 §3.1)`);
  }

  const set: Result<unknown> = await rt.command(
    staffing.SetPanelIntake as unknown as CommandDefinition<string, never, unknown>,
    input.actor.actor,
    {
      panelId: input.panelId,
      intakeStatus: 'open',
      placesSet: input.placesSet,
      waitlistOrderRule: input.waitlistOrderRule ?? 'first_come',
      reasoning: input.reasoning,
      secondApproverId: input.secondApprover.userId,
    } as never,
  );
  if (!set.ok) throw new StepFailure(`staffing.SetPanelIntake → ${set.error.code}${set.error.details ? ` ${JSON.stringify(set.error.details)}` : ''}`);
  const out = set.value as { intakeSettingId: string; versionNo: number; placesRemaining: number; promoted: number };
  ctx.note(`intake open: version ${out.versionNo}, ${out.placesRemaining} places remaining, ${out.promoted} promoted from the waitlist`);
  return out;
}
