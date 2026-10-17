import { color, type ColorTokenName, type ThemeName } from './color';

/** WCAG 2.x relative luminance of an sRGB hex colour. */
export function relativeLuminance(hex: string): number {
  const h = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new Error(`Not a 6-digit hex colour: ${hex}`);
  const channel = (i: number): number => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

/** WCAG 2.x contrast ratio between two hex colours (1–21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export type ContrastRequirement = {
  fg: ColorTokenName;
  bg: ColorTokenName;
  /**
   * 4.5 for text (including meta, blueprint §3.2); 3 for UI boundaries and glyphs
   * (WCAG 1.4.11) and for large text only, meaning 24px up, or 18.66px bold up (WCAG 1.4.3).
   */
  min: 4.5 | 3;
  use: string;
};

const grounds = ['paper', 'surface', 'surface-sunk'] as const satisfies readonly ColorTokenName[];
const textOnGround = [
  'ink-900',
  'heading',
  'ink-700',
  'ink-600',
  'ink-500',
  'action',
  'action-hover',
  'brand-text',
  'standing',
  'notice',
  'review',
  'restricted',
] as const satisfies readonly ColorTokenName[];
const statuses = ['standing', 'notice', 'review', 'restricted'] as const;

/**
 * Every foreground/background pairing the components use. Components must not
 * place a token on a background that is not listed here. Notably: Walden Gold darkened to
 * `seal` is only allowed as text on paper and surface (4.30:1 on surface-sunk fails), and
 * never on `seal-fill`, which is Walden Gold itself (2.72:1) and carries `on-seal-fill` instead,
 * which is Walden's own navy-on-gold `.e-btn--primary` pairing.
 */
export const contrastRequirements: readonly ContrastRequirement[] = [
  ...textOnGround.flatMap((fg) =>
    grounds.map((bg) => ({ fg, bg, min: 4.5 as const, use: `${fg} text on ${bg}` })),
  ),
  { fg: 'seal', bg: 'paper', min: 4.5, use: 'brass seal text on paper' },
  { fg: 'seal', bg: 'surface', min: 4.5, use: 'brass seal text on surface' },
  { fg: 'on-seal-fill', bg: 'seal-fill', min: 4.5, use: 'text on brass seal fill' },
  { fg: 'on-brand', bg: 'brand', min: 4.5, use: 'type on a brand teal band' },
  // Walden's own brighter teal carries white at 3.86:1, which is under the 4.5 body text needs
  // and over the 3 large text needs. It is declared at 3 so the gate holds it to display sizes
  // and fails the build if the hue is ever touched; body copy belongs on `brand` (7.07:1).
  { fg: 'on-brand', bg: 'brand-bright', min: 3, use: 'display type on the brighter teal band' },
  { fg: 'on-action', bg: 'action', min: 4.5, use: 'primary button label' },
  { fg: 'on-action', bg: 'action-hover', min: 4.5, use: 'primary button label, hover' },
  { fg: 'on-restricted', bg: 'restricted', min: 4.5, use: 'destructive button label' },
  ...statuses.flatMap((s) => [
    {
      fg: s,
      bg: `${s}-bg` as ColorTokenName,
      min: 4.5 as const,
      use: `${s} chip text on its tint`,
    },
    {
      fg: 'ink-900' as const,
      bg: `${s}-bg` as ColorTokenName,
      min: 4.5 as const,
      use: `banner body on ${s} tint`,
    },
    {
      fg: 'heading' as const,
      bg: `${s}-bg` as ColorTokenName,
      min: 4.5 as const,
      use: `banner heading on ${s} tint`,
    },
    {
      fg: 'ink-700' as const,
      bg: `${s}-bg` as ColorTokenName,
      min: 4.5 as const,
      use: `banner meta on ${s} tint`,
    },
    {
      fg: 'action' as const,
      bg: `${s}-bg` as ColorTokenName,
      min: 4.5 as const,
      use: `link inside ${s} banner`,
    },
  ]),
  ...grounds.flatMap((bg) => [
    { fg: 'line-strong' as const, bg, min: 3 as const, use: `form-control border on ${bg}` },
    { fg: 'focus' as const, bg, min: 3 as const, use: `focus ring on ${bg}` },
  ]),
  { fg: 'action', bg: 'paper', min: 3, use: 'primary button boundary on paper' },
  { fg: 'action', bg: 'surface', min: 3, use: 'primary button boundary on surface' },
];

export type ContrastResult = ContrastRequirement & {
  theme: ThemeName;
  fgHex: string;
  bgHex: string;
  ratio: number;
  pass: boolean;
};

export function checkContrast(themes: readonly ThemeName[] = ['light', 'dark']): ContrastResult[] {
  return themes.flatMap((theme) =>
    contrastRequirements.map((req) => {
      const fgHex = color[theme][req.fg];
      const bgHex = color[theme][req.bg];
      const ratio = contrastRatio(fgHex, bgHex);
      return { ...req, theme, fgHex, bgHex, ratio, pass: ratio >= req.min };
    }),
  );
}
