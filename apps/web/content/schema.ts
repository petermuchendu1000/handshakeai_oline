/**
 * Content model for the public site (module 23, `23` §2.2 and §4.1).
 *
 * The architecture's source format is MDX in the repository (`02` row 27). The web app has no
 * MDX compiler yet (it needs `@next/mdx` in `apps/web/package.json` and `next.config.ts`, which
 * this content set does not own), so pages are authored as JSON catalogues with this schema
 * instead: every UI string lives in a catalogue, never in JSX (`00` §13), and every
 * commitment-stating string is a `Gated` value with both variants (`23` CNT-GATE).
 * Moving to MDX later is mechanical: each block type maps to one MDX component.
 */
import { z } from 'zod';

export const COMMITMENT_IDS = [
  'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'C11',
  'C12', 'C13', 'C14', 'C15', 'C16', 'C17', 'C18', 'C19', 'C20', 'C21', 'C22',
] as const;
export type Commitment = (typeof COMMITMENT_IDS)[number];

/**
 * A commitment-stating string (playbook §3.4). `live` renders only when every listed
 * commitment is `claimed` in the Commitment Register (A-27); otherwise `prelive`.
 */
export const GatedSchema = z
  .strictObject({
    gate: z.array(z.enum(COMMITMENT_IDS)).min(1),
    key: z.string().regex(/^[MS]-\d{2}\.[a-z0-9.-]+$/),
    live: z.string().min(1),
    prelive: z.string().min(1),
  })
  /**
   * The two variants must SAY different things (`23` CNT-GATE). A gate whose variants are identical renders the
   * live promise whatever 25 reports, which is the fail-open defect that once shipped Good Standing promises as
   * live. `<Gate>` refuses such a pair at render time too; refusing it here makes the catalogue unparseable, so
   * the build fails instead of a page quietly claiming something that is not true yet.
   *
   * The comparison is on what each variant reads as, not on identity: case folded and whitespace collapsed, so a
   * difference that nobody could see in the rendered sentence buys no pass.
   */
  .refine((gated) => normaliseVariant(gated.live) !== normaliseVariant(gated.prelive), {
    error: 'A gate\'s live and prelive variants must say different things (CNT-GATE).',
    path: ['prelive'],
  });
export type Gated = z.infer<typeof GatedSchema>;

