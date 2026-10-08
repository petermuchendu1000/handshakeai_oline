/**
 * The three @pantheons/ui faces, self-hosted through next/font/local so the latin files are
 * served from /_next/static/media (CSP `font-src 'self'`) with size-adjusted fallbacks.
 * Only the sans face is preloaded (normal + italic, ~55 KB); the serif (~250 KB) and mono load
 * on use. Each face is limited to the latin range; other scripts fall through to the
 * @fontsource families that @pantheons/ui/styles.css still declares (see app/fonts.css).
 * next/font requires literal option values, so the latin range is repeated per face.
 */
import localFont from 'next/font/local';

export const sans = localFont({
  src: [
    { path: '../node_modules/@fontsource-variable/public-sans/files/public-sans-latin-wght-normal.woff2', style: 'normal', weight: '100 900' },
    { path: '../node_modules/@fontsource-variable/public-sans/files/public-sans-latin-wght-italic.woff2', style: 'italic', weight: '100 900' },
  ],
  variable: '--pa-nf-sans',
  display: 'swap',
  preload: true,
  fallback: ['system-ui', 'Arial'],
  declarations: [{ prop: 'unicode-range', value: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' }],
});

export const serif = localFont({
  src: [
    { path: '../node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-opsz-normal.woff2', style: 'normal', weight: '200 900' },
    { path: '../node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-opsz-italic.woff2', style: 'italic', weight: '200 900' },
  ],
  variable: '--pa-nf-serif',
  display: 'swap',
  preload: false,
  fallback: ['Georgia', 'Times New Roman'],
  declarations: [{ prop: 'unicode-range', value: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' }],
});

export const mono = localFont({
  src: [
    { path: '../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2', style: 'normal', weight: '100 800' },
    { path: '../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-italic.woff2', style: 'italic', weight: '100 800' },
  ],
  variable: '--pa-nf-mono',
  display: 'swap',
  preload: false,
  fallback: ['ui-monospace', 'Menlo', 'Consolas'],
  declarations: [{ prop: 'unicode-range', value: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' }],
});

export const fontVariables = `${sans.variable} ${serif.variable} ${mono.variable}`;
