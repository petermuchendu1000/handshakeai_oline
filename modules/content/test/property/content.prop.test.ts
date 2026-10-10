/**
 * Property tests for 23's pure rules (33 §6; `FC_NUM_RUNS` raises the run count weekly). Each property is an
 * invariant of the module document, not a restatement of the implementation.
 */
import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { checkPublish, rankBands } from '../../src/domain/benchmarks';
import { isActiveAt, withdrawalDueAt } from '../../src/domain/consents';
import { resolveVariant } from '../../src/domain/gates';
import { checkNoticeAndStatus, daysBetween, nextVersionLabel } from '../../src/domain/legal';
import { resolveTarget } from '../../src/domain/redirects';
import { lintRawNumbers, lintReport, type LintSource } from '../../src/domain/lint';

const runs = Number(process.env['FC_NUM_RUNS'] ?? 100);
const opts = { numRuns: runs };

const CLAIMABILITIES = ['not_claimable', 'claimable', 'claimed', 'revoked', 'unknown'] as const;

describe('content.gate_never_live_unless_claimed', () => {
  test('no claimability other than claimed ever renders the live variant (CNT-2, 35 R-116)', () => {
    fc.assert(fc.property(fc.constantFrom(...CLAIMABILITIES), fc.constantFrom('active' as const, 'retired' as const), (claimability, status) => {
      const variant = resolveVariant({ claimability, status });
      return variant === 'live' ? claimability === 'claimed' && status === 'active' : true;
    }), opts);
  });
});

describe('content.material_change_never_takes_effect_before_notice', () => {
  test('an accepted material revision is always at least the notice period away (CNT-4)', () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 400 }),
      fc.integer({ min: 1, max: 120 }),
      (offsetDays, noticeDays) => {
        const today = '2026-10-10';
        const effectiveOn = new Date(Date.UTC(2026, 9, 10) + offsetDays * 86_400_000).toISOString().slice(0, 10);
        const checked = checkNoticeAndStatus({ today, effectiveOn, isMaterial: true, isFirstVersion: false, nonMaterialReason: null, noticeDays });
        return checked.ok ? daysBetween(today, effectiveOn) >= noticeDays : true;
      },
    ), opts);
  });

  test('a version label never goes backwards', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 50 }), fc.integer({ min: 0, max: 50 }), fc.boolean(), (major, minor, isMaterial) => {
      const next = nextVersionLabel(`v${major}.${minor}`, isMaterial);
      const [, m, n] = /^v(\d+)\.(\d+)$/.exec(next) as string[];
      return Number(m) > major || (Number(m) === major && Number(n) > minor);
    }), opts);
  });
});

describe('content.withdrawal_window_never_shortens', () => {
  test('the due instant is always after the revocation and grows with the parameter (§4.6)', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 10_000 }), fc.integer({ min: 1, max: 365 }), (offsetHours, days) => {
      const revokedAt = new Date(Date.UTC(2026, 9, 10) + offsetHours * 3_600_000).toISOString();
      const due = withdrawalDueAt(revokedAt, days);
      return due > revokedAt && withdrawalDueAt(revokedAt, days + 1) > due;
    }), opts);
  });

  test('a consent is active at a date only while its status is active and it has not expired', () => {
    fc.assert(fc.property(
      fc.constantFrom('active' as const, 'revoked' as const, 'expired' as const),
      fc.integer({ min: -400, max: 400 }),
      (status, offsetDays) => {
        const today = '2026-10-10';
        const expiresOn = new Date(Date.UTC(2026, 9, 10) + offsetDays * 86_400_000).toISOString().slice(0, 10);
        const active = isActiveAt({ status, expiresOn }, today);
        return active ? status === 'active' && expiresOn >= today : true;
      },
    ), opts);
  });
});

