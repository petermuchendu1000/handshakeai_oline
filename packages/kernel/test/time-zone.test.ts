import { describe, expect, it } from 'vitest';
import { actorContextSchema, isValidTimeZone, timeZoneOrUtc, timeZoneSchema } from '../src/index';

/**
 * A time zone validated only as a non-empty string is a value the type system accepts and `Intl` rejects:
 * `Intl.DateTimeFormat` throws `RangeError` rather than returning anything, so a stale zone took out a whole
 * server-rendered page for the one person who had it. These tests pin both halves of the answer — refuse
 * where a zone is chosen, coerce where it is inherited — because the difference decides whether a person
 * sees a date in the wrong zone or cannot load the page at all.
 */
const NEVER_EXISTED = 'Europe/Kyiv_Oblast';

describe('time zones', () => {
  it('is exactly the set Intl can resolve', () => {
    expect(isValidTimeZone('Europe/London')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone(NEVER_EXISTED)).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    // The shape that passed `z.string().min(1)` and threw at render time.
    expect(isValidTimeZone('Europe/London ')).toBe(false);
  });

  it('refuses a chosen zone it cannot resolve', () => {
    expect(timeZoneSchema.safeParse('Europe/London').success).toBe(true);
    expect(timeZoneSchema.safeParse(NEVER_EXISTED).success).toBe(false);
  });

  it('coerces an inherited zone to UTC rather than failing closed', () => {
    expect(timeZoneOrUtc('Europe/London')).toBe('Europe/London');
    expect(timeZoneOrUtc(NEVER_EXISTED)).toBe('UTC');
    expect(timeZoneOrUtc(null)).toBe('UTC');
    expect(timeZoneOrUtc(undefined)).toBe('UTC');
  });

  it('never lets an actor carry a zone a renderer cannot use', () => {
    const parsed = actorContextSchema.safeParse({
      kind: 'practitioner',
      userId: '00000000-0000-7000-8000-000000000001',
      practitionerId: '00000000-0000-7000-8000-000000000002',
      correlationId: '00000000-0000-7000-8000-000000000003',
      locale: 'en',
      timeZone: NEVER_EXISTED,
    });
    // Coerced, not refused: a zone that was valid when stored can be removed from IANA later, and locking
    // someone out of every page over a field that only decides how a date reads is the worse failure.
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.timeZone).toBe('UTC');
    expect(() => new Intl.DateTimeFormat('en', { timeZone: parsed.success ? parsed.data.timeZone : 'x' })).not.toThrow();
  });
});
