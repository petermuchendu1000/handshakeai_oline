/**
 * The print/PDF HTML of a Record snapshot and of a signed letter (19 §4.3 item 4, §4.6 item 4): the same facts as the
 * public page, typeset for print (tagged structure, no background fills), with the verify URL printed as text beside
 * where the QR goes (E-36 accessibility). Pure: the caller supplies every value. Labels are English catalogue copy.
 */
export interface PrintEntry {
  readonly title: string;
  readonly sector: string | null;
  readonly dates: string;
  readonly role: string | null;
  readonly outcome: string | null;
  readonly code: string | null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function recordSnapshotHtml(input: { holder: string; recordRef: string; asOf: string; entries: readonly PrintEntry[]; snapshotCode: string | null; verifyBase: string }): string {
  const rows = input.entries
    .map(
      (e) => `<li><h3>${esc(e.title)}</h3><p>${[e.sector, e.dates, e.role, e.outcome].filter(Boolean).map((x) => esc(x as string)).join(' · ')}</p>${
        e.code ? `<p class="code">Verify: ${esc(input.verifyBase)}/r/verify/${esc(e.code)}</p>` : ''
      }</li>`,
    )
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Practice Record ${esc(input.recordRef)}</title>
<style>body{font-family:serif;color:#000;background:#fff;margin:2cm}h1{font-size:28pt}li{list-style:none;border-top:1px solid #000;padding:8pt 0}.code{font-family:monospace}</style></head>
<body><main><h1>${esc(input.holder)}</h1><p>Practice Record ${esc(input.recordRef)} · as of ${esc(input.asOf)}</p><ol>${rows}</ol>
${input.snapshotCode ? `<p class="code">This document can be verified at ${esc(input.verifyBase)}/r/verify/${esc(input.snapshotCode)}</p>` : ''}
<p>This Record is issued by Pantheons AI.</p></main></body></html>`;
}

export function letterHtml(input: { body: string; code: string | null; verifyBase: string }): string {
  const paragraphs = input.body.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Reference letter</title>
<style>body{font-family:serif;color:#000;background:#fff;margin:2.5cm;max-width:16cm}.code{font-family:monospace}</style></head>
<body><main><p>Pantheons AI · Reference letter</p>${paragraphs}${input.code ? `<p class="code">Verify: ${esc(input.verifyBase)}/r/verify/${esc(input.code)}</p>` : ''}</main></body></html>`;
}
