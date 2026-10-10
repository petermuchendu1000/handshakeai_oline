/**
 * quality.CountAcceptedSubmissions (16 §5.2 via 35 R-070) against real Postgres. 14 gates `CreateReferralLink` and
 * `QualifyReferral` on it, so the controls are: "accepted" means a decisive, decided review banded `meets` or
 * `exceeds` (the same definition `GetRecordReviewFacts` uses for `briefs_accepted`), one assessment counts once
 * however many reviews it carries, and only the system caller may read it.
 */
import { CountAcceptedSubmissions } from '@pantheons/contracts/quality';
import { createDbHarness, dbActors, fixtureIds, type Harness } from '@pantheons/testing/db';
import { afterAll, describe, expect, test } from 'vitest';
import { queries } from '../../src/registry';

const { withRollback, closeDb } = createDbHarness({ name: 'quality-accepted', queries: queries as never });
afterAll(closeDb);

const system = () => dbActors.system('quality.int_test');
const uuid = () => crypto.randomUUID();

interface Fixture {
  readonly author: string;
  readonly referee: string;
  readonly labOrgId: string;
  readonly fieldId: string;
  readonly qualificationId: string;
  readonly standardVersionId: string;
}

async function fixture(h: Harness): Promise<Fixture> {
  const author = uuid();
  const referee = uuid();
  const fieldId = uuid();
  const rows = await h.sql<{ id: string }>(
    'writer_quality',
    `insert into quality.referee_qualifications (practitioner_id, field_id, level_source, basis) values ($1, $2, 'referee', '{}'::jsonb) returning id`,
    [referee, fieldId],
  );
  const qualificationId = rows[0]?.id as string;
  await h.sql('writer_quality', `update quality.referee_qualifications set status = 'active', qualified_at = now(), decision_record_id = gen_random_uuid() where id = $1`, [qualificationId]);
  return { author, referee, labOrgId: uuid(), fieldId, qualificationId, standardVersionId: uuid() };
}

/** One sampled assessment of the author's submission, reviewed once with the given band and decision. */
async function reviewed(
  h: Harness,
  f: Fixture,
  band: string | null,
  opts: { decided?: boolean; decisive?: boolean; author?: string } = {},
): Promise<void> {
  const assessmentId = uuid();
  const author = opts.author ?? f.author;
  await h.sql(
    'writer_quality',
    `insert into quality.submission_assessments (id, lab_org_id, submission_id, brief_id, item_id, engagement_id, author_practitioner_id, field_id,
       brief_type, purpose, standard_version_id, revision_no, sampling_reason, inclusion_probability_bps, is_sampled, status)
     values ($1, $2, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), $3, $4, 'pairwise', 'production', $5, 1, 'ramp_up', 10000, true, 'awaiting_review')`,
    [assessmentId, f.labOrgId, author, f.fieldId, f.standardVersionId],
  );
  const decided = opts.decided ?? true;
  const decisive = opts.decisive ?? true;
  // A review always starts `in_progress` (quality.reviews__transition) and is decided by an update.
  const rows = await h.sql<{ id: string }>(
    'writer_quality',
    `insert into quality.reviews (lab_org_id, assessment_id, submission_id, item_id, author_practitioner_id, review_kind, is_decisive,
       referee_practitioner_id, referee_qualification_id, field_id, standard_version_id, status)
     select $1, a.id, a.submission_id, a.item_id, a.author_practitioner_id, $2, $3, $4, $5, a.field_id, a.standard_version_id, 'in_progress'
       from quality.submission_assessments a where a.id = $6
     returning id`,
    [f.labOrgId, decisive ? 'standard' : 'double_blind', decisive, f.referee, f.qualificationId, assessmentId],
  );
  if (decided) {
    await h.sql(
      'writer_quality',
      `update quality.reviews set status = 'decided', decision = 'approved', outcome_type = 'approved', band = $1, decided_at = now() where id = $2`,
      [band, rows[0]?.id as string],
    );
  }
}

const count = async (h: Harness, practitionerId: string): Promise<number> => {
  const r = await h.query(CountAcceptedSubmissions, system(), { practitionerId });
  if (!r.ok) throw new Error(r.error.code);
  return r.value.count;
};

describe('quality.CountAcceptedSubmissions (14 referrals)', () => {
  test('counts decisive, decided reviews banded meets or exceeds', async () => {
    await withRollback(async (h) => {
      const f = await fixture(h);
      expect(await count(h, f.author)).toBe(0);
      await reviewed(h, f, 'meets');
      await reviewed(h, f, 'exceeds');
      expect(await count(h, f.author)).toBe(2);
    });
  });

  test('a band below the accepted range, an undecided review and a non-decisive review never count', async () => {
    await withRollback(async (h) => {
      const f = await fixture(h);
      await reviewed(h, f, 'approaching');
      await reviewed(h, f, 'below');
      await reviewed(h, f, 'meets', { decided: false });
      await reviewed(h, f, 'meets', { decisive: false, decided: false });
      expect(await count(h, f.author)).toBe(0);
    });
  });

  test('counts one submission once, and only the named practitioner’s', async () => {
    await withRollback(async (h) => {
      const f = await fixture(h);
      await reviewed(h, f, 'meets');
      const other = uuid();
      await reviewed(h, f, 'exceeds', { author: other });
      expect(await count(h, f.author)).toBe(1);
      expect(await count(h, other)).toBe(1);
      expect(await count(h, uuid())).toBe(0);
    });
  });

  test('only the system caller reads it: a practitioner, staff and a lab member are refused', async () => {
    await withRollback(async (h) => {
      const f = await fixture(h);
      const ids = fixtureIds();
      for (const actor of [
        dbActors.practitioner({ ...ids, practitionerId: f.author }),
        dbActors.staff(ids, ['qa_lead']),
        dbActors.labMember({ ...ids, labOrgId: f.labOrgId }),
        dbActors.anonymous(),
      ]) {
        expect((await h.query(CountAcceptedSubmissions, actor, { practitionerId: f.author })).ok).toBe(false);
      }
    });
  });
});
