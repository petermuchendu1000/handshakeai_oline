import { chromium } from 'playwright';
const BASE = process.env.BASE ?? 'http://127.0.0.1:3417';
const OUT = '/home/user/handshakeai_oline/docs/screenshots/platform';
const pages = [
  ['s-12-status', '/status'],
  ['s-08-maintenance', '/maintenance'],
  ['s-06-not-found', '/this-page-does-not-exist'],
];
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM ?? undefined });
for (const [name, path] of pages) {
  for (const [suffix, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const res = await page.goto(BASE + path, { waitUntil: 'networkidle', timeout: 90000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/${name}-${suffix}.png`, fullPage: true });
    console.log(`${name}-${suffix}.png status=${res?.status()}`);
    await ctx.close();
  }
}
await browser.close();
