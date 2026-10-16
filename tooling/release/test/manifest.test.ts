import { describe, expect, it } from 'vitest';
import { buildManifest, checkManifest, releaseOf, type ManifestFlag, type ManifestSchedule, type ReleaseManifest } from '../src/manifest.ts';

const SHA = 'a'.repeat(40);
const NOW = new Date('2026-10-16T00:00:00.000Z');

const schedule = (over: Partial<ManifestSchedule> = {}): ManifestSchedule => ({
  jobName: 'platform.sweep_clocks',
  cron: '*/5 * * * *',
  kind: 'short',
  maxRuntimeSeconds: 60,
  isCommitmentCritical: true,
  environmentScope: 'all',
  ownerModule: 'platform',
  ...over,
});

/** A kill switch with its safe state, as `defineFlags` requires one to have. */
const flag = (over: Partial<ManifestFlag> = {}): ManifestFlag => ({
  key: 'pay.payouts_enabled',
  kind: 'kill_switch',
  owner: 'pay',
  default: false,
  description: 'Send payout instructions to the rails.',
  safeState: false,
  ...over,
});

/** A flag with neither `safeState` nor `removeBy`, for the cases that are about one of those being absent. */
const bareFlag = (over: Partial<ManifestFlag> = {}): ManifestFlag => ({
  key: 'work.code_critic',
  kind: 'ops',
  owner: 'work',
  default: false,
  description: 'Optional automated checker on code briefs.',
  ...over,
});

const manifest = (over: Partial<ReleaseManifest> = {}): ReleaseManifest =>
  buildManifest({
    gitCommitSha: SHA,
    schedules: [schedule()],
    flags: [flag()],
    briefTypes: [{ code: 'pairwise', version: '1.0.0', major: 1, rendererKey: 'pairwise@1', validatorKey: 'pairwise@1' }],
    notificationTypes: [{ key: 'vetting.application_received', status: 'active', defaultChannels: ['in_app'], allowedChannels: ['in_app', 'email'], commitments: [] }],
    contactRoutes: [{ key: 'welfare_request', audience: 'practitioner', slaClockCode: null, defaultTeam: 'welfare' }],
    unbound: [],
    ...over,
  }) as ReleaseManifest;

const errors = (m: ReleaseManifest, now: Date = NOW): readonly string[] => checkManifest(m, now).errors;

describe('release manifest shape', () => {
  it('derives the release id as the short SHA of 33 §11.5', () => {
    expect(releaseOf(SHA)).toBe('aaaaaaa');
    expect(manifest().release).toHaveLength(7);
  });

  it('passes on a manifest whose parts all carry something', () => {
    expect(checkManifest(manifest(), NOW)).toEqual({ errors: [], warnings: [] });
  });

  it('sorts every part, so two builds of one SHA write the same bytes', () => {
    const a = buildManifest({
      gitCommitSha: SHA,
      schedules: [schedule({ jobName: 'work.open_brief', ownerModule: 'work' }), schedule()],
      flags: [bareFlag(), flag()],
      briefTypes: [],
      notificationTypes: [],
      contactRoutes: [],
      unbound: [],
    });
    expect(a.schedules.map((s) => s.jobName)).toEqual(['platform.sweep_clocks', 'work.open_brief']);
    expect(a.flags.map((f) => f.key)).toEqual(['pay.payouts_enabled', 'work.code_critic']);
  });

  it('carries no environment and no timestamp: one artefact is promoted to staging and production', () => {
    expect(Object.keys(manifest())).toEqual([
      'release', 'gitCommitSha', 'schedules', 'flags', 'briefTypes', 'notificationTypes', 'contactRoutes', 'unbound',
    ]);
  });
});

describe('release manifest identity', () => {
  it('requires a 40-hex commit SHA (content.SyncContentRelease.input.gitCommitSha)', () => {
    expect(errors({ ...manifest(), gitCommitSha: 'abc', release: 'abc' }).join(' ')).toContain('40 lower-case hex');
  });

  it('requires the release to be the first 7 characters of the commit SHA', () => {
    expect(errors({ ...manifest(), release: 'bbbbbbb' }).join(' ')).toContain('first 7 characters');
  });
});

