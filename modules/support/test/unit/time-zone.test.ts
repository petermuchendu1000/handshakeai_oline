/**
 * Account-team working hours (24 §3.5, L-25). The zone is **chosen**: a staff member sets it on a named
 * member's hours, a lab reads `hours` and `timeZone` on the account-team card, and `availableNow` is computed
 * in it. A zone validated only as a non-empty string is a value the type system accepts and `Intl` rejects —
 * `Intl.DateTimeFormat` **throws `RangeError`** rather than returning anything — so it is refused at the point
 * the person who typed it can still correct it. Coercing to UTC would quietly move a liaison's working day.
 */
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { SetAccountTeamMember, UpdateMemberHours } from '../../src/commands/teams';

const DEAD_ZONES = ['Europe/Kyiv_Oblast', 'Mars/Olympus_Mons', 'Atlantis'] as const;
/** `ck_account_team_members__time_zone` checks shape only, which is how all three reach a renderer. */
const SQL_SHAPE_CHECK = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/;

function issuePaths(schema: z.ZodType, value: Record<string, unknown>): string[] {
  const parsed = schema.safeParse(value);
  return parsed.success ? [] : parsed.error.issues.map((i) => i.path.join('.'));
}

describe('account-team working hours time zone', () => {
  test('the bare rule accepted, the database check accepted, Intl threw', () => {
    for (const zone of DEAD_ZONES) {
      expect(z.string().safeParse(zone).success).toBe(true);
      expect(SQL_SHAPE_CHECK.test(zone)).toBe(true);
      expect(() => new Intl.DateTimeFormat('en', { timeZone: zone })).toThrow(RangeError);
    }
  });

  test('SetAccountTeamMember refuses a zone it cannot show hours in', () => {
    expect(issuePaths(SetAccountTeamMember.input, { timeZone: 'Europe/London' })).not.toContain('timeZone');
    for (const zone of DEAD_ZONES) expect(issuePaths(SetAccountTeamMember.input, { timeZone: zone }), zone).toContain('timeZone');
    // An absent field still gets the declared default, which is itself a zone `Intl` resolves.
    expect(issuePaths(SetAccountTeamMember.input, {})).not.toContain('timeZone');
    expect(() => new Intl.DateTimeFormat('en', { timeZone: 'Europe/London' })).not.toThrow();
  });

  test('UpdateMemberHours tells an absent zone apart from an unresolvable one', () => {
    // `updateMember` coalesces: absent means "leave the stored hours alone", which must stay possible.
    expect(issuePaths(UpdateMemberHours.input, { memberId: '0192f2b0-0000-7000-8000-00000000d001' })).toEqual([]);
    for (const zone of DEAD_ZONES) {
      expect(issuePaths(UpdateMemberHours.input, { memberId: '0192f2b0-0000-7000-8000-00000000d001', timeZone: zone }), zone).toEqual(['timeZone']);
    }
  });
});
