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
import { defaultMessages } from '@pantheons/ui/messages';
import {
  FieldsCatalogueSchema,
  GatedSchema,
  LegalDocumentSchema,
  PageSchema,
  PanelRatesSchema,
  collectStrings,
} from '../schema';
import { hourlyEquivalent, payUnits, pricedUnits } from '../rates';
import { GetPublicLedger } from '@pantheons/contracts/ledger';
import { edition, editionAsQueryAnswer } from '../../app/(marketing)/_lib/ledger-preview';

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
/**
 * The posted rate bands (M-01 section 4). The only catalogue that may carry a money amount, and
 * the only one whose figures are numbers rather than prose: see `PanelRatesSchema`. Every other
 * copy rule applies to it, so it is read with the rest.
 */
const RATES_FILE = 'panel-rates.json';
const allFiles = [...listJson('pages'), ...legalFiles, ...messageFiles, 'metrics.json', RATES_FILE];

/**
 * Shared component defaults (`@pantheons/ui`). They are rendered on every surface, so the same
 * rules apply, but they are a TypeScript module rather than a JSON catalogue and were outside
 * this guard's scope until 10 October 2026, which is how `component.ledgerFigure.ci` came to
 * hard-code a confidence level over an interval whose level is configurable (ADR-0032 open
 * question). A gate cannot be expressed here at all, so every string is read as un-gated: a
 * commitment promise does not belong in a component default.
 */
const UI_MESSAGES_FILE = 'packages/ui/src/messages.ts';

