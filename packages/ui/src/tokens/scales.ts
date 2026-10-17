/**
 * Type, spacing, radius, elevation, motion and layout tokens — the Walden brand theme.
 *
 * Source: Walden University's live `wal_base_2024` CSS (see ./color.ts for how it was read).
 * Values quoted as `[Walden]` are literals from that stylesheet; the rest are marked and say
 * where they come from. Spacing and layout are ours: Walden is a Drupal marketing site with no
 * signed-in application shell, so it has no rail, no workspace header and no reading measure.
 */

export const fontFamily = {
  /**
   * Display and headings only; never UI controls. [Walden] `"Noto Serif Bold", Times, serif` —
   * every `h1..h6` in the theme is a Noto Serif face. We load the variable cut and keep
   * Walden's own `Times, serif` fallback behind it.
   */
  serif: "'Noto Serif Variable', 'Noto Serif', Times, serif",
  /**
   * All app UI, body copy, forms, tables. [Walden] `"Muli Bold"/"Muli Semibold"/"Muli Regular",
   * Helvetica, Arial, sans-serif` — 168 of the theme's font-family declarations. Muli was
   * renamed Mulish upstream and is the same typeface; we load the variable cut and keep
   * Walden's own `Helvetica, Arial, sans-serif` fallback.
   */
  sans: "'Mulish Variable', 'Mulish', Muli, Helvetica, Arial, sans-serif",
  /**
   * Ledger values in tables, IDs, pay amounts, code. Walden has no monospace face anywhere in
   * its theme, so this one is ours: tabular figures are a requirement of the Open Ledger and
   * the pay sheet, and there is no Walden value to follow.
   */
  mono: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
} as const;

/** Type scale in px (rem at a 16px base, ratio about 1.25). Meta is never below 12. */
export const fontSize = {
  '12': 12,
  '14': 14,
  '16': 16,
  '17': 17, // workspace reading text 17/1.65
  '18': 18,
  '20': 20,
  '24': 24,
  '30': 30,
  '38': 38,
  '48': 48,
  '60': 60,
} as const;

/**
 * [Walden] ships three named cuts of each family — Regular, Semibold and Bold — so 400, 600 and
 * 700 are the brand's weights and `bold` is what its headings and buttons use
 * (`font-family:"Noto Serif Bold"`, `font-family:"Muli Bold"`). 500 is not a Walden weight; it
 * is kept because the app's dense tables and 12px meta rows need a step between 400 and 600
 * that Walden, a marketing site, never had to provide.
 */
export const fontWeight = { regular: 400, medium: 500, semibold: 600, bold: 700 } as const;

/**
 * Every ratio here is a [Walden] size/line-height pair — but MEASURED OFF THE RENDERED PAGE, not
 * read from one CSS rule, because Walden tightens its headings as they grow and a single ratio
 * gets the big ones wrong. On waldenu.edu's landing page, computed:
 *   `h1` 56px/72px = 1.286   ·   `h2` 48px/64px = 1.333   ·   `p` 16px/24px = 1.5
 * The earlier `heading: 1.5` came from `h2{font-size:2rem;line-height:3rem}`, which is the SMALL
 * h2; applied to a 48px display heading it is half a line too airy, and it is why our headings
 * did not read as Walden's.
 */
export const lineHeight = {
  /** [Walden] measured `h1` 56px/72px — display sizes tighten. */
  display: 1.29,
  /** [Walden] desktop `h3{font-size:2.625rem;line-height:3.5rem}`. */
  tight: 1.33,
  /** [Walden] measured `h2` 48px/64px. */
  heading: 1.33,
  /** [Walden] `h2{font-size:2rem;line-height:3rem}` — the SMALL h2 only, at 32px and below. */
  subhead: 1.5,
  /** [Walden] body text is `1rem/1.5rem`; `line-height:1.5rem` is its commonest declaration. */
  body: 1.5,
  /** [Walden] longform copy is `1.125rem/1.75rem`. */
  reading: 1.56,
} as const;

export const letterSpacing = {
  /** Display tracking is -0.5% at 48+. */
  display: '-0.005em',
  normal: '0',
  /** Eyebrows: small caps at 13px with +4% tracking. */
  eyebrow: '0.04em',
} as const;

/** 4px base: 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 96. */
export const space = {
  '1': 4,
  '2': 8,
  '3': 12,
  '4': 16,
  '6': 24,
  '8': 32,
  '12': 48,
  '16': 64,
  '24': 96,
} as const;

/**
 * Every radius is a [Walden] literal. The theme's signature is the contrast between a fully
 * rounded button and a square field:
 *   `.e-btn{border-radius:3rem}` · `input:not([type='radio']){border-radius:0}`
 *   cards `border-radius:0.5rem` (28 rules, its commonest) · sheets `1.25rem` (17 rules)
 *   small controls `0.25rem` (11 rules) · `input.form-checkbox{border-radius:0.125rem}`
 */
export const radius = {
  input: 0,
  chip: 4,
  button: 48,
  card: 8,
  modal: 20,
  pill: 9999,
} as const;

/**
 * Borders by default. Both levels are [Walden] literals: `0 0.25rem 0.5rem 0 rgba(0,0,0,0.16)`
 * is the theme's dominant elevation (42 rules, and what every button raises to on hover), and
 * `0 0.5rem 1rem 0 rgba(0,0,0,0.18)` is the one it reserves for overlays.
 */
export const shadow = {
  popover: '0 0.25rem 0.5rem 0 rgba(0, 0, 0, 0.16)',
  modal: '0 0.5rem 1rem 0 rgba(0, 0, 0, 0.18)',
} as const;

/** 120–200ms ease-out for state changes only; all off under prefers-reduced-motion. */
export const motion = {
  durationFast: '120ms',
  durationBase: '160ms',
  durationSlow: '200ms',
  easeOut: 'cubic-bezier(0.2, 0, 0, 1)',
} as const;

export const layout = {
  marketingMax: 1200,
  appMax: 1440,
  /** [build] blueprint says 72; "Engagements" at 12/500 needs 80 to fit without clipping. */
  railWidth: 80,
  labNavWidth: 240,
  opsNavWidth: 240,
  workspaceHeader: 56,
  marketingHeader: 64,
  gutterDesktop: 24,
  gutterMobile: 16,
  sectionGapDesktop: 96,
  sectionGapMobile: 64,
  readingMeasure: '72ch',
  hitTarget: 44,
  focusWidth: 2,
  focusOffset: 2,
} as const;

/** Breakpoints in px (blueprint: mobile < 768, desktop rail ≥ 1024, workspace reference 1280). */
export const breakpoint = {
  tablet: 768,
  desktop: 1024,
  wide: 1280,
} as const;
