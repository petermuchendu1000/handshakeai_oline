/**
 * Colour tokens: the Walden brand palette.
 *
 * SOURCE OF TRUTH: Walden University's live theme `wal_base_2024`, read from the served
 * stylesheets of waldenu.edu (1.41 MB + 56.8 KB of CSS, extracted 2026-10-16). Every value below
 * is either
 *   (a) a LITERAL from that CSS, quoted with the rule it comes from, or
 *   (b) a DERIVATION, marked `[derived]`: the same HSL hue and saturation as a named Walden
 *       colour, with lightness walked in 0.002 steps until the pairing it has to carry reaches
 *       WCAG 2.2 AA. The measured ratio is recorded on the line.
 * Nothing here is chosen by eye, and nothing is invented: a token that cannot hold a Walden
 * literal says which Walden colour it came from and why the literal could not stand.
 *
 * Walden's own palette by frequency in that CSS: #000000 (410) #ffffff (396) #00334c (227)
 * #006580 (125) #cccccc (111) #00a887 (107) #444444 (99) #fdb71a (87) #faf8f6 (63) #eef4f5 (58)
 * #aaaaaa (45) #008ea9 (45) #666666 (22) #5a5d66 (17) #1a1a1a (15) #8c0606 (11) #51a351 (9)
 * #003b4c (9) #00657c (6).
 *
 * FOUR PLACES WALDEN'S OWN VALUES FAIL WCAG 2.2 AA, and what we do instead:
 *   1. Every Walden button turns green on hover, `background-color:#00a887;color:#ffffff`, which
 *      measures 3.02:1 against the 4.5 AA needs for text. `action-hover` keeps the green hue and
 *      darkens it to the first point that carries white (5.03:1).
 *   2. Walden's form-control border is `input{border:1px solid #b0aeb0}` (2.2:1) and its hairline
 *      grey is #aaaaaa (2.09:1 on the sunk ground), both under the 3:1 WCAG 1.4.11 needs for a
 *      control boundary. `line-strong` darkens #aaaaaa to 3.03:1. Walden's #cccccc hairline is
 *      kept as `line`, which is decoration and carries no requirement.
 *   3. Walden Gold #fdb71a is 1.76:1 on white, so it cannot be text. It is kept exactly where
 *      Walden uses it, as a FILL with navy on top (`.e-btn--primary`, 7.58:1), and `seal`,
 *      `notice` are the same gold darkened until they can be read as text.
 *   4. Walden's utility bar puts white on its brighter teal #008ea9, which measures 3.86:1: over
 *      the 3:1 WCAG 1.4.3 needs for large text, under the 4.5:1 for body. `brand-bright` keeps the
 *      literal and ./contrast.ts declares the pairing at 3, so the gate holds it to display sizes.
 *      Body copy on a teal band belongs on `brand` #006580, which carries white at 6.62:1.
 *
 * WALDEN HAS NO DARK MODE. Its CSS contains no `prefers-color-scheme` block at all, so the whole
 * dark scale is derived: the ground is Walden navy #00334c taken down to a near-black, and every
 * other dark value is a Walden hue lightened until it clears that ground. Each is `[derived]`.
 *
 * `scripts/check-contrast.ts` (`pnpm --filter @pantheons/ui contrast`) proves every pairing in
 * ./contrast.ts in both themes; `test/tokens.test.ts` fails the build if one regresses.
 */