const strings = [
  ...allFiles.flatMap((file) => collectStrings(read(file)).map((s) => ({ ...s, file }))),
  ...collectStrings(defaultMessages).map((s) => ({ ...s, file: UI_MESSAGES_FILE })),
];
/** What a visitor can see today: every plain string and every pre-live variant. */
const visible = strings.filter((s) => !s.path.endsWith('.live') && !s.path.endsWith('_source'));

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

  // The incorporation placeholder is allowed by @pantheons/lexicon's ALLOWED_PLACEHOLDERS.
  it('has no drafting placeholders except the allowed incorporation placeholder', () => {
    const findings = strings.flatMap((s) =>
      lintPlaceholders(s.text).map((f) => `${s.file}:${s.path} "${f.match}"`),
    );
    expect(findings).toEqual([]);
  });

  // The rate catalogue is exempt because it is the declared home for a money amount: its figures
  // are numbers, not prose, and each one carries the published rate it was set against and the
  // date it was read. Nothing else on the site may type a figure by hand.
  it('has no hand-typed statistics, money amounts or percentages in visible copy', () => {
    const statistic =
      /[$£€%]|\b\d[\d,.]*\s*(?:practitioners|experts|people|briefs|hours?\b(?! a week)|projects|countries|percent)\b/i;
    const findings = visible
      .filter((s) => s.file !== RATES_FILE && statistic.test(s.text))
      .map((s) => `${s.file}:${s.path}: ${s.text}`);
    expect(findings).toEqual([]);
  });

  describe('posted rate bands', () => {
    const rates = PanelRatesSchema.parse(read(RATES_FILE));

    it('parses, so a band without both ends or without its source fails the build', () => {
      expect(rates.roles.length).toBeGreaterThan(0);
    });

    // A unit price and an hourly band are two views of one number, related by the rule `17` states
    // and `modules/pay/src/domain/pricing.ts` implements: hourly equivalent = unit rate × 3600 ÷
    // the midpoint of the estimate range. If the site ever derives one from the other by some
    // other rule, a brief page and its card disagree about what the work pays. Rounding the price
    // to the nearest $5 is the only slack allowed, and a short unit magnifies it: half a step over
    // half an hour is $5 an hour, over four hours it is $0.63. So the tolerance is half a step
    // divided by the estimate's midpoint in hours, which is the largest error rounding can cause.
    it('prices a unit so its hourly equivalent returns the band it came from', () => {
      for (const role of rates.roles) {
        const hourlyMid = (role.low + role.high) / 2;
        for (const priced of pricedUnits(role)) {
          const price = Number(priced.price.replace(/[^\d.]/g, ''));
          const midHours = (priced.unit.minMinutes + priced.unit.maxMinutes) / 120;
          const slack = 2.5 / midHours + 1e-9;
          expect(Math.abs(hourlyEquivalent(price, priced.unit) - hourlyMid)).toBeLessThanOrEqual(slack);
        }
      }
    });

    // The seeded Ledger edition is the one piece of invented content a reader is meant to study, so
    // the thing that must hold is that it could have come from the real query. Parsing the built
    // answer with the contract's own output schema is the only check that proves it: a figure
    // missing its definition, a value kind the Ledger does not have, a malformed quarter or a
    // suppressed cell carrying a value all fail here rather than teaching a reviewer something
    // false about what M-20 will look like.
    it('seeds a Ledger edition the real query could have answered', () => {
      expect(() => GetPublicLedger.output.parse(editionAsQueryAnswer())).not.toThrow();
    });

    // It is also the one place we invent bad news on purpose. A seeded edition that reports only
    // good news is a brochure, and reviewing it would teach the wrong lesson about the page.
    it('seeds an edition that reports something against us', () => {
      expect(edition.shortfalls.length).toBeGreaterThan(0);
      expect(edition.restatements.length).toBeGreaterThan(0);
      for (const s of edition.shortfalls) expect(s.whatChanges.length).toBeGreaterThan(20);
      const missed = edition.figures.filter(
        (f) => f.target?.direction === 'at_least' && Number(f.value.int) < Number(f.target.value),
      );
      expect(missed.length).toBeGreaterThan(0);
      expect(edition._source).toMatch(/COMMITMENT_GATES/);
      expect(edition._source).toMatch(/INVENTED/);
    });

    // Every estimate names the published price it was inferred from, the same rule every band
    // obeys, and `17` requires a published cap above the estimate maximum.
    it('says where each estimate came from, and caps above it', () => {
      expect(payUnits.overrunCapMultiple).toBeGreaterThan(1);
      for (const unit of payUnits.units) {
        expect(unit.from.length).toBeGreaterThan(20);
        expect(unit.maxMinutes).toBeGreaterThan(unit.minMinutes);
      }
      expect(payUnits.owed).toMatch(/Delivery/);
    });

    it('says which published rate every band was set against', () => {
      // The four boards we scraped, plus the cross-platform dataset the five re-anchored fields
      // are set against (2,447 advertised rates over 26 platforms). A band still has to name the
      // source it came from; this only widens what counts as one.
      const named = /mercor|handshake|alignerr|outlier|aitraining/i;
      const vague = [...rates.fields, ...rates.roles].filter((x) => !named.test(x.from));
      expect(vague.map((x) => x.slug)).toEqual([]);
    });

    it('gives every role and every field its own slug', () => {
      for (const slugs of [rates.roles.map((r) => r.slug), rates.fields.map((f) => f.slug)]) {
        expect(slugs).toEqual([...new Set(slugs)]);
      }
    });

    it('keeps every role inside its field band, so a step never prices above the market', () => {
      const over = rates.roles.filter((r) => {
        const field = rates.fields.find((f) => f.slug === r.field);
        return !field || r.high > field.high || r.low > field.low;
      });
      expect(over.map((r) => r.slug)).toEqual([]);
    });

    // The home grid is eleven roles plus the "View all opportunities" tile, which is the twelfth
    // cell. No field appears twice there, so the grid reads as a spread, not a speciality.
    it('leads the home page with eleven roles, each from a different field', () => {
      const fields = rates.roles.filter((r) => r.trending).map((r) => r.field);
      expect(fields).toHaveLength(11);
      expect(fields).toEqual([...new Set(fields)]);
    });

    it('writes the brief copy once per field, not once per role', () => {
      const brief = read('brief-fields.json') as { fields: Record<string, { stakes: string; work: Record<string, string>; tools: string }> };
      const missing = rates.fields.filter((f) => !brief.fields[f.slug]);
      expect(missing.map((f) => f.slug)).toEqual([]);
      for (const [slug, entry] of Object.entries(brief.fields)) {
        expect(entry.stakes.length, slug).toBeGreaterThan(20);
        expect(Object.keys(entry.work).sort(), slug).toEqual(['judge', 'question', 'standard']);
        expect(entry.tools.length, slug).toBeGreaterThan(10);
      }
    });

    // Every photograph on the site is somebody's work, used under a licence that allows it. The
    // page credits each one, so each one has to carry a licence and the page it came from.
    it('credits every photograph with a licence and a source', () => {
      const images = read('brief-images.json') as { images: Record<string, { license: string; licenseUrl: string; source: string }> };
      const bad = Object.entries(images.images).filter(
        ([, v]) => !/^(CC0|PDM|BY)\b/i.test(v.license) || !v.licenseUrl.startsWith('http') || !v.source.startsWith('http'),
      );
      expect(bad.map(([k]) => k)).toEqual([]);
    });

    // Rawpixel serve their free files with a mark across the picture. The licence allows the use;
    // the mark makes a finished page look like a mock-up, so the source has to serve it clean.
    it('takes no photograph from a provider that watermarks it', () => {
      const images = read('brief-images.json') as {
        images: Record<string, { source: string }>;
        fields: Record<string, { source: string }>;
      };
      const marked = [...Object.entries(images.images), ...Object.entries(images.fields)].filter(([, v]) =>
        /rawpixel/i.test(v.source),
      );
      expect(marked.map(([k]) => k)).toEqual([]);
    });

    it('names a licence that matches the licence it links to', () => {
      const images = read('brief-images.json') as {
        images: Record<string, { license: string; licenseUrl: string }>;
        fields: Record<string, { license: string; licenseUrl: string }>;
      };
      const wrong = [...Object.entries(images.images), ...Object.entries(images.fields)].filter(([, v]) => {
        const name = v.license.toLowerCase();
        const url = v.licenseUrl.toLowerCase();
        if (name.startsWith('cc0')) return !url.includes('publicdomain/zero');
        if (name.startsWith('pdm')) return !url.includes('publicdomain/mark');
        if (name.startsWith('by')) return !url.includes('licenses/by');
        return true;
      });
      expect(wrong.map(([k]) => k)).toEqual([]);
    });

    // A role keeps a photograph of its own only where the picture is of that job. Every field has
    // one, chosen by eye, so no brief is ever left without a photograph.
    it('gives every field a photograph for its roles to fall back to', () => {
      const images = read('brief-images.json') as { fields: Record<string, unknown> };
      const without = rates.fields.filter((f) => !(f.slug in images.fields));
      expect(without.map((f) => f.slug)).toEqual([]);
    });

    it('files every photograph under a role in the catalogue', () => {
      const images = read('brief-images.json') as { images: Record<string, unknown> };
      const slugs = new Set(rates.roles.map((r) => r.slug));
      expect(Object.keys(images.images).filter((k) => !slugs.has(k))).toEqual([]);
    });

    it('writes what the work is for every role, not one template for all of them', () => {
      const detail = read('brief-roles.json') as {
        roles: Record<string, { lede: string; titles: string[]; tools: string[]; workflows: string[]; outputs: string[] }>;
      };
      expect(Object.keys(detail.roles).sort()).toEqual(rates.roles.map((r) => r.slug).sort());
      // Two roles sharing a lede would mean a template wrote it rather than somebody in the field.
      const ledes = Object.values(detail.roles).map((r) => r.lede);
      expect(ledes).toEqual([...new Set(ledes)]);
      for (const [slug, r] of Object.entries(detail.roles)) {
        for (const list of [r.titles, r.tools, r.workflows, r.outputs]) {
          expect(list.length, slug).toBeGreaterThan(1);
          expect(list.every((x) => x.trim().length > 2), slug).toBe(true);
        }
      }
    });

    // A posted band is a decision about what we will pay. A Ledger figure is a measurement of what
    // was paid. Reading one as the other is the misreading this catalogue exists to prevent.
    it('never cites one of our own figures as the source of a band', () => {
      const ours = /\bLG-[A-Z]|\bour\b|\brealised\b|open ledger/i;
      const findings = [...rates.fields, ...rates.roles].filter((x) => ours.test(x.from));
      expect(findings.map((x) => x.slug)).toEqual([]);
    });
  });

  // Metric definitions describe what is measured, not a promise, so they are exempt.
  it('keeps commitment phrases inside gates', () => {
    const findings = strings
      .filter((s) => !s.gated && s.file !== 'metrics.json' && COMMITMENT_PHRASES.some((p) => p.test(s.text)))
      .map((s) => `${s.file}:${s.path}: ${s.text}`);
    expect(findings).toEqual([]);
  });

  // Keys are not compared with the component defaults: an app catalogue is expected to carry a
  // `component.*` key of its own and pass it to the component's `labels` prop.
  it('keeps message keys unique across the app catalogues', () => {
    const keys = messageFiles.flatMap((f) => Object.keys(read(f) as Record<string, string>));
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
  });

  /**
   * The four E-39 Standing-centre gates that shipped their live wording whether or not A-27 had
   * claimed the commitment, because the page passed one catalogue entry to both of `<Gate>`'s
   * props (ADR-0032). `<Gate>` now refuses that outright (`packages/ui/test/product.test.tsx`);
   * this pins the catalogue side, that each of the four really does have its own wording.
   */
  const SHIPPED_LIVE_UNCLAIMED: readonly (readonly [string, string])[] = [
    ['component.standing.rights.notice', 'component.standing.rights.noticePrelive'],
    ['component.standing.rights.reasons', 'component.standing.rights.reasonsPrelive'],
    ['component.standing.rights.review', 'component.standing.rights.reviewPrelive'],
    ['component.standing.rights.paid', 'component.standing.rights.paidPrelive'],
  ];

  it('never repeats a live variant word for word as its own pre-live variant', () => {
    const app: Record<string, string> = Object.assign(
      {},
      ...messageFiles.map((f) => read(f) as Record<string, string>),
    );
    const norm = (t: string): string => t.replace(/\s+/g, ' ').trim().toLowerCase();
    /** The names the catalogues give the live half of a `…Prelive` / `…Pre` key. */
    const liveKeyFor = (pre: string): string | undefined => {
      const base = pre.replace(/(?:Prelive|PreLive|prelive|Pre)$/, '');
      if (base === pre) return undefined;
      return [base, `${base}Live`, `${base}Body`, base.replace(/Live$/, '')].find(
        (k) => k !== pre && app[k] !== undefined,
      );
    };
    const swept = Object.keys(app).flatMap((pre) => {
      const live = liveKeyFor(pre);
      return live === undefined ? [] : [[live, pre] as const];
    });
    // The sweep is a heuristic over key names, so the four that actually shipped live are also
    // named outright: a rename must not quietly take them out of scope.
    for (const [live, pre] of SHIPPED_LIVE_UNCLAIMED) {
      expect(Object.keys(app)).toContain(live);
      expect(Object.keys(app)).toContain(pre);
    }
    expect(swept.length).toBeGreaterThanOrEqual(SHIPPED_LIVE_UNCLAIMED.length);
    const findings = [...swept, ...SHIPPED_LIVE_UNCLAIMED]
      .filter(([live, pre]) => norm(app[live] ?? '') === norm(app[pre] ?? ''))
      .map(([live, pre]) => `${pre} repeats ${live}: ${app[live]}`);
    expect([...new Set(findings)]).toEqual([]);
  });

  // `GatedSchema` requires both variants but does not require them to differ, so the same
  // sentence twice parses. `<Gate>` refuses it at render time; this catches it in the data.
  it('never repeats a live variant inside a content-catalogue gate', () => {
    const findings: string[] = [];
    let gates = 0;
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') {
        const g = v as { gate?: unknown; key?: unknown; live?: unknown; prelive?: unknown };
        if (g.gate !== undefined && typeof g.live === 'string' && typeof g.prelive === 'string') {
          gates += 1;
          const norm = (t: string): string => t.replace(/\s+/g, ' ').trim().toLowerCase();
          if (norm(g.live) === norm(g.prelive)) findings.push(`${String(g.key)}: ${g.live}`);
        }
        Object.values(v).forEach(walk);
      }
    };
    allFiles.forEach((f) => walk(read(f)));
    expect(gates).toBeGreaterThan(0);
    expect(findings).toEqual([]);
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