describe('release manifest schedules', () => {
  it('rejects a job name that is not <schema>.<job_snake>', () => {
    expect(errors(manifest({ schedules: [schedule({ jobName: 'platform.sweepClocks2' })] })).join(' ')).toContain('is not <schema>.<job_snake>');
  });

  it('rejects maxRuntimeSeconds outside the command range 1..3600', () => {
    expect(errors(manifest({ schedules: [schedule({ maxRuntimeSeconds: 7200 })] })).join(' ')).toContain('1..3600');
  });

  it('rejects an owner module that is not the schema in the job name', () => {
    expect(errors(manifest({ schedules: [schedule({ ownerModule: 'work' })] })).join(' ')).toContain('owned by work');
  });

  it('rejects the same job declared twice', () => {
    expect(errors(manifest({ schedules: [schedule(), schedule()] })).join(' ')).toContain('platform.sweep_clocks twice');
  });

  it('rejects a cron too short to be an expression', () => {
    expect(errors(manifest({ schedules: [schedule({ cron: '* *' })] })).join(' ')).toContain('9 to 120 characters');
  });
});

describe('release manifest flags (33 §12.1)', () => {
  it('rejects a kill switch with no safe state', () => {
    expect(errors(manifest({ flags: [bareFlag({ kind: 'kill_switch' })] })).join(' ')).toContain('needs safeState');
  });

  it('rejects a release flag with no removeBy', () => {
    expect(errors(manifest({ flags: [bareFlag({ kind: 'release' })] })).join(' ')).toContain('needs removeBy');
  });

  it('fails a release flag past its removeBy and warns inside the 14-day window', () => {
    const expired = manifest({ flags: [bareFlag({ kind: 'release', removeBy: '2026-10-01' })] });
    expect(errors(expired).join(' ')).toContain('past its removeBy');
    const soon = manifest({ flags: [bareFlag({ kind: 'release', removeBy: '2026-10-25' })] });
    const check = checkManifest(soon, NOW);
    expect(check.errors).toEqual([]);
    expect(check.warnings.join(' ')).toContain('9 days left');
  });

  it('refuses an experiment owned by pay or standing (33 §12.1 rule 2)', () => {
    expect(errors(manifest({ flags: [bareFlag({ key: 'pay.rate_test', owner: 'pay', kind: 'experiment' })] })).join(' ')).toContain('no experiments on pay');
  });

  it('refuses a flag owned by a schema other than the one in its key', () => {
    expect(errors(manifest({ flags: [flag({ key: 'work.paste_event_logging', owner: 'pay' })] })).join(' ')).toContain('owned by the schema in its key');
  });
});

describe('release manifest catalogues', () => {
  it('fails an empty part rather than reporting applied over nothing', () => {
    expect(errors(manifest({ schedules: [] })).join(' ')).toContain('schedules is empty');
    expect(errors(manifest({ flags: [] })).join(' ')).toContain('flags is empty');
    expect(errors(manifest({ briefTypes: [] })).join(' ')).toContain('briefTypes is empty');
    expect(errors(manifest({ notificationTypes: [] })).join(' ')).toContain('notificationTypes is empty');
    expect(errors(manifest({ contactRoutes: [] })).join(' ')).toContain('contactRoutes is empty');
  });

  it('rejects one plugin version declared twice', () => {
    const type = { code: 'pairwise', version: '1.0.0', major: 1, rendererKey: 'pairwise@1', validatorKey: 'pairwise@1' };
    expect(errors(manifest({ briefTypes: [type, type] })).join(' ')).toContain('pairwise@1.0.0 twice');
  });

  it('rejects a notification type that defaults to a channel it does not allow', () => {
    const row = { key: 'pay.paid', status: 'active', defaultChannels: ['sms'], allowedChannels: ['in_app'], commitments: [] };
    expect(errors(manifest({ notificationTypes: [row] })).join(' ')).toContain('channels it does not allow');
  });

  it('accepts a contact route with no clock code: the clock definition is checked against production', () => {
    expect(errors(manifest({ contactRoutes: [{ key: 'welfare_request', audience: 'practitioner', slaClockCode: null, defaultTeam: 'welfare' }] }))).toEqual([]);
  });

  it('requires an unbound catalogue to name its catalogue, command and reason', () => {
    expect(errors(manifest({ unbound: [{ catalogue: 'x', command: '', reason: 'y' }] })).join(' ')).toContain('must name the catalogue');
  });
});
