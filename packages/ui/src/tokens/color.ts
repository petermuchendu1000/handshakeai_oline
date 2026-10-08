/**
 * Colour tokens. Source: design_research/blueprint/01_recommendation_and_architecture.md §3.3
 * (light "paper" mood and dark "lab" mood). Values marked [build] were not given by the
 * blueprint and were chosen during the build; scripts/check-contrast.ts verifies every pair
 * in ./contrast.ts against WCAG 2.2 AA.
 */
export const colorTokenNames = [
  'ink-900',
  'ink-700',
  'ink-600',
  'ink-500',
  'line',
  'line-strong',
  'paper',
  'surface',
  'surface-sunk',
  'action',
  'action-hover',
  'on-action',
  'focus',
  'seal',
  'seal-fill',
  'on-seal-fill',
  'standing',
  'standing-bg',
  'notice',
  'notice-bg',
  'review',
  'review-bg',
  'restricted',
  'restricted-bg',
  'on-restricted',
] as const;

export type ColorTokenName = (typeof colorTokenNames)[number];
export type ThemeName = 'light' | 'dark';
export type ColorScale = Readonly<Record<ColorTokenName, `#${string}`>>;

export const color: Readonly<Record<ThemeName, ColorScale>> = {
  light: {
    'ink-900': '#15181E',
    'ink-700': '#3B404A',
    'ink-600': '#4A505B', // [build] blueprint names ink-600 as the meta floor but gives no value
    'ink-500': '#5B6170',
    line: '#DCD9D1',
    'line-strong': '#8C8981', // [build] form-control borders need 3:1 (WCAG 1.4.11)
    paper: '#FAF9F6',
    surface: '#FFFFFF',
    'surface-sunk': '#F2F0EA',
    action: '#1F3355',
    'action-hover': '#16263F',
    'on-action': '#FFFFFF', // [build]
    focus: '#1F3355', // focus ring = action (blueprint §3.3)
    seal: '#8A6A1E',
    'seal-fill': '#E9D9A8',
    'on-seal-fill': '#15181E', // brass on brass fill is 3.6:1, so the fill carries ink-900
    standing: '#1E6B47',
    'standing-bg': '#E6F2EB',
    notice: '#8F5200',
    'notice-bg': '#FFF3DC',
    review: '#24589E',
    'review-bg': '#E7EEF8',
    restricted: '#A3271F',
    'restricted-bg': '#FBE9E7',
    'on-restricted': '#FFFFFF', // [build] destructive button text
  },
  dark: {
    'ink-900': '#ECEAE5',
    'ink-700': '#C4C2BC',
    'ink-600': '#B0AEA8', // [build]
    'ink-500': '#9C9A94',
    line: '#2C333C',
    'line-strong': '#6B7480', // [build]
    paper: '#0F1318',
    surface: '#161B22',
    'surface-sunk': '#1D232B',
    action: '#9DB4DA',
    'action-hover': '#B7C9E6',
    'on-action': '#0F1318', // [build]
    focus: '#9DB4DA',
    seal: '#D6B65E',
    'seal-fill': '#3A311A', // [build] blueprint gives no dark seal fill
    'on-seal-fill': '#ECEAE5', // [build]
    standing: '#6CC79A',
    'standing-bg': '#122A20', // [build] dark tints are not in the blueprint
    notice: '#F0B45A',
    'notice-bg': '#2E2312', // [build]
    review: '#86AEE6',
    'review-bg': '#15253B', // [build]
    restricted: '#F08A80',
    'restricted-bg': '#35191B', // [build]
    'on-restricted': '#0F1318', // [build]
  },
};