describe('GatedSchema refuses variants that say the same thing (CNT-GATE)', () => {
  const gate = (over: Record<string, unknown> = {}) => ({
    gate: ['C4'],
    key: 'M-07.hero.promise',
    live: 'Decided within the published window.',
    prelive: 'Planned: decided within a published window.',
    ...over,
  });

  it('parses a well-formed gate', () => {
    expect(GatedSchema.safeParse(gate()).success).toBe(true);
  });

  it('refuses identical variants, so the build fails rather than a page claiming it as live', () => {
    const same = gate({ prelive: 'Decided within the published window.' });
    expect(GatedSchema.safeParse(same).success).toBe(false);
  });

  it('treats a difference nobody could read as no difference', () => {
    // Case and whitespace only: the rendered sentence is the same either way.
    expect(GatedSchema.safeParse(gate({ prelive: 'decided within the   published window.' })).success).toBe(false);
    expect(GatedSchema.safeParse(gate({ prelive: ' Decided within the published window. ' })).success).toBe(false);
  });

  it('points the finding at the variant to fix', () => {
    const result = GatedSchema.safeParse(gate({ prelive: 'Decided within the published window.' }));
    expect(result.success).toBe(false);
    expect(result.success === false && result.error.issues[0]?.path).toEqual(['prelive']);
  });
});

