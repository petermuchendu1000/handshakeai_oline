/**
 * The two facts GetPlacementSummary derives for 19 (§4.1 item 4): the Record role from the level 14 mirrors, and
 * the C4 "upheld after review" flag from the ending notice. 19 used to default the role to `practitioner` and read
 * the flag out of `endingReasonCategory`, which never matched a real reason code.
 */
import { PLACEMENT_ROLES } from '@pantheons/contracts/staffing';
import { describe, expect, test } from 'vitest';
import { roleFromLevel, upheldAfterReview } from '../../src/queries/get-placement-summary';
import type { NoticeRow } from '../../src/infra/endings-repo';

const notice = (over: Partial<NoticeRow>): NoticeRow =>
  ({ reasonCode: 'ENG-END/quality', accountReviewId: crypto.randomUUID(), status: 'effective', ...over }) as NoticeRow;

describe('roleFromLevel: 19 role enum from the mirrored level', () => {
  test('maps the three capability levels onto themselves', () => {
    expect(roleFromLevel('referee')).toBe('referee');
    expect(roleFromLevel('standards_author')).toBe('standards_author');
    expect(roleFromLevel('panel_lead')).toBe('panel_lead');
  });

  test('senior_practitioner, practitioner, an unknown level and no mirror are all practitioner roles', () => {
    for (const level of ['senior_practitioner', 'practitioner', 'something_new', null, undefined]) {
      expect(roleFromLevel(level)).toBe('practitioner');
    }
  });

  test('every answer is a value 19 accepts', () => {
    for (const level of ['referee', 'standards_author', 'panel_lead', 'senior_practitioner', null]) {
      expect(PLACEMENT_ROLES).toContain(roleFromLevel(level));
    }
  });
});

describe('upheldAfterReview: a C4 performance ending that survived its account review', () => {
  test('true only for a quality ending with a review whose notice became effective', () => {
    expect(upheldAfterReview(notice({}))).toBe(true);
  });

  test('false while the notice is only issued: nothing is upheld until it takes effect', () => {
    expect(upheldAfterReview(notice({ status: 'issued' }))).toBe(false);
  });

  test('false when the notice was withdrawn (the review overturned it)', () => {
    expect(upheldAfterReview(notice({ status: 'withdrawn' }))).toBe(false);
  });

  test('false for an ending that is not a performance ending, and with no review attached', () => {
    expect(upheldAfterReview(notice({ reasonCode: 'ENG-END/scope_change' }))).toBe(false);
    expect(upheldAfterReview(notice({ accountReviewId: null }))).toBe(false);
  });

  test('false when the placement never ended', () => {
    expect(upheldAfterReview(undefined)).toBe(false);
  });
});
