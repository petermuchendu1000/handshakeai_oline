/**
 * Time zones in query **outputs** (33 §2.4 step 1): 14's placement and ending-notice answers, and 26's business
 * calendar, `ComputeDueAt` and `PreviewDueAt`. A bare `z.string()` here let a zone `Intl` cannot resolve cross a
 * module boundary unnoticed, and the reader is the one that calls `Intl.DateTimeFormat`, which **throws
 * `RangeError`** rather than returning anything.
 *
 * These outputs coerce rather than refuse, and the registry is why: `executeQuery`
 * (`packages/kernel/src/query.ts`) runs `descriptor.output.safeParse(result.value)` and returns `output.data`,
 * so a transform in an output actually reaches the caller — and a refusal becomes `outputInvalid`, failing the
 * whole query for a reader that did not write the row and cannot fix it. The owning module refuses at the write
 * (`labs.DefineEngagement`, `support.SetAccountTeamMember`, `profile.SetAvailability`); an answer that only
 * describes what is stored coerces. These tests pin both halves.
 */
import { executeQuery, ok, type QueryContext } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { ComputeDueAt, GetReferenceData, PreviewDueAt } from '../src/platform/index';
import { GetEndingNotice, GetOnboarding, GetPlacementTerms, GetWindDownPlan } from '../src/staffing/index';

const DEAD_ZONES = ['Europe/Kyiv_Oblast', 'Mars/Olympus_Mons', 'Atlantis'] as const;

/** Every output path in these two files that carries a time zone, with a reader for it. */
const SITES = [
  { name: 'platform.GetReferenceData.calendars[0]', schema: GetReferenceData.output.shape.calendars.element.shape.timeZone },
  { name: 'platform.ComputeDueAt', schema: ComputeDueAt.output.shape.timeZone },
  { name: 'platform.PreviewDueAt', schema: PreviewDueAt.output.shape.timeZone },
  { name: 'staffing.GetOnboarding', schema: GetOnboarding.output.shape.timeZone },
  { name: 'staffing.GetPlacementTerms', schema: GetPlacementTerms.output.shape.timeZone },
  { name: 'staffing.GetEndingNotice', schema: GetEndingNotice.output.shape.timeZone },
  { name: 'staffing.GetWindDownPlan.livePlacements[0]', schema: GetWindDownPlan.output.shape.livePlacements.element.shape.timeZone },
] as const;

describe('time zones in query outputs', () => {
  test('a bare z.string() passed every zone Intl throws on', () => {
    for (const zone of DEAD_ZONES) {
      expect(z.string().safeParse(zone).success).toBe(true);
      expect(() => new Intl.DateTimeFormat('en', { timeZone: zone })).toThrow(RangeError);
    }
  });

  test('every output time zone coerces, so no reader can be handed a RangeError', () => {
    for (const { name, schema } of SITES) {
      expect(schema.parse('Europe/London'), name).toBe('Europe/London');
      for (const zone of DEAD_ZONES) {
        expect(schema.parse(zone), `${name} ${zone}`).toBe('UTC');
        expect(() => new Intl.DateTimeFormat('en', { timeZone: schema.parse(zone) }), name).not.toThrow();
      }
    }
  });

  test('the registry hands the coerced value to the caller, not the stored one', async () => {
    // The fact the decision rests on: `executeQuery` returns `output.data`, so the transform is not cosmetic.
    const answered = await executeQuery(
      { descriptor: ComputeDueAt, handler: () => Promise.resolve(ok({ dueAt: '2026-10-16T09:12:03.120Z', calendarCode: 'GB', calendarId: '0192f2b0-0000-7000-8000-00000000c001', timeZone: 'Atlantis' })) },
      {} as QueryContext,
      { calendarCode: 'GB', from: '2026-10-12T09:00:00.000Z', amount: 2, unit: 'business_days' },
    );
    expect(answered.ok && answered.value.timeZone).toBe('UTC');
  });
});
