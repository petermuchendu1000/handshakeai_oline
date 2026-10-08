/**
 * Standalone gallery harness (no Next.js needed): the same <Gallery> and <ShellPreview>
 * the app's (dev) route renders, written to static HTML and hydrated by a small bundle.
 */
import { Gallery, ShellPreview, shellNames, type ShellName } from '../src/gallery';
import type { ThemeName } from '../src/tokens';

export type PageSpec = {
  file: string;
  title: string;
  kind: 'gallery' | 'shell';
  theme: ThemeName;
  shell?: ShellName;
};

export const pages: PageSpec[] = [
  { file: 'index.html', title: 'UI gallery · light', kind: 'gallery', theme: 'light' },
  { file: 'dark.html', title: 'UI gallery · dark', kind: 'gallery', theme: 'dark' },
  ...shellNames.flatMap((shell): PageSpec[] => [
    {
      file: `shell-${shell}.html`,
      title: `${shell} shell`,
      kind: 'shell',
      theme: shell === 'lab' ? 'dark' : 'light',
      shell,
    },
    {
      file: `shell-${shell}-${shell === 'lab' ? 'light' : 'dark'}.html`,
      title: `${shell} shell (other mood)`,
      kind: 'shell',
      theme: shell === 'lab' ? 'light' : 'dark',
      shell,
    },
  ]),
];

export function PageBody({ spec }: { spec: PageSpec }) {
  if (spec.kind === 'gallery') {
    return (
      <Gallery
        theme={spec.theme}
        themeHrefs={{ light: 'index.html', dark: 'dark.html' }}
        shellHref={(n) => `shell-${n}.html`}
        environment="local"
      />
    );
  }
  return (
    <ShellPreview
      name={spec.shell!}
      theme={spec.theme}
      galleryHref={spec.theme === 'dark' ? 'dark.html' : 'index.html'}
      environment="local"
    />
  );
}
