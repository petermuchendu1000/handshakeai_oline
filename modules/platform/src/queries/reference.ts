/**
 * Reference data, business-calendar arithmetic and the clock catalogue as queries (26 §5.2). These are the
 * readers other modules were missing: `ComputeDueAt` and `BusinessDaysBetween` give every module one
 * holiday-aware business-day calculation, and `PreviewDueAt` gives a page a promised date before a clock exists.
 */
import {
  BusinessDaysBetween,
  ComputeDueAt,
  GetClock,
  GetReferenceData,
  GetSlaDefinition,
  IsUnderLegalHold,
  ListAtRiskClocks,
  ListClocksForSubject,
  ListSlaDefinitions,
  PreviewDueAt,
} from '@pantheons/contracts/platform';
import { defineQuery, fail, isStaff, ok, type Instant } from '@pantheons/kernel';
import { businessDaysBetween, computeDueAt, getCalendar, listCalendars, CONTRACTING_ENTITY_CALENDAR_CODE } from '../infra/calendars';
import { activeDefinition, atRiskClocks, clockById, clockHistory, clocksForSubject, listDefinitions, previewDueAt } from '../infra/clocks';
import { sql } from '../infra/db';
import { isUnderLegalHold } from '../infra/retention';

export const getReferenceData = defineQuery(GetReferenceData, {
  handler: async (ctx, input) => {
    const want = new Set(input.include ?? ['countries', 'currencies', 'languages', 'calendars']);
    const countries = want.has('countries')
      ? await sql(ctx.tx)<{ code: string; name: string; region_group: string | null; default_calendar_code: string | null }[]>`
          select c.code, c.name, c.region_group,
                 (select b.code from platform.business_calendars b where b.id = c.default_calendar_id) as default_calendar_code
            from platform.countries c order by c.name`
      : [];
    const currencies = want.has('currencies')
      ? await sql(ctx.tx)<{ code: string; name: string; minor_units: number }[]>`
          select code, name, minor_units from platform.currencies where is_active order by code`
      : [];
    const languages = want.has('languages')
      ? await sql(ctx.tx)<{ code: string; name: string; native_name: string; is_ui_locale: boolean }[]>`
          select code, name, native_name, is_ui_locale from platform.languages order by code`
      : [];
    const calendars = want.has('calendars') ? await listCalendars(ctx.tx) : [];
    return ok({
      countries: countries.map((c) => ({ code: c.code, name: c.name, regionGroup: c.region_group, defaultCalendarCode: c.default_calendar_code })),
      currencies: currencies.map((c) => ({ code: c.code, name: c.name, minorUnits: c.minor_units })),
      languages: languages.map((l) => ({ code: l.code, name: l.name, nativeName: l.native_name, isUiLocale: l.is_ui_locale })),
      calendars,
    });
  },
});

export const computeDueAtQuery = defineQuery(ComputeDueAt, {
  handler: async (ctx, input) => {
    const computed = await computeDueAt(ctx.tx, { calendarCode: input.calendarCode, from: input.from, amount: input.amount, unit: input.unit });
    if (!computed.ok) return computed;
    return ok({ dueAt: computed.value.dueAt, calendarCode: computed.value.calendarCode, calendarId: computed.value.calendarId, timeZone: computed.value.timeZone });
  },
});

export const businessDaysBetweenQuery = defineQuery(BusinessDaysBetween, {
  handler: async (ctx, input) => {
    const days = await businessDaysBetween(ctx.tx, input);
    if (!days.ok) return days;
    return ok({ businessDays: days.value });
  },
});

/**
 * PreviewDueAt (35 R-137): the same business calendar the clock would use, resolved from the definition and its
 * target parameter. A missing definition or parameter fails closed, so a page never promises a date the clock
 * could not keep.
 */