export const colorTokenNames = [
  'ink-900',
  'heading',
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
  'brand',
  'brand-bright',
  'brand-text',
  'on-brand',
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
    'ink-900': '#1A1A1A', // Walden literal: the theme's body ink (16.43:1 on paper)
    heading: '#00334C', // Walden literal: `h1,h2,h3,h4,h5,h6,.h1..{color:#00334c}` (12.56:1)
    'ink-700': '#444444', // Walden literal (9.19:1)
    'ink-600': '#5A5D66', // Walden literal (6.21:1)
    'ink-500': '#666666', // Walden literal (5.42:1)
    line: '#CCCCCC', // Walden literal: hairlines and `.ui-button` borders. Decoration only.
    'line-strong': '#8C8C8C', // [derived] Walden #aaaaaa darkened to 3:1 for WCAG 1.4.11 (3.03 sunk)
    paper: '#FAF8F6', // Walden literal: the page ground
    surface: '#FFFFFF', // Walden literal
    'surface-sunk': '#EEF4F5', // Walden literal: the pale blue-grey band
    action: '#00334C', // Walden literal: `.e-btn--secondary{background-color:#00334c}`: the brand navy
    'action-hover': '#007E65', // [derived] Walden hover green #00a887 darkened until white reads on it (5.03)
    'on-action': '#FFFFFF', // Walden literal: `.e-btn--secondary{color:#ffffff}` (13.31:1)
    brand: '#006580', // Walden literal: the brand teal, utility bar, teal bands, active tab (125 uses, 2nd only to navy)
    'brand-bright': '#008EA9', // Walden literal: the brighter teal of the utility bar's APPLY NOW block
    'brand-text': '#006580', // Walden literal: the same teal where it is TYPE rather than a ground
    'on-brand': '#FFFFFF', // Walden literal: white on `brand` 6.62:1; on `brand-bright` 3.86:1, display sizes only
    focus: '#00334C', // [derived] = action. Walden's theme sets no brand focus colour: every
    // `:focus` rule in its CSS is an inherited Drupal/jQuery-UI/Bootstrap
    // default (`outline:thin dotted #333`, `box-shadow:0 0 4px 3px blue`).
    seal: '#986A01', // [derived] Walden Gold #fdb71a darkened to 4.5 on paper and surface (4.51/4.78)
    'seal-fill': '#FDB71A', // Walden literal: `.e-btn--primary{background-color:#fdb71a}` (Walden Gold)
    'on-seal-fill': '#00334C', // Walden literal: `.e-btn--primary{color:#00334c}` (7.58:1)
    standing: '#3D7A3D', // [derived] Walden success green #51a351 darkened to 4.5 on the grounds and its tint
    'standing-bg': '#E4F4E4', // [derived] the same green as a pale wash that still carries ink-700
    notice: '#916501', // [derived] Walden Gold darkened to 4.5 on the grounds and its tint
    'notice-bg': '#F4EFE4', // [derived] Walden Gold as a pale wash
    review: '#006580', // Walden literal: the brand teal (5.95:1 worst ground)
    'review-bg': '#E4F0F4', // [derived] the same teal as a pale wash
    restricted: '#8C0606', // Walden literal: the theme's error red (8.81:1 worst ground)
    'restricted-bg': '#F4E4E4', // [derived] the same red as a pale wash
    'on-restricted': '#FFFFFF', // Walden literal pairing: white on #8c0606 (9.80:1)
  },
  dark: {
    // Walden ships no dark mode, so every value here is derived from a Walden hue (see the header).
    'ink-900': '#FAF8F6', // [derived] Walden's paper literal, inverted into the ink role
    heading: '#0098E2', // [derived] Walden navy lightened until it clears the ground and all four
    // banner tints: a navy heading is impossible on a navy ground
    'ink-700': '#E5DBD1', // [derived]
    'ink-600': '#9498A1', // [derived] Walden #5a5d66 lightened; held a step above ink-500, as in light
    'ink-500': '#8A8A8A', // [derived] Walden #666666 lightened
    line: '#004466', // [derived] Walden navy at 20% lightness
    'line-strong': '#6D6D6D', // [derived] Walden #aaaaaa, to 3:1 on the dark grounds
    paper: '#00131C', // [derived] Walden navy #00334c at 5.5% lightness
    surface: '#001C2A', // [derived] Walden navy at 8.2%
    'surface-sunk': '#002639', // [derived] Walden navy at 11.2%
    action: '#00ABCC', // [derived] Walden cyan #008ea9 lightened to 4.5 on the dark grounds
    'action-hover': '#00CCA4', // [derived] Walden hover green #00a887 lightened
    'on-action': '#00131C', // [derived] = dark paper
    // The two brand teals are kept at their Walden literals in BOTH moods, which is the one place
    // the dark scale needs no derivation: they are band grounds, not text, and a teal band sits on
    // the near-black paper as readably as on white while carrying its own white type.
    brand: '#006580', // Walden literal: white on it 6.62:1
    'brand-bright': '#008EA9', // Walden literal: white on it 3.86:1, so display sizes only (see light)
    // The one teal that CANNOT stay at its literal in the dark mood: as type on the near-black
    // paper #006580 measures 2.86:1, so it is lightened until it carries the dark grounds.
    'brand-text': '#00A1CC', // [derived] Walden teal lightened for type on the dark grounds
    'on-brand': '#FFFFFF', // Walden literal
    focus: '#00ABCC', // [derived] = action, as in light
    seal: '#CA8C02', // [derived] Walden Gold lightened to 4.5 on the dark grounds
    // The primary button is the one place the dark scale does NOT invert. These were Walden Gold
    // darkened to 14% with gold type on it, which is token-correct and reads as a disabled
    // control: the loudest thing on the page became the quietest. A brand's call to action is the
    // same colour in both moods, so the literal pairing stands, and navy on gold is 7.58:1
    // whatever the ground behind it.
    'seal-fill': '#FDB71A', // Walden literal: `.e-btn--primary{background-color:#fdb71a}`
    'on-seal-fill': '#00334C', // Walden literal: `.e-btn--primary{color:#00334c}` (7.58:1)
    standing: '#51A251', // [derived] Walden success green, essentially its own literal #51a351
    'standing-bg': '#123012', // [derived]
    notice: '#CA8C02', // [derived] Walden Gold; converges on `seal`, which carries the same requirement
    'notice-bg': '#302712', // [derived]
    review: '#00A1CC', // [derived] Walden teal lightened
    'review-bg': '#122A30', // [derived]
    restricted: '#F74A4A', // [derived] Walden red #8c0606 lightened
    'restricted-bg': '#301212', // [derived]
    'on-restricted': '#00131C', // [derived] = dark paper
  },
};