/** What a variant reads as: case folded, whitespace collapsed, surrounding space trimmed. */
function normaliseVariant(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * A sentence whose truth depends on whether we have launched, not on whether a commitment is
 * claimable.
 *
 * The site is written before it opens, so dozens of sentences carry the fact somewhere in them:
 * applications are not open, the agreement is a draft, those subprocessors are the ones we plan to
 * use. A commitment gate is the wrong tool for them, because none of them is a commitment: nothing
 * in A-27 says whether the doors are open. Writing both variants into the catalogue puts the same
 * discipline on them as on a gate. `prelaunch` is what the site says today. `live` is what the same
 * sentence says once we are running, and it reaches a page only in a preview build, which is refused
 * outright when `ENVIRONMENT=production`.
 *
 * It is not an escape hatch from the gates: a launch pair carrying a commitment phrase fails the
 * same check a plain string would, in either variant.
 */
export const LaunchedSchema = z
  .strictObject({
    /** Stable key, same shape as a gate's, so a pair can be found from the rendered page. */
    launch: z.string().regex(/^[MS]-\d{2}\.[a-z0-9.-]+$/),
    live: z.string().min(1),
    prelaunch: z.string().min(1),
  })
  .refine((v) => normaliseVariant(v.live) !== normaliseVariant(v.prelaunch), {
    error: 'A launch pair\'s two variants must say different things.',
    path: ['prelaunch'],
  });
export type Launched = z.infer<typeof LaunchedSchema>;

/** Plain text, gated text, or a sentence that changes at launch. Plain text never states a commitment. */
export const TextSchema = z.union([z.string().min(1), GatedSchema, LaunchedSchema]);
export type Text = z.infer<typeof TextSchema>;

/** True for the launch pair, which carries its key under `launch` rather than `gate`. */
export function isLaunched(value: unknown): value is Launched {
  return (
    typeof value === 'object' &&
    value !== null &&
    'launch' in value &&
    'live' in value &&
    'prelaunch' in value
  );
}

export const LinkSchema = z.strictObject({ href: z.string().min(1), label: z.string().min(1) });
export type ContentLink = z.infer<typeof LinkSchema>;

export const BlockSchema = z.union([
  z.strictObject({ p: TextSchema }),
  z.strictObject({ h3: z.string().min(1) }),
  z.strictObject({ list: z.array(TextSchema).min(1), ordered: z.boolean().optional() }),
  /** Plain-language aside before a clause (S §0.3 item 4). */
  z.strictObject({ aside: TextSchema }),
  z.strictObject({
    callout: z.strictObject({ title: z.string().optional(), body: z.array(TextSchema).min(1) }),
  }),
  z.strictObject({
    table: z.strictObject({
      /** A caption can carry "(draft)" today and not after launch, so it takes a launch pair. */
      caption: TextSchema,
      head: z.array(z.string()).min(2),
      rows: z.array(z.array(TextSchema).min(2)).min(1),
    }),
  }),
  z.strictObject({
    dl: z.array(z.strictObject({ term: z.string().min(1), def: TextSchema })).min(1),
  }),
  z.strictObject({ links: z.array(LinkSchema).min(1) }),
]);
export type Block = z.infer<typeof BlockSchema>;

export const CardSchema = z.strictObject({
  id: z.string().optional(),
  eyebrow: z.string().optional(),
  title: TextSchema,
  body: z.array(TextSchema).default([]),
  /** Status chip text, e.g. "Planned". Colour never carries the meaning alone, and the chip changes
   *  at launch along with the card it sits on: "Planned" above a body that reads as running is a
   *  card arguing with itself. */
  status: TextSchema.optional(),
  link: LinkSchema.optional(),
});
export type ContentCard = z.infer<typeof CardSchema>;

export const StepSchema = z.strictObject({
  id: z.string(),
  title: z.string().min(1),
  body: z.array(TextSchema).default([]),
  /** Labelled facts under the step ("Paid?", "Who is involved"). */
  facts: z.array(z.strictObject({ term: z.string(), def: TextSchema })).default([]),
  conditional: z.string().optional(),
});
export type ContentStep = z.infer<typeof StepSchema>;

export const FaqSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/),
  q: z.string().min(1),
  a: z.array(TextSchema).min(1),
  governedBy: LinkSchema.optional(),
});
export type FaqEntry = z.infer<typeof FaqSchema>;

export const SectionSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/),
  eyebrow: z.string().optional(),
  title: TextSchema,
  lede: TextSchema.optional(),
  /** `lab` renders an inset in the dark lab mood; `sunk` a well; `band` full-width rule-separated. */
  tone: z.enum(['default', 'sunk', 'lab']).default('default'),
  layout: z.enum(['text', 'cards', 'steps', 'faq', 'columns', 'split']).default('text'),
  blocks: z.array(BlockSchema).default([]),
  cards: z.array(CardSchema).default([]),
  steps: z.array(StepSchema).default([]),
  faq: z.array(FaqSchema).default([]),
  links: z.array(LinkSchema).default([]),
});
export type ContentSection = z.infer<typeof SectionSchema>;

export const HeroSchema = z.strictObject({
  eyebrow: z.string().optional(),
  title: TextSchema,
  lede: z.array(TextSchema).default([]),
  /** Status line under the H1 (policy version, in force since, or "Not yet in force"). */
  status: TextSchema.optional(),
  primary: LinkSchema.optional(),
  secondary: LinkSchema.optional(),
  microline: TextSchema.optional(),
});
export type ContentHero = z.infer<typeof HeroSchema>;

