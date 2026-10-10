/**
 * Integration round 4 ruling (docs/architecture/_integration_notes.md): a protective lock never creates a
 * restriction. This app-level test proves no ops lock path can call 18's `ImposeRestriction`, and that the one ops
 * call site into the kernel restriction command (`imposeRestriction` in infra/kernel.ts, used only by
 * ApproveRestriction) refuses any kind but `interim`/`final`, so the `protective` kind stays reserved and unused.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { mayApplyLock, RESTRICTION_KINDS_OPS_MAY_IMPOSE } from '../../src/domain/locks';
import { imposeRestriction } from '../../src/infra/kernel';
import type { ActorContext, DbTransaction } from '@pantheons/kernel';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
const read = (p: string) => readFileSync(join(srcDir, p), 'utf8');

const staff = (roles: string[]): ActorContext => ({ kind: 'staff', userId: 'u1', staffRoles: roles, sessionId: 's', aal: 'aal2', correlationId: 'c', locale: 'en', timeZone: 'UTC' });
const practitioner = (pid: string): ActorContext => ({ kind: 'practitioner', userId: 'u2', practitionerId: pid, sessionId: 's', aal: 'aal1', correlationId: 'c', locale: 'en', timeZone: 'UTC' });
const system: ActorContext = { kind: 'system', userId: null, job: 'ops.on_work_session_closed', correlationId: 'c', locale: 'en', timeZone: 'UTC' };

describe('ops.c4.no_automated_lock (OTS-2, AP4)', () => {
  test('a system or anonymous actor can never apply a lock', () => {
    expect(mayApplyLock(system, 'self_report', null, 'p1')).toMatchObject({ ok: false, error: 'automatedLockForbidden' });
    expect(mayApplyLock({ ...system, kind: 'anonymous' }, 'staff_confirmed_takeover', null, 'p1')).toMatchObject({ ok: false, error: 'automatedLockForbidden' });
  });
  test('self_report is only the practitioner acting on their own account; takeover is only T&S staff', () => {
    expect(mayApplyLock(practitioner('p1'), 'self_report', 'p1', 'p1')).toEqual({ ok: true });
    expect(mayApplyLock(practitioner('p1'), 'self_report', 'p1', 'p2')).toMatchObject({ ok: false });
    expect(mayApplyLock(staff(['ts_investigator']), 'staff_confirmed_takeover', null, 'p1')).toEqual({ ok: true });
    expect(mayApplyLock(staff(['welfare_lead']), 'staff_confirmed_takeover', null, 'p1')).toMatchObject({ ok: false });
    expect(mayApplyLock(staff(['ts_investigator']), 'self_report', null, 'p1')).toMatchObject({ ok: false });
  });
});

describe('integration round 4: a lock never imposes a restriction', () => {
  test('no lock command source references ImposeRestriction or a restriction kind', () => {
    // Strip line and block comments: the file's own explanation names ImposeRestriction, but no code calls it.
    const code = read('commands/locks.ts').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/imposeRestriction\s*\(/);
    expect(code).not.toMatch(/impose_restriction|OpenAccountReview|open_account_review/);
    expect(code).not.toMatch(/from '\.\.\/infra\/kernel'[\s\S]*imposeRestriction/);
  });

  test('the only ops caller of the kernel restriction command is ApproveRestriction', () => {
    const files = ['commands/cases.ts', 'commands/fraud.ts', 'commands/protected.ts', 'commands/welfare.ts', 'commands/signals.ts', 'commands/queues.ts', 'commands/register.ts', 'commands/jobs.ts', 'commands/consumers.ts'];
    for (const f of files) expect(read(f), `${f} must not impose a restriction`).not.toMatch(/imposeRestriction\(/);
    expect(read('commands/proposals.ts')).toMatch(/imposeRestriction\(/);
  });

  test('imposeRestriction refuses any kind but interim and final (the protective kind stays reserved)', async () => {
    const stub = {} as DbTransaction;
    await expect(
      imposeRestriction(stub, { commandExecutionId: 'x', accountReviewId: 'r', scope: 'account', engagementId: null, kind: 'protective' as never, reviewOn: '2026-01-01', reasonCode: 'RESTRICT/payment_fraud', reasoning: 'x', leastRestrictiveNote: null, evidence: [], secondApproverUserId: 'u', secondApproverRole: null, snapshot: { templateVersionId: 't', channel: 'email', text: 'x' }, commitments: ['C4'], actor: staff(['ts_lead']), actorRole: 'ts_lead' }),
    ).rejects.toThrow(/integration round 4/);
    expect([...RESTRICTION_KINDS_OPS_MAY_IMPOSE]).toEqual(['interim', 'final']);
  });
});
