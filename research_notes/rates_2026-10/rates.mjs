/**
 * Every published hourly rate on the major AI-training marketplaces, scraped and parsed.
 * Scrolls each listing to pull in lazily loaded rows, reads the pay strings, and reports the
 * distribution per site so the average is computed rather than guessed.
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
  ['outlier', 'https://outlier.ai/'],
];

/** Every visible string that looks like an hourly rate, with the role title nearest to it. */
const grabRates = () => {
  const PAY = /(\$|£|€)\s?(\d[\d,]*(?:\.\d+)?)(?:\s*(?:-|to|–)\s*(?:\$|£|€)?\s?(\d[\d,]*(?:\.\d+)?))?\s*(?:\/|per\s+)?\s*(hr|hour|h)\b/i;
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
  };
  const out = [];
  for (const el of document.querySelectorAll('*')) {
    if (el.children.length !== 0 || !vis(el)) continue;
    const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!PAY.test(t) || t.length > 60) continue;
    // Walk up for the nearest title-ish sibling text.
    let title = '';
    let n = el;
    for (let i = 0; i < 5 && n.parentElement; i++) {
      n = n.parentElement;
      const cand = Array.from(n.querySelectorAll('*'))
        .filter((x) => x.children.length === 0 && vis(x))
        .map((x) => (x.textContent || '').replace(/\s+/g, ' ').trim())
        .filter((x) => x.length > 6 && !PAY.test(x));
      if (cand.length) {
        title = cand[0].slice(0, 70);
        break;
      }
    }
    out.push({ pay: t, title });
  }
  return out;
};

const parse = (s) => {
  const m = /(\$|£|€)\s?(\d[\d,]*(?:\.\d+)?)(?:\s*(?:-|to|–)\s*(?:\$|£|€)?\s?(\d[\d,]*(?:\.\d+)?))?/i.exec(s);
  if (!m) return null;
  const lo = Number(m[2].replace(/,/g, ''));
  const hi = m[3] ? Number(m[3].replace(/,/g, '')) : lo;
  if (!Number.isFinite(lo) || lo <= 0 || lo > 2000) return null;
  return { currency: m[1], lo, hi, mid: (lo + hi) / 2, ceiling: /up to/i.test(s) };
};

const stats = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
  return {
    n: s.length,
    min: s[0],
    p25: q(0.25),
    median: q(0.5),
    p75: q(0.75),
    max: s[s.length - 1],
    mean: Math.round((s.reduce((a, b) => a + b, 0) / s.length) * 10) / 10,
  };
};

const run = async () => {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME });
  const all = {};
  for (const [name, url] of SITES) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, userAgent: UA });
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
      // Scroll hard: these lists load as you go.
      for (let i = 0; i < 22; i++) {
        await page.evaluate(() => window.scrollBy(0, 900));
        await page.waitForTimeout(600);
      }
      const rows = await page.evaluate(grabRates);
      const parsed = rows.map((r) => ({ ...r, ...(parse(r.pay) ?? {}) })).filter((r) => r.lo);
      const seen = new Set();
      const uniq = parsed.filter((r) => {
        const k = `${r.title}|${r.pay}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      all[name] = { url, rows: uniq };
      console.log(
        `${name}: ${uniq.length} rates  lo=${stats(uniq.map((r) => r.lo))?.median}  mid=${stats(uniq.map((r) => r.mid))?.median}  hi=${stats(uniq.map((r) => r.hi))?.median}`,
      );
    } catch (e) {
      console.log(`${name} FAILED ${String(e).split('\n')[0].slice(0, 90)}`);
      all[name] = { url, rows: [] };
    }
    await ctx.close();
  }
  writeFileSync(`${OUT}/rates.json`, JSON.stringify(all, null, 2));
  const every = Object.values(all).flatMap((s) => s.rows);
  console.log('\nALL SITES');
  console.log(' low ends  ', JSON.stringify(stats(every.map((r) => r.lo))));
  console.log(' midpoints ', JSON.stringify(stats(every.map((r) => r.mid))));
  console.log(' high ends ', JSON.stringify(stats(every.map((r) => r.hi))));
  await browser.close();
};

run().catch((e) => {
  console.error(String(e).slice(0, 300));
  process.exit(1);
});