export const ClosingSchema = z.strictObject({
  title: TextSchema,
  body: TextSchema.optional(),
  primary: LinkSchema,
  secondary: LinkSchema.optional(),
});

export const PageSchema = z.strictObject({
  pageId: z.string().regex(/^[MS]-\d{2}$/),
  meta: z.strictObject({ title: z.string().min(1), description: z.string().min(1) }),
  hero: HeroSchema,
  sections: z.array(SectionSchema).default([]),
  closing: ClosingSchema.optional(),
  /** Free-form strings a page's bespoke layout needs (forms, empty states). A few of them say whether we
   *  have launched, so they take a launch pair like any other sentence. */
  strings: z.record(z.string(), TextSchema).default({}),
});
export type ContentPage = z.infer<typeof PageSchema>;

/* Legal documents (S §0.3, `23` content.legal_document_versions) ----------------------------- */

export const LegalSectionSchema = z.strictObject({
  /** Stable anchor, e.g. `s7-pay`. */
  id: z.string().regex(/^s\d+-[a-z0-9-]+$/),
  title: z.string().min(1),
  /** One-paragraph plain-language aside (2px review rule), optional. */
  plain: TextSchema.optional(),
  blocks: z.array(BlockSchema).min(1),
});
export type LegalSection = z.infer<typeof LegalSectionSchema>;

export const LegalDocumentSchema = z.strictObject({
  pageId: z.string().regex(/^S-\d{2}$/),
  key: z.enum([
    'terms',
    'privacy',
    'privacy_practitioners',
    'privacy_requests_form',
    'practitioner_agreement',
    'client_terms',
    'dpa',
    'cookies',
    'subprocessors',
    'responsible_disclosure',
  ]),
  route: z.string().regex(/^\//),
  title: z.string().min(1),
  description: z.string().min(1),
  appliesTo: z.enum(['Everyone', 'Practitioners', 'AI labs']),
  versionLabel: z.string().regex(/^v\d+\.\d+$/),
  /** Draft documents have no effective date (status `scheduled` is not reached until Legal signs). */
  status: z.literal('draft'),
  lastUpdated: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mood: z.enum(['paper', 'lab']).default('paper'),
  plainSummary: z.array(TextSchema).min(1).max(8),
  changeSummary: z.string().min(1).max(500),
  sections: z.array(LegalSectionSchema).min(1),
  contact: z.strictObject({ role: z.string(), email: z.email() }),
});
export type LegalDocument = z.infer<typeof LegalDocumentSchema>;

/** Parses a page catalogue at module load; a malformed catalogue fails the build and tests. */
export function definePage(json: unknown): ContentPage {
  return PageSchema.parse(json);
}

export function defineLegalDocument(json: unknown): LegalDocument {
  return LegalDocumentSchema.parse(json);
}

/** Every string in a value, with whether it sits inside a gate (for the copy tests). */
export function collectStrings(
  value: unknown,
  path = '',
  out: { path: string; text: string; gated: boolean }[] = [],
  gated = false,
): { path: string; text: string; gated: boolean }[] {
  if (typeof value === 'string') {
    out.push({ path, text: value, gated });
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => collectStrings(v, `${path}[${i}]`, out, gated));
  } else if (value && typeof value === 'object') {
    const isGate = 'gate' in value && 'live' in value && 'prelive' in value;
    // A launch pair is not a gate: both of its variants are linted as ordinary public copy, so a
    // commitment phrase cannot ride into one. Only its key is skipped.
    const launched = isLaunched(value);
    for (const [k, v] of Object.entries(value)) {
      if (isGate && (k === 'gate' || k === 'key')) continue;
      if (launched && k === 'launch') continue;
      collectStrings(v, path ? `${path}.${k}` : k, out, gated || isGate);
    }
  }
  return out;
}

/* M-03 field landing template (one catalogue, one entry per field) ----------------------- */

