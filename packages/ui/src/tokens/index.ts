import { color, colorTokenNames } from './color';
import {
  breakpoint,
  fontFamily,
  fontSize,
  fontWeight,
  layout,
  letterSpacing,
  lineHeight,
  motion,
  radius,
  shadow,
  space,
} from './scales';

export { color, colorTokenNames } from './color';
export type { ColorScale, ColorTokenName, ThemeName } from './color';
export * from './scales';
export { checkContrast, contrastRatio, contrastRequirements, relativeLuminance } from './contrast';
export type { ContrastRequirement, ContrastResult } from './contrast';

/** The whole token set as one object (for charts, emails and non-CSS consumers). */
export const tokens = {
  color,
  fontFamily,
  fontSize,
  fontWeight,
  lineHeight,
  letterSpacing,
  space,
  radius,
  shadow,
  motion,
  layout,
  breakpoint,
} as const;

/** `var(--pa-<name>)` for a colour token; the value follows the active theme. */
export function cssVar(name: (typeof colorTokenNames)[number]): `var(--pa-${string})` {
  return `var(--pa-${name})`;
}
