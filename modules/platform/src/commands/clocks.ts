/**
 * The clock commands Platform itself owns (26 §5.1 "SLA clocks and calendars"). `StartClock`, `PauseClock`,
 * `ResumeClock`, `ExtendClock` and `StopClock` are kernel functions owner modules call inside their own
 * transactions (37 §2, 03 §2.6 rule 3), so they are not commands here; what Platform owns is activating a
 * definition, filling a calendar's holidays, explaining a breach and the sweep.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { lintPublicNote } from '../domain/text-lint';
import { calendarsMissingYear, getCalendar, upsertHolidays } from '../infra/calendars';
import { activateDefinition, definitionById, explainBreach, clockById, sweepClocks } from '../infra/clocks';
import { ROLES, errorsOf, isStaffWith, onceForKey, pfail, reasonText } from './_shared';

/**
 * ActivateSlaDefinition (26 §5.1, §3.7). A definition whose `commitment_ids` is not empty needs `signoffRef`
 * naming an approved 25 sign-off (A-27); without it the command refuses with `PLATFORM.SIGNOFF_REQUIRED` and the
 * clock stays `draft`, which is what keeps a commitment clock from going live before Ops has signed it off.
 */
export const ActivateSlaDefinition = defineCommand({
  name: 'platform.ActivateSlaDefinition',
  input: z.object({
    definitionId: z.uuid(),
    signoffRef: z.string().min(3).max(120).nullable().default(null),
    reason: reasonText,
    idempotencyKey: z.uuid().optional(),
  }),
  output: z.object({ clockCode: z.string(), versionNo: z.number().int(), supersededVersionNo: z.number().int().nullable() }),
  consequential: false,
  errors: errorsOf('signoffRequired', 'notFound', 'conflict'),
  authorize: (actor) => isStaffWith(actor, [...ROLES.dataOwner, ...ROLES.securityAdmin]) || isSystem(actor),
  handler: async (ctx, input) => {
    const definition = await definitionById(ctx.tx, input.definitionId);
    if (definition === null) return pfail('notFound', { definitionId: input.definitionId });
    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const activated = await activateDefinition(w, { definitionId: input.definitionId, signoffRef: input.signoffRef });
        if (!activated.ok) return activated;
        await ctx.recordAudit({
          action: 'config_change',
          objectType: 'sla_definition',
          objectId: input.definitionId,
          details: { clock_code: activated.value.clockCode, version_no: activated.value.versionNo, signoff_ref: input.signoffRef, reason: input.reason },
        });
        return ok(activated.value);
      }),
    );
  },
});

/**
 * UpsertCalendarHolidays (26 §5.1). A missing next-year holiday list makes every business-day clock in that year
 * fail closed (§4.5 step 2), so this is the command that keeps the promise computable.
 */
export const UpsertCalendarHolidays = defineCommand({
  name: 'platform.UpsertCalendarHolidays',
  input: z.object({
    calendarCode: z.string().min(2).max(20),
    year: z.number().int().min(2026).max(2100),
    source: z.string().min(3).max(200),
    dates: z.array(z.object({ holidayOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), name: z.string().min(1).max(120) })).min(1).max(60),
    idempotencyKey: z.uuid().optional(),
  }),
  output: z.object({ calendarCode: z.string(), year: z.number().int(), insertedCount: z.number().int() }),
  consequential: false,
  errors: errorsOf('notFound', 'valueInvalid'),
  authorize: (actor) => isStaffWith(actor, ROLES.dataOwner) || isSystem(actor),
  handler: async (ctx, input) => {
    const calendar = await getCalendar(ctx.tx, input.calendarCode);
    if (calendar === null) return pfail('notFound', { calendarCode: input.calendarCode });
    const wrongYear = input.dates.find((d) => !d.holidayOn.startsWith(String(input.year)));
    if (wrongYear !== undefined) return pfail('valueInvalid', { holidayOn: wrongYear.holidayOn, year: input.year });
    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const insertedCount = await upsertHolidays(w, { calendarId: calendar.calendarId, dates: input.dates, source: input.source });
        await ctx.recordAudit({
          action: 'config_change',
          objectType: 'business_calendar',
          objectId: calendar.calendarId,
          details: { calendar_code: input.calendarCode, year: input.year, inserted_count: insertedCount, source: input.source },
        });
        return ok({ calendarCode: input.calendarCode, year: input.year, insertedCount });
      }),
    );
  },
});