export const FieldEntrySchema = z.strictObject({
  name: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  eyebrow: z.string().min(1),
  h1: z.string().min(1),
  lede: z.string().min(1),
  used: z.array(z.strictObject({ title: z.string(), body: z.string() })).min(1),
  faq: z.array(z.strictObject({ id: z.string().regex(/^[a-z0-9-]+$/), q: z.string(), a: z.string() })),
});
export type FieldEntry = z.infer<typeof FieldEntrySchema>;

export const FieldsCatalogueSchema = z.strictObject({
  template: z.record(z.string(), TextSchema),
  fields: z.record(z.string().regex(/^[a-z-]+$/), FieldEntrySchema),
});
export type FieldsCatalogue = z.infer<typeof FieldsCatalogueSchema>;

/* Posted rate bands, one per panel (M-01 section 4) -------------------------------------- */

/**
 * A posted band is what we will pay on a brief, which is a decision we are making. It is not a
 * measurement of what anyone has earned, so it never stands in for an Open Ledger figure: the
 * Ledger's LG-PAY-MED is realised pay and replaces these the moment it exists.
 *
 * Both ends are numbers, so a page formats them and no prose figure can be smuggled in, and every
 * band names the published market rate it was set against. Hand-typed money is otherwise banned
 * across every catalogue (CNT-RAW-NUMBER); this file is the one declared home for it, and it is
 * declared because the figures carry their source and their as-of date with them.
 */
const SLUG = /^[a-z0-9-]+$/;

/** A discipline, with the band the market supports for its senior grade. */
export const RateFieldSchema = z
  .strictObject({
    slug: z.string().regex(SLUG),
    name: z.string().min(1),
    low: z.number().int().positive(),
    high: z.number().int().positive(),
    from: z.string().min(10),
  })
  .refine((f) => f.high > f.low, { message: 'a band needs two different ends, low then high' });
export type RateField = z.infer<typeof RateFieldSchema>;

export const PanelRateSchema = z
  .strictObject({
    slug: z.string().regex(SLUG),
    /** The role, which is what a card is titled: a specialist looks for themselves, not a subject. */
    name: z.string().min(1),
    /** The field's slug. The board filters by field; the card names the role. */
    field: z.string().regex(SLUG),
    bar: z.string().min(1),
    tier: z.enum(['lead', 'core', 'support']),
    low: z.number().int().positive(),
    high: z.number().int().positive(),
    from: z.string().min(10),
    /** On the home page. One role per field, the grade a visitor is likeliest to recognise. */
    trending: z.literal(true).optional(),
  })
  .refine((r) => r.high > r.low, { message: 'a band needs two different ends, low then high' });
export type PanelRate = z.infer<typeof PanelRateSchema>;

export const PanelRatesSchema = z
  .strictObject({
    _source: z.string().min(1),
    asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    currency: z.enum(['USD', 'GBP', 'EUR']),
    market: z.string().min(1),
    fields: z.array(RateFieldSchema).min(1),
    roles: z.array(PanelRateSchema).min(1),
  })
  .refine((c) => c.roles.every((r) => c.fields.some((f) => f.slug === r.field)), {
    message: 'every role belongs to a field in the same catalogue',
  });
export type PanelRates = z.infer<typeof PanelRatesSchema>;

/* The seeded Ledger edition (M-01 band, M-20) --------------------------------------------- */

const LedgerValueSchema = z.strictObject({
  kind: z.enum(['count', 'ratio_bps', 'money_minor', 'money_minor_per_hour', 'seconds', 'days', 'coefficient']),
  int: z.string().regex(/^-?\d+$/).optional(),
  dec: z.string().regex(/^-?\d+(\.\d+)?$/).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
});

