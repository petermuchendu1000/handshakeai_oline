/**
 * `content:lint` (23 §4.1 step 2, invariants CNT-1, CNT-2, CNT-6). The rules are pure library functions, so CI runs
 * them without a database (35 R-147); the key lists come from the preflight endpoint as `LintFacts`.
 */
import { describe, expect, test } from 'vitest';
import {
  embeddedMetricKeys, EMPTY_FACTS, gateBlocks, hasLintErrors, internalLinks, lintA11y, lintBanned, lintClaims,
  lintClientName, lintConsent, lintContentSource, lintFrontmatter, lintGates, lintLegal, lintLinks, lintMetrics,
  lintPlaceholders, lintRawNumbers, lintReading, lintReport, lintSlug, readingGrade, type LintSource,
} from '../../src/domain/lint';

const source = (body: string, over: Partial<LintSource> = {}): LintSource => ({
  sourcePath: 'content/page/good-standing.mdx',
  type: 'page',
  audience: 'public',
  frontmatter: { owner: 'claude', review_by: '2027-01-01', audience: 'practitioner', type: 'page', route: '/good-standing' },
  body,
  ...over,
});

describe('content.no_raw_statistics (CNT-1, CNT-RAW-NUMBER)', () => {
  test('a percentage, a currency amount, a multiple and a counted noun are all refused', () => {
    for (const body of ['We decide 92% of appeals.', 'Practitioners earned £1,200 last month.', 'Reviews are 3x faster.', 'We work with 420 practitioners.']) {
      expect(lintRawNumbers(source(body)).length).toBeGreaterThan(0);
    }
  });

  test('the same number inside a resolved embed is fine', () => {
    expect(lintRawNumbers(source('<LedgerFigure metric="LG-APPEALS" /> of appeals are decided in time.'))).toEqual([]);
    expect(lintRawNumbers(source('<PaySheet region="uk" />'))).toEqual([]);
  });

  test('dates, versions, clause numbers and commitment ids are not statistics', () => {
    expect(lintRawNumbers(source('Effective 1 March 2027 under §4.2 of v3.2, see C19 and page M-07.'))).toEqual([]);
  });

  test('a number inside code or a link target is not a statistic', () => {
    expect(lintRawNumbers(source('Read the [30-day notice](/good-standing) page. `const days = 30;`'))).toEqual([]);
  });
});

describe('content.embedded_metrics_resolve (CNT-METRIC, X11 as amended by 35 R-030)', () => {
  test('a metric key unknown to 20 fails the build', () => {
    const facts = { ...EMPTY_FACTS, ledgerMetricKeys: ['LG-APPEALS'] };
    expect(lintMetrics(source('<LedgerFigure metric="LG-NOPE" />'), facts).map((f) => f.rule)).toContain('CNT-METRIC');
    expect(lintMetrics(source('<LedgerFigure metric="LG-APPEALS" />'), facts)).toEqual([]);
  });

  test('a figure without any definition_ref is refused', () => {
    expect(lintMetrics(source('<BenchmarkTable />'), EMPTY_FACTS).map((f) => f.rule)).toContain('CNT-METRIC');
    expect(lintMetrics(source('<BenchmarkTable benchmark="pairwise-v1" />'), EMPTY_FACTS)).toEqual([]);
  });

  test('the embedded keys are reported for the registry row', () => {
    expect(embeddedMetricKeys('<LedgerFigure metric="LG-PAY-MED" /> and <LedgerFigure metric="LG-NOTICE" />')).toEqual(['LG-PAY-MED', 'LG-NOTICE']);
  });
});

