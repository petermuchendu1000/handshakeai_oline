import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { ALLOWED_PLACEHOLDERS, BANNED_TERMS, LOCKED_TERMS, lintBannedWords, lintCopy, lintPlaceholders, lintPretext } from '../src/index';
import { runCli } from '../src/cli';

const ids = (text: string, audience: 'practitioner' | 'public' | 'lab' | 'staff' = 'practitioner', standing = false): string[] =>
  lintBannedWords(text, { audience, standing }).map((f) => f.termId);

describe('banned words (playbook §5.2, 22 LINT-BANNED, 23 CNT-BANNED)', () => {
  test('one entry per id, every entry cites a source', () => {
    expect(new Set(BANNED_TERMS.map((t) => t.id)).size).toBe(BANNED_TERMS.length);
    for (const t of BANNED_TERMS) expect(t.sources.length).toBeGreaterThan(0);
  });

  test('the 22 LINT-BANNED list is caught everywhere', () => {
    expect(ids('Join 500 contributors and taskers')).toEqual(['contributor', 'tasker']);
    expect(ids('Our labellers and annotators')).toEqual(['labeler', 'annotator']);
    expect(ids('The elite fellowship pays up to $90/hr', 'lab')).toEqual(['elite', 'fellow', 'up_to_money']);
    expect(ids('We will offboard and deactivate accounts', 'staff')).toEqual(['offboard', 'deactivate']);
    expect(ids('This decision is final. There is no appeal.')).toEqual(['decision_is_final', 'no_appeal']);
    expect(ids('A transparent gig, a side hustle', 'lab')).toEqual(['transparent', 'gig', 'side_hustle']);
    expect(ids('We found irregular activity')).toEqual(['irregular_activity']);
  });

  test('practitioner-only and counsel words apply to practitioner and public copy, not to lab or staff copy', () => {
    expect(ids('Your payout and promotion; our team is hiring')).toEqual(['payout', 'promotion', 'our_team', 'hiring']);
    expect(ids('Your payout and promotion', 'public')).toEqual(['payout', 'promotion']);
    expect(ids('Your payout and promotion; our team is hiring', 'lab')).toEqual([]);
    expect(ids('Open the next task')).toEqual(['task']);
    expect(ids('Open the next task', 'staff')).toEqual([]);
  });

  test('"final" is banned only in Standing copy', () => {
    expect(ids('The final step')).toEqual([]);
    expect(ids('The outcome is final', 'practitioner', true)).toEqual(['final']);
  });

  test('word boundaries: no false positives inside other words', () => {
    expect(ids('Configure the engagement; a gigantic brief; fit-out; transparency report', 'lab')).toEqual([]);
    expect(ids('Referees review briefs on the Open Ledger')).toEqual([]);
  });

  test('locked lexicon terms never trip the banned list', () => {
    for (const term of LOCKED_TERMS) expect(ids(term, 'practitioner', true)).toEqual([]);
  });

  test('property: banned findings are stable under surrounding clean text', () => {
    fc.assert(
      fc.property(fc.constantFrom('contributor', 'tasker', 'side hustle', 'deactivate'), fc.stringMatching(/^[A-Za-z ]{0,30}$/), (word, pad) => {
        const clean = pad.replace(/contributor|tasker|hustle|deactivat|gig|task|elite|fellow|final|payout|hiring|promotion|team|people|purg|label|annotat|eq/gi, 'x');
        expect(lintBannedWords(`${clean} ${word} ${clean}`, { audience: 'lab' }).map((f) => f.match.toLowerCase())).toContain(word);
      }),
    );
  });
});

describe('pretext and placeholders', () => {
  test('pretext words need an evidence variable in the same block (A §0.6)', () => {
    expect(lintPretext('Your quality fell short').map((f) => f.termId)).toEqual(['quality']);
    expect(lintPretext('Your quality fell short: {evidence_list}')).toEqual([]);
  });

  test('unresolved placeholders are reported', () => {
    expect(lintPlaceholders('You have [ten] days. {{name}} TBD').map((f) => f.match)).toEqual(['[ten]', '{{name}}', 'TBD']);
    expect(lintPlaceholders('Hello {name}, ICU is fine.')).toEqual([]);
    expect(lintCopy('A contributor has [ten] days', { audience: 'practitioner' }).map((f) => f.kind)).toEqual(['banned', 'placeholder']);
  });
  test('only the exact incorporation placeholder is allowed', () => {
    expect(ALLOWED_PLACEHOLDERS).toEqual(['[to be added on incorporation]']);
    expect(lintPlaceholders('Company number: [to be added on incorporation].')).toEqual([]);
    const near = ['[To be added on incorporation]', '[to be added on incorporation ]', '[to be added later]'];
    for (const text of near) expect(lintPlaceholders(text).map((f) => f.match)).toEqual([text]);
  });
});

describe('copy-lint CLI', () => {
  test('lints every string in a JSON catalogue and exits 1 on findings', () => {
    const files: Record<string, string> = { 'en.json': JSON.stringify({ 'E-41': { header: { title: 'Your payout' } } }), 'ok.md': 'Paid in full.' };
    const result = runCli(['--audience', 'practitioner', 'en.json', 'ok.md'], (f) => files[f] ?? '');
    expect(result.exitCode).toBe(1);
    expect(result.output[0]).toContain('en.json:E-41.header.title:1:6 banned payout');
    expect(runCli(['ok.md'], (f) => files[f] ?? '').exitCode).toBe(0);
    expect(runCli(['--audience', 'nobody', 'ok.md']).exitCode).toBe(2);
  });
});