const LedgerSeedFigureSchema = z.strictObject({
  key: z.string().regex(/^LG-[A-Z0-9]+(-[A-Z0-9]+)*$/),
  slug: z.string().min(1),
  name: z.string().min(1),
  component: z.string().min(1),
  state: z.enum(['published', 'suppressed']),
  value: LedgerValueSchema,
  n: z.number().int().nonnegative(),
  /** The plain definition M-20 shows under the figure. Every figure has one or it is not publishable. */
  plain: z.string().min(20),
  target: z.strictObject({ direction: z.enum(['at_least', 'at_most', 'equal', 'none']), value: z.string() }).optional(),
  /** The commitments the metric proves, from `20` §2.3. Carried as provenance, not rendered. */
  commitments: z.string().min(2),
});

export const LedgerEditionSchema = z
  .strictObject({
    _source: z.string().min(1),
    quarter: z.string().regex(/^\d{4}-Q[1-4]$/),
    revisionNo: z.number().int().positive(),
    publishedAt: z.string(),
    auditStatus: z.enum(['unaudited', 'audited']),
    auditorName: z.string().nullable(),
    methodVersionNo: z.number().int().positive(),
    citation: z.string().min(10),
    period: z.strictObject({ type: z.literal('quarter'), start: z.string(), end: z.string() }),
    artifacts: z.array(z.strictObject({ kind: z.string(), url: z.string().nullable(), sha256: z.string().regex(/^[0-9a-f]{64}$/) })),
    headline: z.array(z.string()).min(1),
    changeVsPrevious: z.record(z.string(), z.string()),
    groups: z.array(z.strictObject({ groupKey: z.string(), metrics: z.array(z.string()).min(1) })).min(1),
    figures: z.array(LedgerSeedFigureSchema).min(1),
    /** A published edition that reports only good news is a brochure, so a shortfall says what changed. */
    shortfalls: z.array(z.strictObject({ metricKey: z.string(), bodyMd: z.string().min(40), whatChanges: z.string().min(20) })),
    restatements: z.array(z.strictObject({ metricKey: z.string(), quarter: z.string(), revisionNo: z.number().int().positive(), reason: z.string().min(20) })),
    previousQuarters: z.array(z.strictObject({ quarter: z.string(), publishedAt: z.string(), revisionNo: z.number().int().positive() })),
    /** The six M-01 band slots, each naming the figure it shows, so the band and M-20 cannot drift. */
    band: z
      .array(
        z.strictObject({
          slot: z.string(),
          key: z.string(),
          component: z.string(),
          unit: z.string().min(1),
          sample: z.string().min(1),
          /** Renders the ratio as "3 of 11" rather than a percentage. */
          asCountOf: z.number().int().positive().optional(),
        }),
      )
      .length(6),
  })
  .refine((e) => e.band.every((b) => e.figures.some((f) => f.key === b.key && f.component === b.component)), {
    message: 'every band slot names a figure in this edition',
  })
  .refine((e) => e.headline.every((k) => e.figures.some((f) => f.key === k)), {
    message: 'every headline key names a figure in this edition',
  })
  .refine((e) => e.groups.every((g) => g.metrics.every((k) => e.figures.some((f) => f.key === k))), {
    message: 'every grouped key names a figure in this edition',
  });
export type LedgerEdition = z.infer<typeof LedgerEditionSchema>;

/* The seeded jurisdiction list (M-13) ----------------------------------------------------- */

export const EligibilitySeedSchema = z
  .strictObject({
    _source: z.string().min(1),
    asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    versionNo: z.number().int().positive(),
    rows: z
      .array(
        z.strictObject({
          countryCode: z.string().regex(/^[A-Z]{2}$/),
          countryName: z.string().min(2),
          eligibility: z.enum(['eligible', 'not_yet', 'not_possible']),
          reasonCategory: z.enum(['no_entity', 'no_payout_rail', 'classification_review', 'sanctions']).nullable(),
          expectedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
          waitlistAllowed: z.boolean(),
          publicNoteKey: z.string().nullable(),
        }),
      )
      .min(1),
  })
  // An eligible country needs no reason; every other answer owes one. "No" without a reason is the
  // thing this page exists to not be.
  .refine((e) => e.rows.every((r) => (r.eligibility === 'eligible') === (r.reasonCategory === null)), {
    message: 'every answer but eligible carries a reason, and eligible carries none',
  })
  // A country that is coming says when, and can be waited on. One that never will be says neither.
  .refine((e) => e.rows.every((r) => (r.eligibility === 'not_yet') === (r.expectedOn !== null)), {
    message: 'not_yet names the date it is expected, and nothing else does',
  })
  .refine((e) => e.rows.every((r) => r.waitlistAllowed === (r.eligibility === 'not_yet')), {
    message: 'a waitlist is offered where, and only where, the answer is not yet',
  })
  .refine((e) => new Set(e.rows.map((r) => r.countryCode)).size === e.rows.length, {
    message: 'a country appears once',
  });
