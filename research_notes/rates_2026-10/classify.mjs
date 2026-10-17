/** Group every scraped role into a profession family and report the published rate band per family. */
import { readFileSync, writeFileSync } from 'node:fs';

const DIR = new URL('.', import.meta.url).pathname;
const d = JSON.parse(readFileSync(`${DIR}/joblist.json`, 'utf8'));

const parse = (s) => {
  const m = /(\$|£|€)\s?(\d[\d,]*(?:\.\d+)?)(?:\s*(?:-|to|–)\s*(?:\$|£|€)?\s?(\d[\d,]*(?:\.\d+)?))?/i.exec(s);
  if (!m) return null;
  const lo = Number(m[2].replace(/,/g, ''));
  const hi = m[3] ? Number(m[3].replace(/,/g, '')) : lo;
  if (!Number.isFinite(lo) || lo <= 0 || lo > 2000) return null;
  return { lo, hi, mid: (lo + hi) / 2 };
};

// Longest, most specific patterns first: a row lands in the first family that matches.
const FAMILIES = [
  ['Medicine and clinical', /\b(physician|clinician|doctor|nurse|nursing|surgeon|radiolog|cardiolog|oncolog|dentist|pharmacist|pharmacolog|medical doctor|md\b|clinical trial|patient care|anesthes|psychiatr|veterinar|midwif|paramedic|physiotherap|dietitian|epidemiolog|public health)/i],
  ['Law', /\b(lawyer|attorney|solicitor|barrister|paralegal|legal|jurist|litigat|contract review|patent|compliance officer|regulatory affairs|jd\b)/i],
  ['Software and engineering', /\b(developer|engineer|software|programmer|coding|code\b|devops|backend|frontend|full-?stack|data scientist|machine learning|ml\b|ai research|cybersecur|qa engineer|sre\b|android|ios\b|python|javascript|react|kubernetes|database|sql\b)/i],
  ['Finance and accounting', /\b(finance|financial|accountant|accounting|cpa\b|audit|actuar|investment bank|equity research|quantitative finance|trader|trading|tax\b|bookkeep|private equity|venture capital|credit analy|cfa\b|securities|commodit)/i],
  ['Science and academia', /\b(physicist|chemist|biologist|mathematician|phd\b|postdoc|professor|academic|researcher|scientist|neuroscien|geolog|astronom|statistic|biotech|laborator|materials science)/i],
  ['Trades, energy and construction', /\b(construction|electrician|plumber|welder|hvac|solar|renewable|power systems|grid\b|maintenance|pre-?construction|surveyor|architect|civil engineer|mechanical engineer|electrical engineer|manufactur|mining|energy)/i],
  ['Teaching and tutoring', /\b(teacher|tutor|instructor|lecturer|educator|curriculum|gre\b|gmat|sat\b|exam\b|teaching)/i],
  ['Language, voice and transcription', /\b(transcrib|transcription|translat|interpret|native\b|fluenc|fluent|speaker|linguist|voice|audio|accent|dialect|annotat|subtitl|proofread|copy-?edit|writer|writing|localis|localiz)/i],
  ['Business, ops and marketing', /\b(consultant|consulting|manager|management|operations|ops\b|analyst|marketing|sales|recruit|hr\b|human resources|product manager|supply chain|logistics|strategy|mba\b|customer|business)/i],
  ['Creative and design', /\b(designer|design\b|ux\b|ui\b|graphic|illustrat|photograph|video|animat|artist|creative|brand)/i],
];

const classify = (text) => FAMILIES.find(([, re]) => re.test(text))?.[0] ?? 'Other';

const rows = [];
for (const [site, list] of Object.entries(d)) {
  for (const r of list) {
    const p = parse(r.pay);
    if (!p) continue;
    rows.push({ site, title: r.title, pay: r.pay, family: classify(`${r.title} ${r.meta}`), ...p });
  }
}
// Mercor's rotating ticker: public, specialist, rate-bearing.
for (const t of JSON.parse(readFileSync(`${DIR}/mercor-ticker.json`, 'utf8'))) {
  const p = parse(t.pay);
  if (p && t.title !== 'Experts') rows.push({ site: 'mercor', title: t.title, pay: t.pay, family: classify(t.title), ...p });
}

const med = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

const byFamily = new Map();
for (const r of rows) {
  if (!byFamily.has(r.family)) byFamily.set(r.family, []);
  byFamily.get(r.family).push(r);
}

console.log('family'.padEnd(34), 'n'.padStart(5), 'loMed'.padStart(7), 'hiMed'.padStart(7), 'midMed'.padStart(7), 'min'.padStart(5), 'max'.padStart(6));
const out = [];
for (const [f, rs] of [...byFamily].sort((a, b) => b[1].length - a[1].length)) {
  const lo = med(rs.map((r) => r.lo));
  const hi = med(rs.map((r) => r.hi));
  const mid = med(rs.map((r) => r.mid));
  const min = Math.min(...rs.map((r) => r.lo));
  const max = Math.max(...rs.map((r) => r.hi));
  out.push({ family: f, n: rs.length, lo, hi, mid, min, max });
  console.log(
    f.padEnd(34),
    String(rs.length).padStart(5),
    String(lo).padStart(7),
    String(hi).padStart(7),
    String(mid).padStart(7),
    String(min).padStart(5),
    String(max).padStart(6),
  );
}
console.log('\nTOTAL rated rows', rows.length);
console.log('all lo median', med(rows.map((r) => r.lo)), 'all hi median', med(rows.map((r) => r.hi)), 'all mid median', med(rows.map((r) => r.mid)));
writeFileSync(`${DIR}/families.json`, JSON.stringify({ summary: out, rows }, null, 2));

console.log('\n--- Other, sample 25 ---');
(byFamily.get('Other') ?? []).slice(0, 25).forEach((r) => console.log(r.pay.padEnd(16), r.title.slice(0, 95)));
