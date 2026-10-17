/**
 * Server-rendered documents (17 §2.2.2 tax_profiles, §4.4 item 3, §4.13 item 2; C15, C6): the W-8BEN the practitioner
 * signs in place (rendered from what they type, sealed with `age` before upload, never parsed into columns), the
 * statement PDF and CSV renderings. Pure: a minimal PDF 1.4 writer (Helvetica text pages) so no renderer service is
 * needed; the 26 PdfRenderer (Browser Rendering) can replace it behind the same content hash.
 */

export interface PdfPageText {
  readonly lines: readonly { text: string; size?: number; bold?: boolean; gapBefore?: number }[];
}

function pdfEscape(text: string): string {
  // WinAnsi subset: keep printable ASCII, map common typography, replace the rest.
  const mapped = text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/•/g, '*')
    .replace(/[^\x20-\x7E]/g, '?');
  return mapped.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrap(text: string, max: number): string[] {
  const words = text.split(/\s+/).filter((w) => w.length > 0);
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > max) {
      if (line) out.push(line);
      line = w;
    } else line = (line + ' ' + w).trim();
  }
  if (line) out.push(line);
  return out.length > 0 ? out : [''];
}

/** A4 text document; deterministic for its input (no timestamps inside). */
export function renderTextPdf(title: string, blocks: readonly { text: string; size?: number; bold?: boolean; gapBefore?: number }[]): Uint8Array {
  const pageHeight = 842;
  const margin = 56;
  const pages: string[][] = [[]];
  let y = pageHeight - margin;
  const push = (op: string) => {
    const page = pages[pages.length - 1];
    if (page) page.push(op);
  };
  for (const b of blocks) {
    const size = b.size ?? 10;
    const lead = Math.round(size * 1.4);
    const maxChars = Math.floor(((595 - 2 * margin) / (size * 0.5)));
    y -= b.gapBefore ?? 0;
    for (const l of wrap(b.text, maxChars)) {
      if (y - lead < margin) {
        pages.push([]);
        y = pageHeight - margin;
      }
      y -= lead;
      push(`BT /${b.bold ? 'F2' : 'F1'} ${size} Tf ${margin} ${y} Td (${pdfEscape(l)}) Tj ET`);
    }
  }
  const objects: string[] = [];
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  const pageIds = pages.map((_, i) => 5 + i * 2);
  objects.push(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  pages.forEach((ops, i) => {
    const content = ops.join('\n');
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`);
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  const infoId = objects.length + 1;
  objects.push(`<< /Title (${pdfEscape(title)}) /Producer (Pantheons AI pay renderer v1) >>`);
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${off.toString().padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

/** What the practitioner types into the embedded W-8BEN (E-33 step 2). Never stored outside the sealed PDF (C15). */
export interface W8benInput {
  readonly name: string;
  readonly countryOfCitizenship: string;
  readonly permanentAddress: string;
  readonly mailingAddress: string | null;
  readonly usTin: string | null;
  readonly foreignTin: string | null;
  readonly foreignTinNotRequired: boolean;
  readonly referenceNumber: string | null;
  readonly dateOfBirth: string;
  readonly treatyCountry: string | null;
  readonly treatyArticle: string | null;
  readonly treatyRateBps: number | null;
  readonly treatyIncomeType: string | null;
  readonly signatureName: string;
  readonly signedOn: string;
}

export function validateW8ben(i: W8benInput): string[] {
  const problems: string[] = [];
  const req = (v: string | null, f: string) => {
    if (v === null || v.trim().length === 0) problems.push(f);
  };
  req(i.name, 'name');
  req(i.countryOfCitizenship, 'countryOfCitizenship');
  req(i.permanentAddress, 'permanentAddress');
  req(i.dateOfBirth, 'dateOfBirth');
  req(i.signatureName, 'signatureName');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.dateOfBirth)) problems.push('dateOfBirth');
  if (!i.foreignTinNotRequired && (i.foreignTin === null || i.foreignTin.trim() === '')) problems.push('foreignTin');
  if (i.signatureName.trim().toLowerCase() !== i.name.trim().toLowerCase()) problems.push('signatureName');
  if (/\bP\.?O\.?\s*box\b|in care of|c\/o/i.test(i.permanentAddress)) problems.push('permanentAddress');
  const anyTreaty = i.treatyCountry !== null || i.treatyArticle !== null || i.treatyRateBps !== null;
  if (anyTreaty && (i.treatyCountry === null || i.treatyArticle === null || i.treatyRateBps === null || i.treatyIncomeType === null)) problems.push('treaty');
  return [...new Set(problems)];
}

/**
 * The W-8BEN as signed (IRS Form W-8BEN, Rev. October 2021, field numbering). The certification text is the form's
 * own Part III sentence; the full instructions are linked from E-33. Legal confirms validity and treaty handling (D-29).
 */
export function w8benBlocks(i: W8benInput, meta: { practitionerRef: string; documentVersion: string }): { text: string; size?: number; bold?: boolean; gapBefore?: number }[] {
  const v = (x: string | null) => (x === null || x.trim() === '' ? '-' : x);
  const treaty = i.treatyCountry === null ? 'No treaty benefits claimed.' : `Resident of ${i.treatyCountry}; article ${v(i.treatyArticle)}; rate ${((i.treatyRateBps ?? 0) / 100).toFixed(2)}%; type of income: ${v(i.treatyIncomeType)}.`;
  return [
    { text: 'Form W-8BEN (Rev. October 2021)', size: 14, bold: true },
    { text: 'Certificate of Foreign Status of Beneficial Owner for United States Tax Withholding and Reporting (Individuals)', size: 10 },
    { text: `Document version ${meta.documentVersion} - practitioner reference ${meta.practitionerRef}`, size: 8, gapBefore: 4 },
    { text: 'Part I - Identification of Beneficial Owner', size: 11, bold: true, gapBefore: 12 },
    { text: `1 Name of individual who is the beneficial owner: ${i.name}` },
    { text: `2 Country of citizenship: ${i.countryOfCitizenship}` },
    { text: `3 Permanent residence address: ${i.permanentAddress}` },
    { text: `4 Mailing address (if different): ${v(i.mailingAddress)}` },
    { text: `5 U.S. taxpayer identification number (if required): ${v(i.usTin)}` },
    { text: `6a Foreign tax identifying number: ${v(i.foreignTin)}` },
    { text: `6b FTIN not legally required: ${i.foreignTinNotRequired ? 'Yes' : 'No'}` },
    { text: `7 Reference number(s): ${v(i.referenceNumber)}` },
    { text: `8 Date of birth (YYYY-MM-DD): ${i.dateOfBirth}` },
    { text: 'Part II - Claim of Tax Treaty Benefits', size: 11, bold: true, gapBefore: 12 },
    { text: treaty },
    { text: 'Part III - Certification', size: 11, bold: true, gapBefore: 12 },
    { text: 'Under penalties of perjury, I declare that I have examined the information on this form and to the best of my knowledge and belief it is true, correct, and complete.' },
    { text: `Signature (typed): ${i.signatureName}`, gapBefore: 8 },
    { text: `Date: ${i.signedOn}` },
    { text: 'Capacity: the beneficial owner', size: 9 },
  ];
}

export interface StatementDocumentView {
  readonly ref: string;
  readonly periodLabel: string;
  readonly payOn: string;
  readonly entityName: string;
  readonly entityAddress: string;
  readonly currency: string;
  readonly totals: { gross: string; credits: string; held: string; debits: string; net: string };
  readonly lines: readonly { date: string; type: string; group: string; logged: string; paid: string; rate: string; amount: string; status: string }[];
  readonly documentSha256: string;
  readonly payoutHint: string | null;
}

/** PDF rendering of a published statement; the hash it records is the statement's own (C6). */
export function statementPdfBlocks(s: StatementDocumentView): { text: string; size?: number; bold?: boolean; gapBefore?: number }[] {
  const blocks: { text: string; size?: number; bold?: boolean; gapBefore?: number }[] = [
    { text: 'Pay statement', size: 9 },
    { text: s.periodLabel, size: 16, bold: true },
    { text: `Statement no. ${s.ref} - Pay date ${s.payOn}${s.payoutHint ? ` - Paid to ${s.payoutHint}` : ''}`, size: 9 },
    { text: `${s.entityName}, ${s.entityAddress}`, size: 9 },
    { text: `Gross ${s.totals.gross} ${s.currency} - Credits ${s.totals.credits} - Held aside ${s.totals.held} - Debits ${s.totals.debits} - Net paid ${s.totals.net} ${s.currency}`, size: 10, bold: true, gapBefore: 10 },
    { text: 'Date | Line type | Group | Logged | Paid time | Rate | Amount | Status', size: 9, bold: true, gapBefore: 10 },
  ];
  for (const l of s.lines) blocks.push({ text: `${l.date} | ${l.type} | ${l.group} | ${l.logged} | ${l.paid} | ${l.rate} | ${l.amount} | ${l.status}`, size: 9 });
  blocks.push({ text: 'This statement is your record; keep it for your tax filing.', size: 9, gapBefore: 12 });
  blocks.push({ text: `Content hash (SHA-256): ${s.documentSha256}`, size: 7 });
  return blocks;
}

/** RFC 4180 CSV of a statement's lines. */
export function statementCsv(s: StatementDocumentView): string {
  const cell = (x: string) => (/[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);
  const head = ['statement_ref', 'date', 'line_type', 'group', 'logged', 'paid_time', 'rate', 'amount', 'currency', 'status'];
  const rows = s.lines.map((l) => [s.ref, l.date, l.type, l.group, l.logged, l.paid, l.rate, l.amount, s.currency, l.status]);
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