export type EligibilitySeed = z.infer<typeof EligibilitySeedSchema>;

/* The seeded public pay sheet (M-10) ------------------------------------------------------ */

export const PaySheetSchema = z
  .strictObject({
    _source: z.string().min(1),
    method: z.strictObject({
      versionNo: z.number().int().positive(),
      effectiveFromAt: z.string(),
      locationPolicy: z.enum(['parity', 'location_table']),
      overrunCapKind: z.enum(['multiple_of_estimate_max', 'fixed_per_subject']),
      /** `17` checks this above 10000, so a published cap always sits above the estimate. */
      overrunCapMultipleBps: z.number().int().gt(10000),
      protectedPremiumBps: z.number().int().nonnegative(),
      changelog: z.string().min(10),
      cards: z
        .array(
          z.strictObject({
            paySubject: z.enum([
              'pairwise', 'ranked', 'rubric_grade', 'rubric_author', 'reference_response', 'code',
              'qualification', 'training', 'calibration', 'referee_review', 'screening', 'standby',
              'background_check', 'reference_letter', 'counselling_session', 'contribution',
            ]),
            rateMinor: z.number().int().positive(),
            rateUnit: z.enum(['hour', 'brief', 'item', 'review', 'module', 'unit']),
            estimateMinSeconds: z.number().int().positive().nullable(),
            estimateMaxSeconds: z.number().int().positive().nullable(),
          }),
        )
        .min(1),
    }),
    schedule: z.strictObject({
      cadence: z.string().min(1),
      cutoffWeekday: z.number().int().min(1).max(7),
      cutoffTimeUtc: z.string().regex(/^\d{2}:\d{2}$/),
      payDayOffsetBusinessDays: z.number().int().positive(),
      referenceTimeZone: z.string().min(1),
      methodChangeHoldHours: z.number().int().positive(),
      upcoming: z
        .array(
          z.strictObject({
            periodStartAt: z.string(),
            cutoffAt: z.string(),
            scheduledPayOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            sendNotBeforeAt: z.string(),
            status: z.enum(['open', 'closed', 'paid']),
          }),
        )
        .min(1),
    }),
    rails: z
      .array(
        z.strictObject({
          countryCode: z.string().length(2),
          rail: z.enum(['stripe_connect', 'stripe_global_payouts', 'wise']),
          payoutCurrency: z.string().regex(/^[A-Z]{3}$/),
          feeBorneBy: z.enum(['platform', 'practitioner']),
          speedMinBusinessDays: z.number().int().nonnegative(),
          speedMaxBusinessDays: z.number().int().nonnegative(),
        }),
      )
      .min(1),
  })
  .refine((s) => s.method.cards.every((c) => (c.estimateMinSeconds === null) === (c.estimateMaxSeconds === null)), {
    message: 'an estimate has both ends or neither',
  })
  .refine((s) => s.rails.every((r) => r.speedMaxBusinessDays >= r.speedMinBusinessDays), {
    message: 'a payout speed runs from its fastest to its slowest',
  });
export type PaySheet = z.infer<typeof PaySheetSchema>;

/* What a brief pays for (M-05) ----------------------------------------------------------- */

