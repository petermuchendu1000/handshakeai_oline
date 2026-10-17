/**
 * The complete published job list across the AI-training marketplaces.
 * Scrolls to the bottom repeatedly, clicks any load-more control, follows numbered pages, and
 * collects every role with its rate. Writes one JSON per site plus a merged list.
 */
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = new URL('.', import.meta.url).pathname;
const CHROME = '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const SITES = [
  ['mercor', 'https://work.mercor.com/jobs'],
  ['handshake', 'https://joinhandshake.com/ai/opportunities/'],
  ['alignerr', 'https://alignerr.com/en/jobs'],
];

/** Role rows: a pay string plus the nearest preceding text that looks like a title. */
const grab = () => {
  const PAY = /(\$|£|€)\s?\d[\d,]*(?:\s*(?:-|to|–)\s*(?:\$|£|€)?\s?\d[\d,]*)?\s*(?:\/|per\s+)?\s*(hr|hour|h)\b/i;
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
  };
  const leaves = Array.from(document.querySelectorAll('*')).filter(
    (el) => el.children.length === 0 && vis(el) && (el.textContent || '').trim(),
  );
  const rows = [];
  leaves.forEach((el, i) => {
    const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!PAY.test(t) || t.length > 60) return;
    let title = '';
    for (let k = i - 1; k >= 0 && k > i - 6; k--) {
      const prev = (leaves[k].textContent || '').replace(/\s+/g, ' ').trim();
      if (prev.length > 6 && !PAY.test(prev) && !/^[·.,|]+$/.test(prev)) {
        title = prev.slice(0, 90);
        break;
      }
    }
    const meta = [];
    for (let k = i + 1; k < leaves.length && k < i + 7; k++) {
      const nxt = (leaves[k].textContent || '').replace(/\s+/g, ' ').trim();
      if (PAY.test(nxt)) break;
      if (nxt.length > 2 && nxt.length < 40 && !/^[·.,|]+$/.test(nxt)) meta.push(nxt);
    }
    rows.push({ title, pay: t, meta: meta.slice(0, 5).join(' · ') });
  });
  return rows;
};

const loadEverything = async (page) => {
  let lastCount = -1;
  for (let round = 0; round < 30; round++) {
    for (let i = 0; i < 8; i++) {
      await page.evaluate(() => window.scrollBy(0, 1400));
      await page.waitForTimeout(420);
    }
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(900);
    for (const name of [/load more/i, /show more/i, /see more/i, /view more/i, /next/i]) {
      try {
        const b = page.getByRole('button', { name }).first();
        if (await b.isVisible({ timeout: 700 })) {
          await b.click({ timeout: 2500 });
          await page.waitForTimeout(1600);
        }
      } catch {
        /* no such control */
      }
    }
    const count = await page.evaluate(() => document.querySelectorAll('*').length);
    if (count === lastCount && round > 3) break;
    lastCount = count;
  }
};

const run = async () => {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME });
  const all = {};
  for (const [name, url] of SITES) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1200 }, userAgent: UA });
    const page = await ctx.newPage();
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90_000 });
      await page.waitForTimeout(5500);
      for (const n of [/accept all/i, /accept cookies/i, /reject all/i, /reject cookies/i]) {
        try {
          const b = page.getByRole('button', { name: n }).first();
          if (await b.isVisible({ timeout: 900 })) {
            await b.click({ timeout: 2000 });
            break;
          }
        } catch {
          /* no banner */
        }
      }
      await loadEverything(page);
      const rows = await page.evaluate(grab);
      const seen = new Set();
      const uniq = rows.filter((r) => {
        const k = `${r.title}|${r.pay}`;
        if (!r.title || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      all[name] = uniq;
      console.log(`${name}: ${uniq.length} roles`);
    } catch (e) {
      console.log(`${name} FAILED ${String(e).split('\n')[0].slice(0, 90)}`);
      all[name] = [];
    }
    await ctx.close();
  }
  writeFileSync(`${OUT}/joblist.json`, JSON.stringify(all, null, 2));
  await browser.close();
};

run().catch((e) => {
  console.error(String(e).slice(0, 300));
  process.exit(1);
});
