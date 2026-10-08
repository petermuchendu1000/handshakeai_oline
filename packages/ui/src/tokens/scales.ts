/**
 * Type, spacing, radius, elevation, motion and layout tokens.
 * Source: blueprint 01 §3.3 "Proposed foundation".
 */

export const fontFamily = {
  /** Display and headings only; never UI controls. */
  serif: "'Source Serif 4 Variable', 'Source Serif 4', Georgia, 'Times New Roman', serif",
  /** All app UI, body copy, forms, tables. */
  sans: "'Public Sans Variable', 'Public Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  /** Ledger values in tables, IDs, pay amounts, code. */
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

export const fontWeight = { regular: 400, medium: 500, semibold: 600 } as const;

export const lineHeight = {
  tight: 1.15,
  heading: 1.25,
  body: 1.5,
  reading: 1.65,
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

/** 4 inputs and chips · 6 buttons · 8 cards · 12 modals and sheets · pill for status tags only. */
export const radius = {
  input: 4,
  chip: 4,
  button: 6,
  card: 8,
  modal: 12,
  pill: 9999,
} as const;

/** Borders by default. One shadow level for popovers and sheets, one for modals. */
export const shadow = {
  popover: '0 1px 2px rgba(21, 24, 30, 0.08), 0 4px 12px rgba(21, 24, 30, 0.10)',
  modal: '0 2px 4px rgba(21, 24, 30, 0.10), 0 16px 40px rgba(21, 24, 30, 0.18)',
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