describe('content.gated_copy_requires_gate (CNT-GATE, D-73)', () => {
  test('a commitment phrase outside a <Gate> fails the build', () => {
    const findings = lintGates(source('Your wind-down pay is never clawed back.'), EMPTY_FACTS);
    expect(findings.map((f) => f.rule)).toContain('CNT-GATE');
    expect(findings.length).toBeGreaterThanOrEqual(2);
  });

  test('the same sentence inside a gate with both variants passes', () => {
    const body = '<Gate commitment="C2" id="good-standing#notice" live="Wind-down pay is never clawed back." prelive="Planned: wind-down pay that is never clawed back." />';
    expect(lintGates(source(body), { ...EMPTY_FACTS, gateKeys: ['mdx:good-standing#notice'] })).toEqual([]);
  });

  test('a gate missing a variant, or naming no commitment, is refused', () => {
    expect(lintGates(source('<Gate commitment="C2" live="x" />'), EMPTY_FACTS).some((f) => f.message.includes('both variants'))).toBe(true);
    expect(lintGates(source('<Gate live="x" prelive="y" />'), EMPTY_FACTS).some((f) => f.message.includes('C1–C22'))).toBe(true);
  });

  test('a gate id the registry does not know is refused', () => {
    const body = '<Gate commitment="C2" id="unknown#gate" live="x" prelive="y" />';
    expect(lintGates(source(body), { ...EMPTY_FACTS, gateKeys: ['mdx:known#gate'] }).some((f) => f.message.includes('not in the copy-gate registry'))).toBe(true);
  });

  test('gate blocks are parsed with their attributes', () => {
    expect(gateBlocks('<Gate commitment="C4" id="a" live="l" prelive="p" />')).toEqual([
      { index: 0, raw: '<Gate commitment="C4" id="a" live="l" prelive="p" />', commitment: 'C4', id: 'a', hasLive: true, hasPrelive: true },
    ]);
  });
});

describe('content.named_person_requires_consent and client naming (CNT-CONSENT, CNT-CLIENT-NAME)', () => {
  test('a portrait without consent ids in the frontmatter is refused', () => {
    expect(lintConsent(source('<Portrait person="Sample Practitioner" alt="Sample Practitioner" />'), EMPTY_FACTS).map((f) => f.rule)).toContain('CNT-CONSENT');
  });

  test('a consent that the preflight says is not active is refused', () => {
    const src = source('<Quote person="Sample Practitioner">x</Quote>', { frontmatter: { ...source('').frontmatter, consent_ids: ['c1'] } });
    expect(lintConsent(src, { ...EMPTY_FACTS, activeConsentIds: ['c2'] }).some((f) => f.message.includes('not active'))).toBe(true);
    expect(lintConsent(src, { ...EMPTY_FACTS, activeConsentIds: ['c1'] })).toEqual([]);
  });

  test('a client name without an active naming consent is refused (C13, D-74)', () => {
    const src = source('<ClientName name="Sample Lab" />', { frontmatter: { ...source('').frontmatter, consent_ids: ['c1'] } });
    expect(lintClientName(src, { ...EMPTY_FACTS, namedLabOrgConsentNames: ['Other Lab'] }).map((f) => f.rule)).toContain('CNT-CLIENT-NAME');
    expect(lintClientName(src, { ...EMPTY_FACTS, namedLabOrgConsentNames: ['Sample Lab'] })).toEqual([]);
  });
});

describe('CNT-BANNED, CNT-PLACEHOLDER, CNT-CLAIMS', () => {
  test('a banned word comes from the one lexicon source (33 §2.3, 35 R-145)', () => {
    expect(lintBanned(source('Pick up a side hustle between shifts.')).map((f) => f.rule)).toContain('CNT-BANNED');
  });

  test('unresolved placeholders fail the build', () => {
    expect(lintPlaceholders(source('We pay within [ten] days. {{amount}} TBD.')).length).toBeGreaterThanOrEqual(3);
    expect(lintPlaceholders(source('We pay within the published window.'))).toEqual([]);
  });

  test('a regulated-claim phrase is refused (D-24, D-14)', () => {
    expect(lintClaims(source('We are SOC 2 compliant and certify compliance with the EU AI Act.')).length).toBeGreaterThanOrEqual(2);
    expect(lintClaims(source('We provide documentation that supports your compliance work.'))).toEqual([]);
  });
});

