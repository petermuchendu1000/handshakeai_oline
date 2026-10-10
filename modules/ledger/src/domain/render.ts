/**
 * HTML documents the Ledger renders to PDF through 26's PdfRenderer (20 §8.1): the method document and the L-18
 * project Ledger export. HTML is canonical; everything is escaped, and Markdown is rendered as paragraphs and
 * headings only (tokens are shown as written: a figure token is resolved on M-20, never typed into the PDF).
 */

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Minimal Markdown: `#`/`##`/`###` headings, `-` lists and paragraphs. */
export function markdownToHtml(md: string): string {
  const out: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length > 0) out.push(`<ul>${list.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul>`);
    list = [];
  };
  for (const block of md.replace(/\r\n/g, '\n').split(/\n{2,}/)) {
    for (const line of block.split('\n')) {
      const h = /^(#{1,3})\s+(.*)$/.exec(line);
      if (h) {
        flush();
        const level = h[1]!.length + 1;
        out.push(`<h${level}>${escapeHtml(h[2]!)}</h${level}>`);
      } else if (/^\s*[-*]\s+/.test(line)) {
        list.push(line.replace(/^\s*[-*]\s+/, ''));
      } else if (line.trim().length > 0) {
        flush();
        out.push(`<p>${escapeHtml(line.trim())}</p>`);
      }
    }
    flush();
  }
  return out.join('\n');
}

const STYLE = `body{font-family:system-ui,sans-serif;font-size:11pt;line-height:1.5;color:#111;margin:32px}h1{font-size:18pt}h2{font-size:14pt}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px 6px;text-align:left;font-size:9pt}footer{margin-top:24px;font-size:9pt;color:#444}`;

export function methodHtml(m: { title: string; versionNo: number; effectiveFromQuarter: string; bodyMd: string }): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(m.title)}</title><style>${STYLE}</style></head><body>
<h1>${escapeHtml(m.title)}</h1><p>Method version ${m.versionNo}, effective from ${escapeHtml(m.effectiveFromQuarter)}.</p>
${markdownToHtml(m.bodyMd)}
</body></html>`;
}

export interface ExportLine {
  readonly section: string;
  readonly metricKey: string;
  readonly name: string;
  readonly versionNo: number;
  readonly component: string;
  readonly value: string;
  readonly n: string;
  readonly asOf: string;
  readonly reconciliation: string;
}

export function projectLedgerHtml(p: { projectLabel: string; period: string; asOf: string; lines: readonly ExportLine[]; fingerprint: string }): string {
  const rows = p.lines
    .map((l) => `<tr><td>${escapeHtml(l.section)}</td><td>${escapeHtml(l.name)} (${escapeHtml(l.metricKey)} v${l.versionNo})</td><td>${escapeHtml(l.component)}</td><td>${escapeHtml(l.value)}</td><td>${escapeHtml(l.n)}</td><td>${escapeHtml(l.reconciliation)}</td></tr>`)
    .join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Project Ledger</title><style>${STYLE}</style></head><body>
<h1>Project Ledger: ${escapeHtml(p.projectLabel)}</h1><p>Period ${escapeHtml(p.period)}. Figures as of ${escapeHtml(p.asOf)}.</p>
<table><thead><tr><th>Section</th><th>Figure</th><th>Component</th><th>Value</th><th>n</th><th>Network context</th></tr></thead><tbody>
${rows}
</tbody></table>
<footer>Signature fingerprint ${escapeHtml(p.fingerprint)}. Verify with the published Ledger signing key.</footer>
</body></html>`;
}