describe('content.rank_bands_never_imply_a_difference', () => {
  test('bands are non-decreasing down the ordered table and start at 1 (P3)', () => {
    fc.assert(fc.property(
      fc.array(fc.record({ value: fc.integer({ min: 0, max: 1000 }), half: fc.integer({ min: 0, max: 60 }) }), { minLength: 1, maxLength: 12 }),
      fc.boolean(),
      (rows, higherIsBetter) => {
        const input = rows.map((r) => ({ value: (r.value / 1000).toFixed(3), ciLow: ((r.value - r.half) / 1000).toFixed(3), ciHigh: ((r.value + r.half) / 1000).toFixed(3) }));
        const banded = rankBands(input, higherIsBetter);
        if (banded[0]?.rankBand !== 1) return false;
        for (let i = 1; i < banded.length; i += 1) {
          const previous = banded[i - 1]?.rankBand ?? 0;
          const current = banded[i]?.rankBand ?? 0;
          if (current < previous || current > previous + 1) return false;
        }
        return banded.length === input.length;
      },
    ), opts);
  });

  test('two rows with identical values always share a band', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 1000 }), fc.boolean(), (value, higherIsBetter) => {
      const row = { value: (value / 1000).toFixed(3), ciLow: null, ciHigh: null };
      return rankBands([row, { ...row }], higherIsBetter).every((r) => r.rankBand === 1);
    }), opts);
  });
});

describe('content.client_data_never_public_without_consent', () => {
  test('publication is never allowed for a public client-data dataset with no consent (CNT-8, D-80)', () => {
    fc.assert(fc.property(
      fc.boolean(), fc.boolean(), fc.integer({ min: 0, max: 3 }), fc.boolean(), fc.integer({ min: 0, max: 5 }),
      (usesClientData, isDatasetPublic, clientConsentCount, methodPublished, resultCount) => {
        const checked = checkPublish({
          methodDocumentPublished: methodPublished, usesClientData, isDatasetPublic, clientConsentCount,
          authorUserId: 'author', approverUserId: 'approver', resultCount,
        });
        if (!checked.ok) return true;
        return !(usesClientData && isDatasetPublic && clientConsentCount < 1);
      },
    ), opts);
  });
});

describe('content.redirects_never_chain_or_loop', () => {
  test('a resolved target is never itself a redirect source, and never the new source (CNT-5)', () => {
    const path = fc.integer({ min: 0, max: 8 }).map((n) => `/p${n}`);
    fc.assert(fc.property(
      fc.array(fc.record({ fromPath: path, toPath: path }), { maxLength: 8 }),
      path, path,
      (rules, fromPath, toPath) => {
        const existing = rules
          .filter((r) => r.fromPath !== r.toPath)
          .filter((r, i, all) => all.findIndex((x) => x.fromPath === r.fromPath) === i)
          .map((r) => ({ ...r, statusCode: 301 as const }));
        const resolved = resolveTarget(existing, fromPath, toPath);
        if (!resolved.ok || resolved.toPath === null) return true;
        return resolved.toPath !== fromPath && !existing.some((r) => r.fromPath === resolved.toPath);
      },
    ), opts);
  });
});

describe('content.lint_report_is_total', () => {
  const source = (body: string): LintSource => ({
    sourcePath: 'content/page/x.mdx', type: 'page', audience: 'public',
    frontmatter: { owner: 'c', review_by: '2027-01-01', audience: 'practitioner', type: 'page', route: '/x' }, body,
  });

  test('every rule id appears in the report exactly once, whatever the findings', () => {
    fc.assert(fc.property(fc.array(fc.constantFrom('CNT-BANNED' as const, 'CNT-GATE' as const, 'CNT-READING' as const), { maxLength: 10 }), (rules) => {
      const report = lintReport(rules.map((rule) => ({ rule, severity: rule === 'CNT-READING' ? 'warning' as const : 'error' as const, message: '', line: 1, column: 1, match: '' })));
      return Object.keys(report).length === 14 && Object.values(report).every((v) => ['pass', 'warn', 'fail'].includes(v));
    }), opts);
  });

  test('a percentage anywhere in prose is always reported (CNT-1)', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 100 }), fc.string({ maxLength: 20 }), (percent, tail) => {
      const body = `We decide ${percent}% of appeals ${tail.replace(/[%£$<>`[\]()]/g, '')}`;
      return lintRawNumbers(source(body)).length >= 1;
    }), opts);
  });
});
