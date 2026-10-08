/**
 * Builds the static gallery into preview/dist: server-rendered HTML per page (works with
 * JavaScript off), one CSS bundle with self-hosted fonts, and a hydration bundle.
 * Run: pnpm --filter @pantheons/ui preview:build
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { renderToString } from 'react-dom/server';
import { PageBody, pages } from './pages';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const dist = here('./dist/');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

await build({
  entryPoints: { styles: here('./styles-entry.css') },
  bundle: true,
  outdir: dist,
  loader: { '.woff2': 'file', '.woff': 'file' },
  assetNames: 'fonts/[name]-[hash]',
  logLevel: 'warning',
});
await build({
  entryPoints: { client: here('./client.tsx') },
  bundle: true,
  format: 'esm',
  minify: true,
  outdir: dist,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
});

for (const spec of pages) {
  const body = renderToString(<PageBody spec={spec} />);
  const html = `<!doctype html>
<html lang="en-GB" data-page="${spec.file}" data-theme="${spec.theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${spec.title} · Pantheons UI</title>
<link rel="stylesheet" href="styles.css">
<script type="module" src="client.js"></script>
</head>
<body>
<div id="root">${body}</div>
</body>
</html>
`;
  writeFileSync(`${dist}${spec.file}`, html);
}
process.stdout.write(`built ${pages.length} pages into ${dist}\n`);
