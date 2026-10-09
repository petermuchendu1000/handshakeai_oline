/**
 * Copy checks over every public-site catalogue (`23` §4.1 lint rules, applied as tests until
 * `pnpm content:lint` exists): schemas parse, no banned words (CNT-BANNED), no drafting
 * placeholders except the incorporation one (CNT-PLACEHOLDER), no hand-typed statistics
 * (CNT-RAW-NUMBER, X11), commitment phrases only inside gates (CNT-GATE), unique gate keys.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintBannedWords, lintPlaceholders } from '@pantheons/lexicon';
import {
  FieldsCatalogueSchema,
  LegalDocumentSchema,
  PageSchema,
  collectStrings,
} from '../schema';

const root = new URL('..', import.meta.url).pathname;
const read = (rel: string): unknown => JSON.parse(readFileSync(join(root, rel), 'utf8'));
const listJson = (dir: string): string[] =>
  readdirSync(join(root, dir))
    .filter((f) => f.endsWith('.json'))
    .map((f) => `${dir}/${f}`);

const pageFiles = listJson('pages').filter((f) => !f.endsWith('m-03-fields.json'));
const legalFiles = listJson('legal');
/** The app's message catalogues (`apps/web/messages/en`): shell, marketing chrome and states. */
const messageFiles = listJson('../messages/en');
const allFiles = [...listJson('pages'), ...legalFiles, ...messageFiles, 'metrics.json'];

const strings = allFiles.flatMap((file) =>
  collectStrings(read(file)).map((s) => ({ ...s, file })),
);
/** What a visitor can see today: every plain string and every pre-live variant. */
const visible = strings.filter((s) => !s.path.endsWith('.live') && !s.path.endsWith('_source'));

const ALLOWED_PLACEHOLDER = '[to be added on incorporation]';

/** Phrases that state a commitment (C1–C22) as a promise; they may appear only inside a gate. */
const COMMITMENT_PHRASES: readonly RegExp[] = [
  /\bwind-down pay\b(?! line)/i,
  /\bclawed back\b/i,
  /\bnever sold\b/i,
  /\bwe publish\b/i,
  /\bwe pay (?:the )?actual\b/i,
  /\bdecided within\b/i,
  /\bevery (?:required )?step (?:we require )?is paid\b/i,
  /\bno screen recording\b/i,
  /\bwe never\b/i,
  /\brate cannot go down\b/i,
  /\bwithin the published\b/i,
  /\bheld aside\b/i,
];

describe('content catalogues', () => {
  it.each(pageFiles)('%s parses as a page', (file) => {
    expect(() => PageSchema.parse(read(file))).not.toThrow();
  });
  it('m-03-fields.json parses as the field catalogue', () => {
    expect(() => FieldsCatalogueSchema.parse(read('pages/m-03-fields.json'))).not.toThrow();
  });
  it.each(legalFiles)('%s parses as a legal document', (file) => {
    expect(() => LegalDocumentSchema.parse(read(file))).not.toThrow();
  });

  it('uses no banned words (public audience, both variants)', () => {
    const findings = strings.flatMap((s) =>
      lintBannedWords(s.text, { audience: 'public' }).map((f) => `${s.file}:${s.path} "${f.match}"`),
    );
    expect(findings).toEqual([]);
  });

  it('has no drafting placeholders except the incorporation placeholder', () => {
    const findings = strings.flatMap((s) =>
      lintPlaceholders(s.text)
        .filter((f) => f.match !== ALLOWED_PLACEHOLDER)
        .map((f) => `${s.file}:${s.path} "${f.match}"`),
    );
    expect(findings).toEqual([]);
  });

  it('has no hand-typed statistics, money amounts or percentages in visible copy', () => {
    const statistic =
      /[$£€%]|\b\d[\d,.]*\s*(?:practitioners|experts|people|briefs|hours?\b(?! a week)|projects|countries|percent)\b/i;
    const findings = visible.filter((s) => statistic.test(s.text)).map((s) => `${s.file}:${s.path}: ${s.text}`);
    expect(findings).toEqual([]);
  });

  // Metric definitions describe what is measured, not a promise, so they are exempt.
  it('keeps commitment phrases inside gates', () => {
    const findings = strings
      .filter((s) => !s.gated && s.file !== 'metrics.json' && COMMITMENT_PHRASES.some((p) => p.test(s.text)))
      .map((s) => `${s.file}:${s.path}: ${s.text}`);
    expect(findings).toEqual([]);
  });

  it('keeps message keys unique across the app catalogues', () => {
    const keys = messageFiles.flatMap((f) => Object.keys(read(f) as Record<string, string>));
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
  });

  it('gives every gate a unique key', () => {
    const keys: string[] = [];
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') {
        if ('gate' in v && 'key' in v && typeof (v as { key: unknown }).key === 'string') keys.push((v as { key: string }).key);
        Object.values(v).forEach(walk);
      }
    };
    allFiles.forEach((f) => walk(read(f)));
    const dupes = keys.filter((k, i) => keys.indexOf(k) !== i);
    expect(dupes).toEqual([]);
  });
});
