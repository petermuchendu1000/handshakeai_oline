/**
 * Serves preview/dist, then with Playwright (Chromium from /opt/pw-browsers):
 *  1. screenshots the gallery and shell pages at 1440x900 and 390x844 into docs/screenshots/ui/;
 *  2. runs axe-core (WCAG 2.0/2.1/2.2 A and AA, including colour contrast) on every page;
 *  3. loads every page with JavaScript off and checks the facts are still there (AP8).
 * Exits 1 on any axe violation or JS-off failure.
 * Run: pnpm --filter @pantheons/ui preview:build && pnpm --filter @pantheons/ui preview:shots
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { chromium, type Browser } from 'playwright';
import { pages } from './pages';

const dist = fileURLToPath(new URL('./dist/', import.meta.url));
const outDir = fileURLToPath(new URL('../../../docs/screenshots/ui/', import.meta.url));
mkdirSync(outDir, { recursive: true });

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent((req.url ?? '/').split('?')[0]!)).replace(
    /^(\.\.[/\\])+/,
    '',
  );
  const file = join(dist, path === '/' ? 'index.html' : path);
  if (!file.startsWith(dist) || !existsSync(file)) {
    res.writeHead(404).end('not found');
    return;
  }
  res
    .writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' })
    .end(readFileSync(file));
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const address = server.address();
const origin = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;

async function launch(): Promise<Browser> {
  const candidates = [
    undefined,
    '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome',
    '/opt/pw-browsers/chromium',
  ];
  let lastError: unknown;
  for (const executablePath of candidates) {
    try {
      return await chromium.launch(executablePath ? { executablePath } : {});
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}

const browser = await launch();
const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

const report: string[] = [];
let failures = 0;

for (const spec of pages) {
  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto(`${origin}/${spec.file}`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    const base = spec.file
      .replace(/\.html$/, '')
      .replace(/^index$/, 'gallery-light')
      .replace(/^dark$/, 'gallery-dark');
    const shot = `${base}-${vp.name}.png`;
    await page.screenshot({ path: join(outDir, shot), fullPage: true });

    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const violations = axe.violations.map(
      (v) =>
        `${v.id} (${v.nodes.length}): ${v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(' '))
          .join(' | ')}`,
    );
    if (violations.length > 0 || errors.length > 0) failures++;
    report.push(
      `${shot}: axe ${violations.length === 0 ? '0 violations' : `${violations.length} violations\n    ${violations.join('\n    ')}`}, ${axe.passes.length} rules passed${errors.length ? `\n    console/page errors: ${errors.join(' | ')}` : ''}`,
    );
    await context.close();
  }
}

// Dialog open state (hydrated), desktop light.
{
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await page.goto(`${origin}/index.html#feedback`, { waitUntil: 'networkidle' });
  await page.getByTestId('open-dialog').click();
  await page.waitForSelector('dialog[open]');
  await page.screenshot({ path: join(outDir, 'gallery-dialog-open-desktop.png') });
  const axe = await new AxeBuilder({ page })
    .include('dialog[open]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  report.push(
    `gallery-dialog-open-desktop.png: axe on open dialog ${axe.violations.length} violations`,
  );
  if (axe.violations.length) failures++;
  await page.keyboard.press('Escape');
  const closed = await page.evaluate(() => !document.querySelector('dialog[open]'));
  const focusBack = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
  report.push(
    `  Esc closes dialog: ${closed}; focus returned to opener: ${focusBack === 'open-dialog'}`,
  );
  if (!closed || focusBack !== 'open-dialog') failures++;
  await context.close();
}

// JavaScript off: every page renders its facts (AP8).
for (const spec of pages) {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  await page.goto(`${origin}/${spec.file}`);
  const checks: Array<[string, boolean]> = [
    ['main landmark', (await page.locator('main').count()) === 1],
  ];
  if (spec.kind === 'gallery') {
    checks.push([
      'all three tab panels visible',
      (await page.locator('.pa-tabs--static .pa-tabs__panel').count()) === 3,
    ]);
    checks.push([
      'ledger figure values rendered',
      (await page.locator('.pa-lf__number').count()) >= 5,
    ]);
    checks.push([
      'ledger definitions reachable',
      (await page.locator('details.pa-lf__definition').count()) >= 5,
    ]);
    checks.push(['pay lines rendered', (await page.locator('tr.pa-payline').count()) === 4]);
    checks.push([
      'form posts natively',
      (await page.locator('form[action][method] button[type=submit]').count()) >= 1,
    ]);
  }
  const failed = checks.filter(([, ok]) => !ok).map(([n]) => n);
  if (failed.length) failures++;
  report.push(
    `JS off ${spec.file}: ${failed.length === 0 ? `ok (${checks.map(([n]) => n).join(', ')})` : `FAILED: ${failed.join(', ')}`}`,
  );
  await context.close();
}

await browser.close();
server.close();
const text = `${report.join('\n')}\n\n${failures === 0 ? 'All pages pass.' : `${failures} page checks failed.`}\n`;
writeFileSync(join(dist, 'report.txt'), text);
process.stdout.write(text);
process.exit(failures === 0 ? 0 : 1);