/**
 * The release's legal catalogue (`src/server/content-runtime.ts`) is a hand-written import list,
 * because a Worker has no filesystem to enumerate `content/legal/` at run time. So an eleventh
 * legal document would be shipped and served by nothing: `GetLegalDocumentText` would return null
 * for a document a practitioner can be shown, or asked to sign. This test makes that impossible by
 * reading the catalogue as text, the one file whose shape is fixed by that constraint.
 */
describe('legal catalogue', () => {
  const runtime = readFileSync(join(root, '../src/server/content-runtime.ts'), 'utf8');
  /** `content/legal/terms.json` → `legal/terms.json`, to compare with `legalFiles`. */
  const relative = (path: string): string => path.replace(/^content\//, '');
  const catalogued = [...runtime.matchAll(/sourcePath:\s*'(content\/legal\/[^']+\.json)'/g)].map((m) => relative(m[1] ?? ''));
  const imported = [...runtime.matchAll(/from\s*'\.\.\/\.\.\/(content\/legal\/[^']+\.json)'/g)].map((m) => relative(m[1] ?? ''));

  it('serves every legal document in content/legal', () => {
    expect([...catalogued].sort()).toEqual([...legalFiles].sort());
  });

  it('imports the source behind every catalogue entry', () => {
    expect([...imported].sort()).toEqual([...catalogued].sort());
  });

  it('lists each document once', () => {
    expect(catalogued.filter((p, i) => catalogued.indexOf(p) !== i)).toEqual([]);
  });
});