describe('CNT-FRONTMATTER, CNT-SLUG, CNT-LINKS, CNT-A11Y, CNT-LEGAL, CNT-READING', () => {
  test('each type names its required frontmatter', () => {
    expect(lintFrontmatter(source('', { type: 'help_article' })).map((f) => f.match)).toContain('help_category');
    expect(lintFrontmatter(source('', { type: 'story' })).map((f) => f.match)).toContain('consent_ids');
    expect(lintFrontmatter(source('', { type: 'nonsense' }))[0]?.message).toContain('Unknown content type');
  });

  test('a published route changed without a redirect is refused', () => {
    const src = source('', { frontmatter: { ...source('').frontmatter, route: '/standing' } });
    expect(lintSlug(src, { route: '/good-standing', slug: 'good-standing' }, []).map((f) => f.rule)).toContain('CNT-SLUG');
    expect(lintSlug(src, { route: '/good-standing', slug: 'good-standing' }, [{ fromPath: '/good-standing', toPath: '/standing' }])).toEqual([]);
  });

  test('internal links resolve, and a retired page is never linked', () => {
    const facts = { ...EMPTY_FACTS, knownRoutes: ['/pay'], retiredRoutes: ['/old'] };
    expect(lintLinks(source('[Pay](/pay)'), facts)).toEqual([]);
    expect(lintLinks(source('[Old](/old)'), facts)[0]?.message).toContain('retired');
    expect(lintLinks(source('[Gone](/nowhere)'), facts)[0]?.message).toContain('not a published route');
    expect(internalLinks('[a](/x#y) <a href="/z">b</a>').map((l) => l.href)).toEqual(['/x', '/z']);
  });

  test('alt text, transcripts, heading order and real tables are required', () => {
    expect(lintA11y(source('![](/portrait.png)')).length).toBe(1);
    expect(lintA11y(source('<Video src="x" />')).length).toBe(1);
    expect(lintA11y(source('# One\n\n### Three'))[0]?.message).toContain('never skip a level');
    expect(lintA11y(source('![Pay table](/pay-table.png)')).some((f) => f.message.includes('never shipped as images'))).toBe(true);
    expect(lintA11y(source('![A practitioner at a desk](/portrait.png)\n\n# One\n\n## Two'))).toEqual([]);
  });

  test('a legal document needs its summary, label, date, contact block and numbered sections', () => {
    const legal = source('Contact legal@pantheonsai.com.\n\n## 1. Scope\n', {
      frontmatter: { route: '/legal/terms', owner: 'legal', review_by: '2027-01-01', audience: 'everyone', type: 'page', plain_summary: ['We keep it short.'], version_label: 'v1.0', effective_on: '2026-11-01', change_summary: 'First version.' },
    });
    expect(lintLegal(legal)).toEqual([]);
    expect(lintLegal(source('x', { frontmatter: { route: '/legal/terms' } })).length).toBeGreaterThanOrEqual(3);
  });

  test('the reading-level rule warns, never fails', () => {
    const dense = source('', { frontmatter: { ...source('').frontmatter, plain_summary: ['Notwithstanding the aforementioned contractual indemnification provisions, the counterparty acknowledges irrevocable subrogation obligations hereunder.'] } });
    const findings = lintReading(dense, 8);
    expect(findings[0]?.severity).toBe('warning');
    expect(readingGrade('We pay you for every hour you work.')).toBeLessThan(8);
  });
});

describe('the whole rule set and the recorded report', () => {
  test('a clean page passes every rule', () => {
    const body = '# Good standing\n\n<Gate commitment="C2" id="good-standing#notice" live="You get notice." prelive="Planned: you will get notice." />\n\nWe publish our figures: <LedgerFigure metric="LG-NOTICE" />. Read the [pay sheet](/pay).\n';
    const findings = lintContentSource(source(body), { facts: { ...EMPTY_FACTS, ledgerMetricKeys: ['LG-NOTICE'], gateKeys: ['mdx:good-standing#notice'], knownRoutes: ['/pay'] } });
    expect(findings.filter((f) => f.severity === 'error')).toEqual([]);
    expect(hasLintErrors(findings)).toBe(false);
  });

  test('the report records every rule as pass, warn or fail', () => {
    const report = lintReport([{ rule: 'CNT-RAW-NUMBER', severity: 'error', message: '', line: 1, column: 1, match: '92%' }, { rule: 'CNT-READING', severity: 'warning', message: '', line: 1, column: 1, match: 'summary' }]);
    expect(report['CNT-RAW-NUMBER']).toBe('fail');
    expect(report['CNT-READING']).toBe('warn');
    expect(report['CNT-GATE']).toBe('pass');
    expect(Object.keys(report).length).toBe(14);
  });

  test('findings carry the line and column CI prints', () => {
    const findings = lintRawNumbers(source('line one\nWe decide 92% of appeals.'));
    expect(findings[0]).toMatchObject({ line: 2 });
  });
});