/**
 * ExplainBreach (26 §5.1, §4.5 step 6, C6). The outcome stays `missed` — a breach is never silenced, only
 * explained — and the note is linted so the Ledger footnote can carry no personal data.
 */
export const ExplainBreach = defineCommand({
  name: 'platform.ExplainBreach',
  input: z.object({
    clockId: z.uuid(),
    reasonCode: z.string().regex(/^[a-z][a-z0-9_]{2,60}$/),
    note: z.string().max(500).nullable().default(null),
    idempotencyKey: z.uuid().optional(),
  }),
  output: z.object({ clockId: z.uuid(), outcome: z.enum(['met', 'missed']).nullable() }),
  consequential: false,
  errors: errorsOf('notBreached', 'noteContainsPersonalData', 'notFound'),
  authorize: (actor) => isStaffWith(actor, ['qa_lead', 'appeals_lead', 'finance_approver', 'ts_lead', 'delivery_lead', 'welfare_lead', 'vetting_reviewer', 'data_owner', 'security_admin']),
  handler: async (ctx, input) => {
    const clock = await clockById(ctx.tx, input.clockId);
    if (clock === null) return pfail('notFound', { clockId: input.clockId });
    if (clock.breachedAt === null) return pfail('notBreached', { clockId: input.clockId, status: clock.status });
    if (input.note !== null) {
      const lint = lintPublicNote(input.note);
      if (!lint.ok) return pfail('noteContainsPersonalData', { findings: lint.findings });
    }
    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const explained = await explainBreach(w, {
          clockId: input.clockId,
          reasonCode: input.reasonCode,
          note: input.note,
          actorKind: 'staff',
          actorId: ctx.actor.userId,
          correlationId: ctx.actor.correlationId,
        });
        if (!explained.ok) return explained;
        await ctx.recordAudit({
          action: 'edit',
          objectType: 'sla_clock',
          objectId: input.clockId,
          ...(clock.labOrgId !== null ? { labOrgId: clock.labOrgId, clientVisibility: 'visible' as const } : {}),
          details: { clock_code: clock.clockCode, reason_code: input.reasonCode, has_note: input.note !== null },
        });
        return ok({ clockId: input.clockId, outcome: clock.outcome });
      }),
    );
  },
});

/** SweepClocks (26 §5.1, §4.5 step 4): the every-five-minutes commitment-critical sweep. */
export const SweepClocks = defineCommand({
  name: 'platform.SweepClocks',
  input: z.object({}),
  output: z.object({ eventCount: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, 'platform.sweep_clocks'),
  handler: async (ctx) => {
    const swept = await sweepClocks(ctx.tx, ctx.actor.correlationId);
    if (!swept.ok) return swept;
    return ok({ eventCount: swept.value });
  },
});

/**
 * CheckCalendarCoverage (26 §7 `platform.check_calendar_coverage`): on 1 November, lists active calendars with
 * no holidays for next year. Clocks in that year fail closed until they are filled, so this is the warning.
 */
export const CheckCalendarCoverage = defineCommand({
  name: 'platform.CheckCalendarCoverage',
  input: z.object({ year: z.number().int().min(2026).max(2100).optional() }),
  output: z.object({ year: z.number().int(), missing: z.array(z.string()) }),
  consequential: false,
  authorize: (actor) => isSystem(actor, 'platform.check_calendar_coverage'),
  handler: async (ctx, input) => {
    const year = input.year ?? new Date(Date.parse(ctx.now)).getUTCFullYear() + 1;
    const missing = await calendarsMissingYear(ctx.tx, year);
    return ok({ year, missing: missing.map((m) => m.code) });
  },
});
