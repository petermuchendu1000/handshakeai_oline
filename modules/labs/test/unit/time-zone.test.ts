/**
 * The defect these pin (13 §5.1.1, §5.1.2): a time zone validated only as a non-empty string — or only by
 * shape — is a value the type system accepts and `Intl` rejects. `Intl.DateTimeFormat` **throws `RangeError`**
 * rather than returning anything, so one unresolvable zone takes out a whole server-rendered page for the
 * single person who holds it. In labs it is worse than a misread date: the project calendar is what closing
 * dates, C2 notice arithmetic (`civilDateIn`) and `now() at time zone time_zone` in `engagements-repo` are all
 * counted in.
 *
 * Every zone below is exercised against `Intl`, never reasoned about. `Europe/Kyiv_Oblast` is a plausible
 * rename that never existed; `Mars/Olympus_Mons` and `Atlantis` are not places. All three passed the regex
 * `src/domain/enums.ts` used to carry — which is still the shape `ck_projects__time_zone` and
 * `ck_engagements__time_zone` check — which is why the regex only *looked* like validation.
 */
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { ConvertLead } from '../../src/commands/convert-lead';
import { CreateProject } from '../../src/commands/create-project';
import { CreateProjectScope } from '../../src/commands/create-project-scope';
import { DefineEngagement } from '../../src/commands/define-engagement';
import { timeZoneSchema } from '../../src/domain/enums';

/** Shape-valid, `Intl`-invalid. */
const DEAD_ZONES = ['Europe/Kyiv_Oblast', 'Mars/Olympus_Mons', 'Atlantis'] as const;
/** The rule this module used to carry, and the one both check constraints still spell. */
const REPLACED_REGEX = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/;

/** Which fields a command's input objects to — the rest of the object may be missing; only `timeZone` is read. */
function issuePaths(schema: z.ZodType, timeZone: string): string[] {
  const parsed = schema.safeParse({ timeZone });
  return parsed.success ? [] : parsed.error.issues.map((i) => i.path.join('.'));
}

describe('labs time zones', () => {
  test('the rules these sites used to carry accepted zones Intl throws on', () => {
    for (const zone of DEAD_ZONES) {
      // What the sites had before: a length check, and a regex that looked like validation.
      expect(z.string().min(1).max(64).safeParse(zone).success).toBe(true);
      expect(REPLACED_REGEX.test(zone)).toBe(true);
      // What the renderer and every date calculation actually do with it.
      expect(() => new Intl.DateTimeFormat('en', { timeZone: zone })).toThrow(RangeError);
    }
  });

  test('the kernel rule is strictly narrower than the regex, so no migration is owed', () => {
    // Nothing depended on the regex accepting what `Intl` does not: every zone `Intl` resolves still satisfies
    // `ck_projects__time_zone` and `ck_engagements__time_zone`, so no stored or storable value is lost.
    for (const zone of Intl.supportedValuesOf('timeZone')) {
      expect(REPLACED_REGEX.test(zone)).toBe(true);
      expect(zone.length).toBeLessThanOrEqual(64);
    }
    for (const zone of DEAD_ZONES) expect(timeZoneSchema.safeParse(zone).success).toBe(false);
    expect(timeZoneSchema.safeParse('Europe/London').success).toBe(true);
  });

  test('every chosen calendar refuses a zone Intl cannot resolve, at the point someone can fix it', () => {
    for (const command of [CreateProject, CreateProjectScope, ConvertLead, DefineEngagement]) {
      expect(issuePaths(command.input, 'Europe/London'), command.name).not.toContain('timeZone');
      for (const zone of DEAD_ZONES) expect(issuePaths(command.input, zone), `${command.name} ${zone}`).toContain('timeZone');
    }
  });

  test('an absent zone still falls back to the default the command declares', () => {
    // The defaults are real zones, and a default must not become a way past the check.
    expect(CreateProjectScope.input.safeParse({ projectName: 'P' })).toMatchObject({ success: true, data: { timeZone: 'UTC' } });
    expect(issuePaths(CreateProjectScope.input, 'Atlantis')).toContain('timeZone');
  });
});

/**
 * The counterfactual, run rather than argued: rebuild `CreateProject` against the regex this module used to
 * export and watch it accept all three dead zones. `vi.doMock` swaps the module in-process, so nothing in the
 * working tree changes and the real schema above is still the one under test.
 */
describe('what the regex let through', () => {
  test('CreateProject built on the old enums accepted every zone Intl throws on', async () => {
    const { vi } = await import('vitest');
    vi.resetModules();
    const actual = await vi.importActual('../../src/domain/enums');
    vi.doMock('../../src/domain/enums', () => ({ ...actual, timeZoneSchema: z.string().regex(REPLACED_REGEX).max(64) }));
    try {
      const { CreateProject: WithRegex } = await import('../../src/commands/create-project');
      for (const zone of DEAD_ZONES) {
        expect(issuePaths(WithRegex.input, zone), zone).not.toContain('timeZone'); // the defect
        expect(issuePaths(CreateProject.input, zone), zone).toContain('timeZone'); // the fix
      }
    } finally {
      vi.doUnmock('../../src/domain/enums');
      vi.resetModules();
    }
  });
});
