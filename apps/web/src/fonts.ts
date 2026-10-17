/**
 * The three @pantheons/ui faces, self-hosted through next/font/local so the latin files are
 * served from /_next/static/media (CSP `font-src 'self'`) with size-adjusted fallbacks.
 *
 * Sans is Mulish and serif is Noto Serif: the two Walden brand faces, which Walden itself
 * self-hosts from /themes/custom/wal_base_2024/fonts/ as the named cuts `"Muli Regular"`,
 * `"Muli Semibold"`, `"Muli Bold"` and `"Noto Serif Regular"`, `"Noto Serif Semibold"`,
 * `"Noto Serif Bold"`. Muli is Mulish's former name and the same typeface; we load one variable
 * file per style instead of six static cuts, which covers all three weights in fewer bytes.
 * The fallbacks are Walden's own (`Helvetica, Arial` and `Times`).
 *
 * Only the sans face is preloaded; the serif and mono load on use. Each face is limited to the
 * latin range; other scripts fall through to the @fontsource families that
 * @pantheons/ui/styles.css still declares (see app/fonts.css). next/font requires literal
 * option values, so the latin range is repeated per face, and each `weight` is the variable
 * font's own wght axis as its @fontsource metadata reports it.
 */
import localFont from 'next/font/local';

export const sans = localFont({
  src: [
    {
      path: '../node_modules/@fontsource-variable/mulish/files/mulish-latin-wght-normal.woff2',
      style: 'normal',
      weight: '200 1000',
    },
    {
      path: '../node_modules/@fontsource-variable/mulish/files/mulish-latin-wght-italic.woff2',
      style: 'italic',
      weight: '200 1000',
    },
  ],
  variable: '--pa-nf-sans',
  display: 'swap',
  preload: true,
  fallback: ['Helvetica', 'Arial'],
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
    },
  ],
});

export const serif = localFont({
  src: [
    {
      path: '../node_modules/@fontsource-variable/noto-serif/files/noto-serif-latin-wght-normal.woff2',
      style: 'normal',
      weight: '100 900',
    },
    {
      path: '../node_modules/@fontsource-variable/noto-serif/files/noto-serif-latin-wght-italic.woff2',
      style: 'italic',
      weight: '100 900',
    },
  ],
  variable: '--pa-nf-serif',
  display: 'swap',
  preload: false,
  fallback: ['Times New Roman', 'Times'],
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
    },
  ],
});

export const mono = localFont({
  src: [
    {
      path: '../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
      style: 'normal',
      weight: '100 800',
    },
    {
      path: '../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-italic.woff2',
      style: 'italic',
      weight: '100 800',
    },
  ],
  variable: '--pa-nf-mono',
  display: 'swap',
  preload: false,
  fallback: ['ui-monospace', 'Menlo', 'Consolas'],
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
    },
  ],
});

export const fontVariables = `${sans.variable} ${serif.variable} ${mono.variable}`;