export const previewDueAtQuery = defineQuery(PreviewDueAt, {
  handler: async (ctx, input) => {
    const definition = await activeDefinition(ctx.tx, input.clockCode);
    if (definition === null) return fail({ code: 'PLATFORM.DEFINITION_MISSING', category: 'precondition', details: { clockCode: input.clockCode } });
    const at = (input.at ?? ctx.now) as Instant;
    const resolved = await ctx.getParameter<unknown>(definition.targetParameterKey, at);
    if (!resolved.ok) return resolved;
    const target = resolved.value.value;
    if (typeof target !== 'number' || !Number.isInteger(target)) {
      return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key: definition.targetParameterKey, reason: 'not_an_integer' } });
    }
    // `jurisdiction` picks the country's default calendar; otherwise the definition's fixed calendar, otherwise
    // the contracting entity's (00 §7.2).
    let calendarCode = CONTRACTING_ENTITY_CALENDAR_CODE;
    let calendarId: string | null = definition.fixedCalendarId;
    if (input.jurisdiction !== undefined) {
      const rows = await sql(ctx.tx)<{ code: string; id: string }[]>`
        select b.code, b.id from platform.countries c join platform.business_calendars b on b.id = c.default_calendar_id
         where c.code = ${input.jurisdiction.toUpperCase()}`;
      if (rows[0]) {
        calendarCode = rows[0].code;
        calendarId = rows[0].id;
      }
    }
    if (calendarId === null) {
      const calendar = await getCalendar(ctx.tx, calendarCode);
      if (calendar === null) return fail({ code: 'PLATFORM.CALENDAR_INCOMPLETE', category: 'precondition', details: { calendarCode } });
      calendarId = calendar.calendarId;
    }
    const calendar = await getCalendar(ctx.tx, calendarCode);
    const due = await previewDueAt(ctx.tx, { clockCode: input.clockCode, at, targetValue: target, calendarId });
    if (!due.ok) return due;
    return ok({
      clockCode: input.clockCode,
      dueAt: due.value,
      targetValue: target,
      targetUnit: definition.unit,
      calendarCode,
      timeZone: calendar?.timeZone ?? 'UTC',
    });
  },
});

export const getSlaDefinition = defineQuery(GetSlaDefinition, {
  handler: async (ctx, input) => {
    const definition = await activeDefinition(ctx.tx, input.clockCode);
    if (definition === null) return ok(null);
    return ok({
      clockCode: definition.clockCode,
      versionNo: definition.versionNo,
      status: definition.status,
      name: definition.name,
      startsOn: definition.startsOn,
      stopsOn: definition.stopsOn,
      unit: definition.unit,
      targetParameterKey: definition.targetParameterKey,
      atRiskFractionBps: definition.atRiskFractionBps,
      allowedPauseReasons: definition.allowedPauseReasons,
      allowedExtensionReasons: definition.allowedExtensionReasons,
      commitmentIds: definition.commitmentIds,
      ownerModule: definition.ownerModule,
      practitionerPageId: definition.practitionerPageId,
      ledgerMetricKey: definition.ledgerMetricKey,
      signoffRef: definition.signoffRef,
    });
  },
});

export const listSlaDefinitions = defineQuery(ListSlaDefinitions, {
  handler: async (ctx, input) => {
    const rows = await listDefinitions(ctx.tx, input.status ?? null);
    return ok(rows.map((d) => ({
      definitionId: d.definitionId,
      clockCode: d.clockCode,
      versionNo: d.versionNo,
      status: d.status,
      name: d.name,
      unit: d.unit,
      targetParameterKey: d.targetParameterKey,
      commitmentIds: d.commitmentIds,
      ownerModule: d.ownerModule,
      signoffRef: d.signoffRef,
    })));
  },
});

export const getClock = defineQuery(GetClock, {
  handler: async (ctx, input) => {
    const clock = await clockById(ctx.tx, input.clockId);
    if (clock === null) return ok(null);
    const history = await clockHistory(ctx.tx, input.clockId);
    const { clockId, labOrgId: _labOrgId, subjectPractitionerId: _subjectPractitionerId, ...rest } = clock;
    return ok({ clockId, ...rest, history });
  },
});

export const listClocksForSubject = defineQuery(ListClocksForSubject, {
  handler: async (ctx, input) => {
    const clocks = await clocksForSubject(ctx.tx, { subjectType: input.subjectType, subjectId: input.subjectId, ...(input.clockCode !== undefined ? { clockCode: input.clockCode } : {}) });
    return ok(clocks.map(({ labOrgId: _l, subjectPractitionerId: _s, ...rest }) => rest));
  },
});

export const listAtRiskClocks = defineQuery(ListAtRiskClocks, {
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    const clocks = await atRiskClocks(ctx.tx, { ownerModule: input.ownerModule ?? null, limit: input.limit });
    return ok(clocks);
  },
});

/** `IsUnderLegalHold` (35 R-122): system and staff only, and never the matter reference. */
export const isUnderLegalHoldQuery = defineQuery(IsUnderLegalHold, {
  authorize: (actor) => actor.kind === 'system' || isStaff(actor),
  handler: async (ctx, input) =>
    ok({ isHeld: await isUnderLegalHold(ctx.tx, { scopeType: input.scopeType, scopeId: input.scopeId ?? null, categoryCode: input.categoryCode ?? null }) }),
});
