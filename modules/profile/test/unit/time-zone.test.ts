/**
 * Module 11 holds one site of each kind, and they get opposite rules on purpose (11 §2.2, §4.1; E-04, E-47).
 *
 * `SetAvailability` is a zone the practitioner **chose** on E-04 and can correct on the same screen, so an
 * unresolvable one is refused: `Intl.DateTimeFormat` **throws `RangeError`** rather than returning anything, and
 * coercing to UTC would silently move the working windows they had just drawn.
 *
 * `CreatePractitioner` is a zone **inherited** from `iam.user.created` — the browser's guess at sign-up, with
 * nobody on a screen to correct it. Refusing it would mean no practitioner record at all, so it becomes UTC.
 * That asymmetry is the whole point of there being two rules, and this file is where 11 pins it.
 */
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { CreatePractitioner } from '../../src/commands/practitioner';
import { SetAvailability } from '../../src/commands/work-and-availability';

const DEAD_ZONES = ['Europe/Kyiv_Oblast', 'Mars/Olympus_Mons', 'Atlantis'] as const;

function parse(schema: z.ZodType, value: Record<string, unknown>): { paths: string[]; data: Record<string, unknown> | null } {
  const parsed = schema.safeParse(value);
  return parsed.success
    ? { paths: [], data: parsed.data as Record<string, unknown> }
    : { paths: parsed.error.issues.map((i) => i.path.join('.')), data: null };
}

describe('profile time zones', () => {
  test('the rule both sites carried accepted zones Intl throws on', () => {
    for (const zone of DEAD_ZONES) {
      expect(z.string().min(1).max(64).safeParse(zone).success).toBe(true);
      expect(() => new Intl.DateTimeFormat('en', { timeZone: zone })).toThrow(RangeError);
      // `ck_availability__time_zone` is a length check, so the database stores it without complaint.
      expect(zone.length).toBeGreaterThanOrEqual(1);
      expect(zone.length).toBeLessThanOrEqual(64);
    }
  });

  test('SetAvailability refuses: the practitioner chose this zone and is still on the screen', () => {
    expect(parse(SetAvailability.input, { hoursBand: null, timeZone: 'Europe/London' }).paths).not.toContain('timeZone');
    for (const zone of DEAD_ZONES) expect(parse(SetAvailability.input, { hoursBand: null, timeZone: zone }).paths, zone).toContain('timeZone');
  });

  test('CreatePractitioner coerces: a browser guess must not stop a record existing', () => {
    const userId = '0192f2b0-0000-7000-8000-00000000b001';
    for (const zone of DEAD_ZONES) {
      const { paths, data } = parse(CreatePractitioner.input, { userId, timeZone: zone });
      expect(paths, zone).toEqual([]);
      expect(data?.timeZone, zone).toBe('UTC');
    }
    expect(parse(CreatePractitioner.input, { userId, timeZone: 'Europe/London' }).data?.timeZone).toBe('Europe/London');
    expect(parse(CreatePractitioner.input, { userId }).data?.timeZone).toBe('UTC');
  });

  test('whichever rule applies, nothing downstream can be handed a zone Intl throws on', () => {
    const userId = '0192f2b0-0000-7000-8000-00000000b001';
    for (const zone of DEAD_ZONES) {
      const created = parse(CreatePractitioner.input, { userId, timeZone: zone }).data?.timeZone as string;
      expect(() => new Intl.DateTimeFormat('en-CA', { timeZone: created, year: 'numeric' }).formatToParts(new Date())).not.toThrow();
      expect(parse(SetAvailability.input, { hoursBand: null, timeZone: zone }).data).toBeNull();
    }
  });
});
