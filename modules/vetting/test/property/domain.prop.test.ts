import fc from 'fast-check';
import { describe, test } from 'vitest';
import { mergeChecklist, planChecklist, violatesC1, STEP_STATUSES, type RequirementRow, type StepStatus } from '../../src/domain/application';
import { addDays, daysBetweenDates } from '../../src/domain/dates';
import { codeOfRank, lowerMedian, proposeBand } from '../../src/domain/qualification';
import { resolveEligibility } from '../../src/domain/eligibility';
import type { Band, StepTemplates } from '../../src/domain/schemas';

const runs = { numRuns: Number(process.env['FC_NUM_RUNS'] ?? 100) };
const bands: Band[] = [1, 2, 3, 4].map((r) => ({ code: `b${r}`, label: `B${r}`, rank: r, practitioner_label: `B${r}` }));

describe('vetting properties', () => {
  test('vetting.c1_required_steps_over_threshold_paid: no planned checklist contains an unpaid required step over its threshold', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 900 }), fc.array(fc.record({ max: fc.integer({ min: 1, max: 1200 }), paid: fc.boolean(), optional: fc.boolean() }), { minLength: 1, maxLength: 6 }), (threshold, specs) => {
        const kinds = ['profile', 'credentials', 'availability', 'identity', 'work_authorisation', 'phone'] as const;
        const templates: StepTemplates = { decision: { group_key: 'decision', position: 0, estimate_min_seconds: 1, estimate_max_seconds: 1, is_paid: false } };
        const requirements: RequirementRow[] = specs.map((s, i) => {
          const kind = kinds[i] as (typeof kinds)[number];
          templates[kind] = { group_key: 'profile', position: i, estimate_min_seconds: 1, estimate_max_seconds: s.max, is_paid: s.paid };
          return { kind, requirement: s.optional ? 'optional' : 'required', subjectType: null, subjectId: null };
        });
        const plan = planChecklist({ requirements, templates, thresholdSeconds: threshold, facts: new Map() });
        if (!plan.ok) return true;
        return plan.steps.every((s) => s.kind === 'decision' || !violatesC1(s, threshold));
      }),
      runs,
    );
  });

  test('vetting.checklist_never_removes_done_steps: a merge never drops or reopens a done step', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...STEP_STATUSES), { minLength: 1, maxLength: 4 }), fc.array(fc.constantFrom(...STEP_STATUSES), { minLength: 1, maxLength: 4 }), (before, after) => {
        const kinds = ['profile', 'credentials', 'availability', 'identity'] as const;
        const existing = before.map((status, i) => ({ id: `s${i}`, kind: kinds[i] as (typeof kinds)[number], subjectId: null, requirement: 'required' as const, status: status as StepStatus, doneAt: status === 'done' ? '2026-10-01T00:00:00.000Z' : null, reusedDoneAt: null }));
        const planned = after.map((status, i) => ({ kind: kinds[i] as (typeof kinds)[number], groupKey: 'profile' as const, position: i, requirement: 'required' as const, status: status as StepStatus, lockReasonKey: null, isPaid: true, payRate: null, estimateMinSeconds: 1, estimateMaxSeconds: 1, subjectType: null, subjectId: null, reusedDoneAt: null, reusedFromApplicationId: null, doneAt: null, waitingDetailKey: null, c1ThresholdSeconds: 0, blocks: null }));
        const merged = mergeChecklist(existing, planned);
        return existing.every((e) => {
          if (e.status !== 'done') return true;
          if (merged.notRequired.includes(e.id)) return false;
          const u = merged.updates.find((x) => x.id === e.id);
          return u === undefined || u.step.status === 'done' || u.step.status === 'needs_attention';
        });
      }),
      runs,
    );
  });

  test('vetting.proposed_band_within_scheme: the proposed band is a scheme band not above any criterion median', () => {
    fc.assert(
      fc.property(fc.array(fc.record({ a: fc.integer({ min: 1, max: 4 }), b: fc.integer({ min: 1, max: 4 }) }), { minLength: 1, maxLength: 7 }), (grades) => {
        const criteria = [{ key: 'a', label: 'A', clause_ids: [], weight_bps: 5000 }, { key: 'b', label: 'B', clause_ids: [], weight_bps: 5000 }];
        const p = proposeBand(criteria, grades.map((g) => ({ a: `b${g.a}`, b: `b${g.b}` })), bands, 'median_per_criterion_min_overall');
        if (!p) return false;
        const rank = Number(p.band.slice(1));
        return rank <= lowerMedian(grades.map((g) => g.a)) && rank <= lowerMedian(grades.map((g) => g.b)) && bands.some((b) => b.code === p.band) && codeOfRank(bands, rank) === p.band;
      }),
      runs,
    );
  });

  test('vetting.unlisted_country_never_eligible', () => {
    fc.assert(fc.property(fc.stringMatching(/^[A-Z]{2}$/), (code) => resolveEligibility([], code, null).eligibility !== 'eligible'), runs);
  });

  test('vetting.civil_date_arithmetic_round_trips', () => {
    fc.assert(fc.property(fc.date({ min: new Date('2020-01-01'), max: new Date('2035-12-31'), noInvalidDate: true }), fc.integer({ min: -400, max: 400 }), (d, n) => {
      const day = d.toISOString().slice(0, 10);
      return daysBetweenDates(day, addDays(day, n)) === n;
    }), runs);
  });
});
