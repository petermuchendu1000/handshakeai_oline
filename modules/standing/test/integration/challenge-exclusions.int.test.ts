/**
 * `challenge` as a conflict-exclusion case type (18 §4.4; 16 §4.2). Before this, `standing.conflict_exclusions`
 * admitted only 18's own case types, so a challenge could record none and 16 fell back to referral links alone — a
 * declared conflict never reached a challenge assignment. The controls here are: the rows are accepted and read
 * back through `GetConflictExclusions`, declared conflicts become exclusions, and 10 being unavailable fails the
 * computation closed instead of answering "no conflicts".
 */
import { GetConflictExclusions } from '@pantheons/contracts/standing';
import { defineQuery, ok } from '@pantheons/kernel';
import { afterAll, describe, expect, test } from 'vitest';
import { ComputeConflictExclusions, COMPUTE_EXCLUSIONS_JOB } from '../../src/commands/compute-conflict-exclusions';
import { ListDeclaredConflicts } from '../../src/queries/upstream';
import { makePractitioner, makeStaff } from './fixtures';
import { closeDb, registerTestQuery, withRollback } from './harness';
import { systemActor } from '@pantheons/kernel';

afterAll(async () => closeDb());

const system = () => systemActor(COMPUTE_EXCLUSIONS_JOB, crypto.randomUUID());

/**
 * 10's declared conflicts, faked once (the harness registry keeps the first registration per name) and steered per
 * test through this mutable state.
 */
const iam: { userIds: string[]; available: boolean } = { userIds: [], available: true };
registerTestQuery(
  defineQuery(ListDeclaredConflicts, {
    authorize: () => true,
    handler: async () =>
      iam.available
        ? ok(iam.userIds.map((userId, i) => ({
            declarationId: `00000000-0000-7000-8000-0000000000${String(i).padStart(2, '0')}`,
            userId,
            kind: 'personal' as const,
            subjectType: 'practitioner' as const,
            subjectUserId: null,
            subjectPractitionerId: null,
            subjectLabOrgId: null,
            declaredAt: new Date(0).toISOString(),
          })))
        : ({ ok: false, error: { code: 'IAM.QUERY_NOT_REGISTERED', category: 'dependency' } } as never),
  }) as never,
);

function declaredConflicts(userIds: readonly string[], available = true): void {
  iam.userIds = [...userIds];
  iam.available = available;
}

describe('standing.conflict_exclusions: case type challenge (16 §4.2)', () => {
  test('a declared conflict and the author become exclusions of a challenge', async () => {
    await withRollback(async (h) => {
      const author = await makePractitioner(h);
      const conflicted = await makePractitioner(h);
      declaredConflicts([conflicted.userId]);
      const challengeId = crypto.randomUUID();
      const computed = await h.command(ComputeConflictExclusions, system(), {
        caseType: 'challenge',
        caseId: challengeId,
        subjectPractitionerId: author.practitionerId,
        subjectUserId: author.userId,
      });
      expect(computed.ok).toBe(true);
      expect(computed.ok && computed.value.added).toBe(2);
      const lead = await makeStaff(h, ['appeals_lead']);
      const read = await h.query(GetConflictExclusions, lead, { caseType: 'challenge', caseId: challengeId });
      expect(read.ok).toBe(true);
      if (!read.ok) return;
      expect([...read.value].map((x) => x.rule).sort()).toEqual(['declared_conflict', 'is_subject']);
      expect(read.value.map((x) => x.userId)).toContain(conflicted.userId);
    });
  });

  test('exclusions only grow: a second run adds nothing and loses nothing', async () => {
    await withRollback(async (h) => {
      const author = await makePractitioner(h);
      const conflicted = await makePractitioner(h);
      declaredConflicts([conflicted.userId]);
      const challengeId = crypto.randomUUID();
      const input = { caseType: 'challenge' as const, caseId: challengeId, subjectPractitionerId: author.practitionerId, subjectUserId: author.userId };
      await h.command(ComputeConflictExclusions, system(), input);
      const again = await h.command(ComputeConflictExclusions, system(), input);
      expect(again.ok && again.value.added).toBe(0);
      const rows = await h.sql<{ n: number }>('app_system', 'select count(*)::int as n from standing.conflict_exclusions where case_type = $1 and case_id = $2::uuid', ['challenge', challengeId]);
      expect(rows[0]?.n).toBe(2);
    });
  });

  test('10 unavailable fails the computation closed: never an empty exclusion set', async () => {
    await withRollback(async (h) => {
      const author = await makePractitioner(h);
      declaredConflicts([], false);
      const r = await h.command(ComputeConflictExclusions, system(), {
        caseType: 'challenge',
        caseId: crypto.randomUUID(),
        subjectPractitionerId: author.practitionerId,
        subjectUserId: author.userId,
      });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error.code).toBe('STANDING.CONFLICT_FACTS_UNAVAILABLE');
    });
  });

  test('a challenge without its subject is refused, not computed with no facts', async () => {
    await withRollback(async (h) => {
      const r = await h.command(ComputeConflictExclusions, system(), { caseType: 'challenge', caseId: crypto.randomUUID() });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error.code).toBe('STANDING.EXCLUSION_INPUT_INVALID');
    });
  });
});
