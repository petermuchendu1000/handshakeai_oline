/**
 * The E-49 archive, built here so it is pure and reproducible: entries in, bytes out, no clock and no I/O
 * (`domain/` rule, 37 §1). The same entries always produce the same bytes, which is what makes the `sha256`
 * stored on the request a fact about the file rather than a number that happened to be computed once.
 *
 * Format: a ZIP with stored (uncompressed) entries. Stored rather than deflated because an archive a person
 * must be able to open years later is worth more than the bytes compression would save, and because a
 * dependency-free writer is one we can read end to end. No external library is added for this (`02`: free
 * tiers and no new vendors without a reason).
 *
 * Nothing in here knows what the parts contain. Lab content is never exported (C16 recipe protection) — that
 * is the exporters' rule, and the README entry says so to the person reading the archive.
 */

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ArchiveEntry {
  /** Path inside the archive, e.g. `parts/pay.json`. Forward slashes, no leading slash, no `..`. */
  readonly name: string;
  readonly content: string;
}

const encoder = new TextEncoder();

/** A ZIP entry name has to be safe to extract: no absolute paths and no climbing out of the archive. */
export function isSafeArchiveName(name: string): boolean {
  return name.length > 0 && name.length <= 255 && !name.startsWith('/') && !name.includes('..') && !name.includes('\\') && !name.includes('\0');
}

function u16(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff];
}

function u32(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff];
}

/**
 * The archive bytes. DOS date and time are fixed at the ZIP epoch (1980-01-01 00:00) on purpose: a timestamp
 * inside the file would make the bytes — and therefore the checksum — depend on when the run happened, and the
 * dates that matter (requested, ready, link expiry) are stored on the request and shown on E-49.
 */
export function buildZipArchive(entries: readonly ArchiveEntry[]): Uint8Array {
  for (const entry of entries) {
    if (!isSafeArchiveName(entry.name)) throw new RangeError(`Unsafe archive entry name: ${entry.name}`);
  }
  const local: number[] = [];
  const central: number[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const content = encoder.encode(entry.content);
    const crc = crc32(content);
    const header = [
      ...u32(0x04034b50), ...u16(10), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0),
      ...u32(crc), ...u32(content.length), ...u32(content.length), ...u16(name.length), ...u16(0),
    ];
    local.push(...header, ...name, ...content);
    central.push(
      ...u32(0x02014b50), ...u16(20), ...u16(10), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0),
      ...u32(crc), ...u32(content.length), ...u32(content.length), ...u16(name.length), ...u16(0), ...u16(0),
      ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...name,
    );
    offset += header.length + name.length + content.length;
  }

  const end = [
    ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(entries.length), ...u16(entries.length),
    ...u32(central.length), ...u32(offset), ...u16(0),
  ];
  return new Uint8Array([...local, ...central, ...end]);
}

/**
 * What the archive holds, in the order a person reads it: the README that explains the parts and what is
 * deliberately absent, a manifest naming every part and the files referenced, and one JSON file per module.
 */
export interface ArchiveContents {
  readonly requestRef: string;
  readonly requestedAt: string;
  readonly parts: readonly { readonly module: string; readonly json: string; readonly fileIds: readonly string[] }[];
}

export const ARCHIVE_README = [
  'Your Pantheons AI data export',
  '',
  'Every part of this archive is data we hold about you, one JSON file per area of the product.',
  'manifest.json lists the parts and the ids of any files referenced.',
  '',
  'What is not here, and why:',
  '- Client work content (the text of items you worked on) belongs to the lab that commissioned it.',
  '  Your submissions carry your own answers and the Standard clauses they cite, not the item text.',
  '- Anything already deleted under the published retention schedule. Settings -> Privacy shows that schedule.',
  '',
  'If a part looks wrong or incomplete, ask a person: Help -> Contact us. We answer, and we correct.',
].join('\n');

export function archiveEntries(contents: ArchiveContents): ArchiveEntry[] {
  const manifest = {
    schema_version: 1,
    request_ref: contents.requestRef,
    requested_at: contents.requestedAt,
    parts: contents.parts.map((p) => ({ module: p.module, path: `parts/${p.module}.json`, file_ids: [...p.fileIds] })),
  };
  return [
    { name: 'README.txt', content: ARCHIVE_README },
    { name: 'manifest.json', content: `${JSON.stringify(manifest, null, 2)}\n` },
    ...contents.parts.map((p) => ({ name: `parts/${p.module}.json`, content: p.json })),
  ];
}