export const PayUnitSchema = z.strictObject({
  slug: z.enum(['question', 'rubric', 'rating']),
  name: z.string().min(1),
  minMinutes: z.number().int().positive(),
  maxMinutes: z.number().int().positive(),
  /** The published price this estimate was inferred from. No estimate without one. */
  from: z.string().min(1),
});
export type PayUnit = z.infer<typeof PayUnitSchema>;

export const PayUnitsSchema = z
  .strictObject({
    _source: z.string().min(1),
    asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** What is still owed before a brief is posted, named rather than left to be discovered. */
    owed: z.string().min(1),
    /** `17` requires the published cap to sit above the estimate maximum, so this is above 1. */
    overrunCapMultiple: z.number().gt(1),
    overrunCapFrom: z.string().min(1),
    units: z.array(PayUnitSchema).min(1),
  })
  .refine((c) => c.units.every((u) => u.maxMinutes > u.minMinutes), {
    message: 'an estimate range runs from its minimum to a larger maximum',
  });
export type PayUnits = z.infer<typeof PayUnitsSchema>;

/* What each role does (M-05) ------------------------------------------------------------- */

export const BriefRoleSchema = z.strictObject({
  /** The one line only somebody in the role would write. */
  lede: z.string().min(20),
  /** "engineers who work on live electricity networks", for the overview's first sentence. */
  who: z.string().min(10),
  /** "on live transmission or distribution networks", for the experience line. */
  domain: z.string().min(5),
  /** The last entry in the list of equivalent posts. */
  equivalent: z.string().min(10),
  years: z.number().int().min(1).max(10),
  titles: z.array(z.string().min(2)).min(2),
  tools: z.array(z.string().min(2)).min(2),
  workflows: z.array(z.string().min(2)).min(2),
  outputs: z.array(z.string().min(2)).min(2),
});
export type BriefRole = z.infer<typeof BriefRoleSchema>;

export const BriefRolesSchema = z.strictObject({
  _source: z.string().min(1),
  roles: z.record(z.string().regex(SLUG), BriefRoleSchema),
});

/* The seeded diligence library (M-31, M-32, L-26) ----------------------------------------- */

/**
 * The documents a trust centre publishes, in the shape `content.ListDiligenceDocuments` answers.
 *
 * Every row carries a status line that says what is true today. A pending row names the date it is expected and
 * never implies the document exists; nothing here claims a certification we do not hold, which is the rule the
 * `UploadDiligenceDocument` guard enforces server side (CNT-9).
 */
export const DiligenceSeedSchema = z
  .strictObject({
    _source: z.string().min(1),
    asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** The reply time a request gets, stated the way the market states it. */
    responseDays: z.number().int().positive(),
    rows: z
      .array(
        z.strictObject({
          seriesKey: z.string().regex(SLUG),
          category: z.enum([
            'ownership', 'governance', 'exclusivity', 'security_attestation', 'segregation', 'subprocessors',
            'insurance', 'classification_opinion', 'practitioner_agreement', 'ip_provenance', 'authenticity_policy',
            'ai_act_support', 'open_ledger', 'litigation', 'policy', 'questionnaire_prefill',
          ]),
          title: z.string().min(3),
          versionLabel: z.string().min(1),
          documentOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
          statusLine: z.string().min(20),
          accessMode: z.enum(['public', 'signed_in_lab', 'nda_request', 'on_call']),
          jurisdiction: z.string().nullable(),
          expectedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
          status: z.enum(['pending', 'current']),
        }),
      )
      .min(1),
  })
  // A document that exists is dated; one that does not says when it is expected. Neither does both, because a
  // row with a date and an expected date is a row nobody can read.
  .refine((d) => d.rows.every((r) => (r.status === 'current') === (r.documentOn !== null)), {
    message: 'a current document carries its date, and a pending one carries none',
  })
  .refine((d) => d.rows.every((r) => (r.status === 'pending') === (r.expectedOn !== null)), {
    message: 'a pending document says when it is expected, and a current one does not',
  })
  .refine((d) => new Set(d.rows.map((r) => r.seriesKey)).size === d.rows.length, {
    message: 'a series appears once',
  });
export type DiligenceSeed = z.infer<typeof DiligenceSeedSchema>;

/* The seeded service status (S-12) -------------------------------------------------------- */

const SERVICE_COMPONENT = z.enum([
  'sign_in', 'workspace', 'work_log', 'pay_pages', 'notifications', 'pay_runs', 'client_portal',
  'deliveries_api', 'data_downloads', 'public_site',
]);

export const ServiceStatusSeedSchema = z
  .strictObject({
    _source: z.string().min(1),
    asOf: z.string(),
    incidents: z
      .array(
        z.strictObject({
          ref: z.string().regex(/^INC-\d{4}-\d{3}$/),
          kind: z.enum(['service', 'pay_run', 'integrity', 'personal_data_breach']),
          title: z.string().min(5),
          status: z.enum(['investigating', 'identified', 'monitoring', 'resolved']),
          impact: z.enum(['none', 'minor', 'major', 'critical']),
          affectedComponents: z.array(SERVICE_COMPONENT).min(1),
          /** What it meant for the reader, which is the part a status page usually leaves out. */
          whatItMeans: z.string().min(30),
          workLogCredit: z.boolean(),
          startedAt: z.string(),
          resolvedAt: z.string().nullable(),
          updates: z
            .array(z.strictObject({ status: z.string().min(3), body: z.string().min(10), recordedAt: z.string() }))
            .min(1),
        }),
      )
      .min(1),
    maintenance: z.array(
      z.strictObject({
        title: z.string().min(5),
        status: z.enum(['scheduled', 'in_progress', 'overrunning', 'completed', 'cancelled']),
        startsAt: z.string(),
        endsAt: z.string(),
        expectedEndAt: z.string(),
        affectedComponents: z.array(SERVICE_COMPONENT).min(1),
        affectedHosts: z.array(z.enum(['app', 'labs', 'ops', 'api'])).min(1),
        announceFrom: z.string(),
        deadlineShiftSeconds: z.number().int().nonnegative(),
      }),
    ),
  })
  // An incident that is over says when it ended. One that is still open does not.
  .refine((s) => s.incidents.every((i) => (i.status === 'resolved') === (i.resolvedAt !== null)), {
    message: 'a resolved incident carries the time it was resolved, and an open one carries none',
  })
  .refine((s) => new Set(s.incidents.map((i) => i.ref)).size === s.incidents.length, {
    message: 'an incident reference appears once',
  });
export type ServiceStatusSeed = z.infer<typeof ServiceStatusSeedSchema>;

/* The method behind each published figure (M-21) ------------------------------------------ */

/**
 * What a figure counts, what it divides by, and what it leaves out.
 *
 * M-21 is the page a reader reaches from "How this is measured" under any figure on the site. The exclusions
 * are the part that matters: a figure is only as honest as the rows it drops, so every method states them.
 */
export const MetricMethodSchema = z
  .strictObject({
    _source: z.string().min(1),
    effectiveFromQuarter: z.string().regex(/^\d{4}-Q[1-4]$/),
    methods: z.record(
      z.string().regex(/^LG-[A-Z0-9]+(-[A-Z0-9]+)*$/),
      z.strictObject({
        unitLabel: z.string().min(1),
        numerator: z.string().min(20),
        denominator: z.string().min(20).nullable(),
        inclusionRules: z.string().min(20),
        exclusionRules: z.string().min(20),
      }),
    ),
    /** The pages that show the figure, by blueprint ID, so a change to a method knows who it reaches. */
    consumers: z.record(z.string().regex(/^LG-[A-Z0-9]+(-[A-Z0-9]+)*$/), z.array(z.string().regex(/^[MSEWLA]-\d{2}$/)).min(1)),
  })
  .refine((m) => Object.keys(m.consumers).every((k) => k in m.methods), {
    message: 'every metric with consumers has a method',
  });
export type MetricMethod = z.infer<typeof MetricMethodSchema>;
