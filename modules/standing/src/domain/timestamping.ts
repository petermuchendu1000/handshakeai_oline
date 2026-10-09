/**
 * External anchoring formats (18 §4.7, §8; 31 §6.4; ADR-0013): RFC 3161 time-stamp requests and responses (FreeTSA)
 * and OpenTimestamps proofs. Pure byte handling, no I/O; the HTTP calls live in `infra/anchor-providers.ts`.
 *
 * RFC 3161: the request carries the SHA-256 message imprint of the day root; the response's TSTInfo must carry the
 * same imprint (checked here) and is signed by the TSA (the CMS signature is kept in the stored token; verifying it
 * against the FreeTSA certificate chain is done offline, see the module report).
 *
 * OpenTimestamps: the calendar returns a partial timestamp ending in a pending attestation; upgrading follows the
 * operations to the commitment, asks the calendar for the completed path and splices it in. A proof is `confirmed`
 * when it contains a Bitcoin block-header attestation.
 */

// ---- DER ---------------------------------------------------------------------------------------------------------

export interface DerNode {
  readonly tag: number;
  readonly start: number;
  readonly end: number;
  /** Content bytes. */
  readonly value: Uint8Array;
  readonly children: readonly DerNode[];
}

function derLength(len: number): number[] {
  if (len < 0x80) return [len];
  const bytes: number[] = [];
  for (let n = len; n > 0; n >>= 8) bytes.unshift(n & 0xff);
  return [0x80 | bytes.length, ...bytes];
}

export function der(tag: number, content: Uint8Array | readonly number[]): Uint8Array {
  const body = content instanceof Uint8Array ? content : Uint8Array.from(content);
  return Uint8Array.from([tag, ...derLength(body.length), ...body]);
}

export function concat(...parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** OID 2.16.840.1.101.3.4.2.1 (sha256). */
export const OID_SHA256 = Uint8Array.from([0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01]);
/** OID 1.2.840.113549.1.9.16.1.4 (id-ct-TSTInfo). */
export const OID_TST_INFO = Uint8Array.from([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x09, 0x10, 0x01, 0x04]);

function derInteger(bytes: Uint8Array): Uint8Array {
  let b = bytes;
  while (b.length > 1 && b[0] === 0 && ((b[1] ?? 0) & 0x80) === 0) b = b.subarray(1);
  if (((b[0] ?? 0) & 0x80) !== 0) b = concat(Uint8Array.of(0), b);
  return der(0x02, b);
}

/** DER `TimeStampReq` (RFC 3161 §2.4.1) for a SHA-256 digest, with a nonce and `certReq = TRUE`. */
export function encodeTimeStampRequest(digest: Uint8Array, nonce: Uint8Array): Uint8Array {
  if (digest.length !== 32) throw new RangeError('SHA-256 digest must be 32 bytes');
  const algorithm = der(0x30, concat(der(0x06, OID_SHA256), Uint8Array.of(0x05, 0x00)));
  const imprint = der(0x30, concat(algorithm, der(0x04, digest)));
  return der(0x30, concat(der(0x02, [1]), imprint, derInteger(nonce), Uint8Array.of(0x01, 0x01, 0xff)));
}

export function parseDer(bytes: Uint8Array, offset = 0, end = bytes.length): DerNode {
  const tag = bytes[offset];
  if (tag === undefined) throw new RangeError('DER: truncated');
  let p = offset + 1;
  const first = bytes[p++];
  if (first === undefined) throw new RangeError('DER: truncated length');
  let len = first;
  if (first & 0x80) {
    const n = first & 0x7f;
    if (n === 0 || n > 4) throw new RangeError('DER: unsupported length');
    len = 0;
    for (let i = 0; i < n; i += 1) len = len * 256 + (bytes[p++] ?? 0);
  }
  const contentEnd = p + len;
  if (contentEnd > end) throw new RangeError('DER: length beyond input');
  const value = bytes.subarray(p, contentEnd);
  const children: DerNode[] = [];
  if (tag & 0x20) {
    for (let c = p; c < contentEnd; ) {
      const child = parseDer(bytes, c, contentEnd);
      children.push(child);
      c = child.end;
    }
  }
  return { tag, start: offset, end: contentEnd, value, children };
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function find(node: DerNode, pred: (n: DerNode) => boolean): DerNode | null {
  if (pred(node)) return node;
  for (const c of node.children) {
    const hit = find(c, pred);
    if (hit) return hit;
  }
  return null;
}

export interface TimeStampResponse {
  /** PKIStatus: 0 granted, 1 grantedWithMods, 2 rejection, 3 waiting, 4 revocationWarning, 5 revocationNotification. */
  readonly status: number;
  readonly granted: boolean;
  /** DER `TimeStampToken` (CMS ContentInfo), the receipt to store. */
  readonly token: Uint8Array | null;
  readonly hashedMessage: Uint8Array | null;
  /** `genTime` as ISO 8601. */
  readonly genTime: string | null;
}

function generalizedTime(text: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\.(\d+))?Z$/.exec(text);
  if (!m) return null;
  const frac = (m[7] ?? '').padEnd(3, '0').slice(0, 3);
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.${frac}Z`;
}

/** Parses a DER `TimeStampResp` and the TSTInfo inside its token. Throws on malformed input. */
export function parseTimeStampResponse(bytes: Uint8Array): TimeStampResponse {
  const root = parseDer(bytes);
  const statusInfo = root.children[0];
  const statusInt = statusInfo?.children[0];
  if (root.tag !== 0x30 || statusInfo?.tag !== 0x30 || statusInt?.tag !== 0x02) throw new RangeError('TSR: not a TimeStampResp');
  const status = statusInt.value.reduce((n, b) => n * 256 + b, 0);
  const tokenNode = root.children[1];
  if (!tokenNode) return { status, granted: status <= 1, token: null, hashedMessage: null, genTime: null };
  const token = bytes.subarray(tokenNode.start, tokenNode.end);
  // eContentType id-ct-TSTInfo is followed by [0] EXPLICIT { OCTET STRING tstInfo }.
  const encap = find(tokenNode, (n) => n.tag === 0x30 && n.children[0]?.tag === 0x06 && equalBytes(n.children[0].value, OID_TST_INFO) && n.children[1]?.tag === 0xa0);
  const octets = encap?.children[1]?.children[0];
  if (!octets || octets.tag !== 0x04) return { status, granted: status <= 1, token, hashedMessage: null, genTime: null };
  const tst = parseDer(octets.value);
  const imprint = tst.children[2];
  const hashed = imprint?.children[1];
  const gen = tst.children[4];
  return {
    status,
    granted: status <= 1,
    token,
    hashedMessage: hashed?.tag === 0x04 ? hashed.value : null,
    genTime: gen?.tag === 0x18 ? generalizedTime(new TextDecoder().decode(gen.value)) : null,
  };
}

/** The token's imprint equals the day root (31 §6.5 `verifyTsr` imprint check). */
export function tsrImprintMatches(response: TimeStampResponse, digest: Uint8Array): boolean {
  return response.granted && response.hashedMessage !== null && equalBytes(response.hashedMessage, digest);
}

// ---- OpenTimestamps ---------------------------------------------------------------------------------------------

export const OTS_MAGIC = Uint8Array.from([
  0x00, 0x4f, 0x70, 0x65, 0x6e, 0x54, 0x69, 0x6d, 0x65, 0x73, 0x74, 0x61, 0x6d, 0x70, 0x73, 0x00, 0x00, 0x50, 0x72, 0x6f, 0x6f, 0x66, 0x00, 0xbf,
  0x89, 0xe2, 0xe8, 0x84, 0xe8, 0x92, 0x94,
]);
export const OTS_PENDING_TAG = Uint8Array.from([0x83, 0xdf, 0xe3, 0x0d, 0x2e, 0xf9, 0x0c, 0x8e]);
export const OTS_BITCOIN_TAG = Uint8Array.from([0x05, 0x88, 0x96, 0x0d, 0x73, 0xd7, 0x19, 0x01]);
const OP_SHA256 = 0x08;
const OP_APPEND = 0xf0;
const OP_PREPEND = 0xf1;
const UNARY = new Set([0x02, 0x03, 0x08, 0x67]);

export type OtsNode =
  | { readonly kind: 'attestation'; readonly tag: Uint8Array; readonly payload: Uint8Array }
  | { readonly kind: 'op'; readonly op: number; readonly arg: Uint8Array | null; readonly next: OtsTimestamp };
/** A timestamp is one or more branches from the same message. */
export type OtsTimestamp = readonly OtsNode[];

class Reader {
  p = 0;
  constructor(readonly b: Uint8Array) {}
  byte(): number {
    const v = this.b[this.p++];
    if (v === undefined) throw new RangeError('OTS: truncated');
    return v;
  }
  bytes(n: number): Uint8Array {
    if (this.p + n > this.b.length) throw new RangeError('OTS: truncated');
    const out = this.b.subarray(this.p, this.p + n);
    this.p += n;
    return out;
  }
  varuint(): number {
    let v = 0;
    let shift = 0;
    for (;;) {
      const b = this.byte();
      v += (b & 0x7f) * 2 ** shift;
      if ((b & 0x80) === 0) return v;
      shift += 7;
      if (shift > 49) throw new RangeError('OTS: varuint too long');
    }
  }
  varbytes(): Uint8Array {
    return this.bytes(this.varuint());
  }
}

function varuint(n: number): number[] {
  const out: number[] = [];
  let v = n;
  do {
    let b = v % 128;
    v = Math.floor(v / 128);
    if (v > 0) b |= 0x80;
    out.push(b);
  } while (v > 0);
  return out;
}

function readNode(r: Reader, tag: number, depth: number): OtsNode {
  if (depth > 256) throw new RangeError('OTS: too deep');
  if (tag === 0x00) {
    const t = r.bytes(8);
    return { kind: 'attestation', tag: t, payload: r.varbytes() };
  }
  if (tag === OP_APPEND || tag === OP_PREPEND) {
    const arg = r.varbytes();
    return { kind: 'op', op: tag, arg, next: readTimestamp(r, depth + 1) };
  }
  if (UNARY.has(tag)) return { kind: 'op', op: tag, arg: null, next: readTimestamp(r, depth + 1) };
  throw new RangeError(`OTS: unknown operation 0x${tag.toString(16)}`);
}

function readTimestamp(r: Reader, depth = 0): OtsTimestamp {
  const nodes: OtsNode[] = [];
  for (;;) {
    const tag = r.byte();
    if (tag === 0xff) {
      nodes.push(readNode(r, r.byte(), depth));
      continue;
    }
    nodes.push(readNode(r, tag, depth));
    return nodes;
  }
}

export function parseOtsTimestamp(bytes: Uint8Array): OtsTimestamp {
  const r = new Reader(bytes);
  const ts = readTimestamp(r);
  if (r.p !== bytes.length) throw new RangeError('OTS: trailing bytes');
  return ts;
}

function writeTimestamp(ts: OtsTimestamp, out: number[]): void {
  ts.forEach((node, i) => {
    if (i < ts.length - 1) out.push(0xff);
    if (node.kind === 'attestation') {
      out.push(0x00, ...node.tag, ...varuint(node.payload.length), ...node.payload);
    } else {
      out.push(node.op);
      if (node.arg) out.push(...varuint(node.arg.length), ...node.arg);
      writeTimestamp(node.next, out);
    }
  });
}

export function serializeOtsTimestamp(ts: OtsTimestamp): Uint8Array {
  const out: number[] = [];
  writeTimestamp(ts, out);
  return Uint8Array.from(out);
}

/** A detached `.ots` file for a SHA-256 digest (magic, version 1, file-hash op sha256, digest, timestamp). */
export function otsFile(digest: Uint8Array, ts: OtsTimestamp): Uint8Array {
  return concat(OTS_MAGIC, Uint8Array.of(0x01, OP_SHA256), digest, serializeOtsTimestamp(ts));
}

export function parseOtsFile(bytes: Uint8Array): { digest: Uint8Array; timestamp: OtsTimestamp } {
  if (bytes.length < OTS_MAGIC.length + 34 || !equalBytes(bytes.subarray(0, OTS_MAGIC.length), OTS_MAGIC)) throw new RangeError('OTS: bad magic');
  const r = new Reader(bytes.subarray(OTS_MAGIC.length));
  if (r.varuint() !== 1) throw new RangeError('OTS: unsupported version');
  if (r.byte() !== OP_SHA256) throw new RangeError('OTS: only sha256 file hashes are supported');
  const digest = r.bytes(32);
  const timestamp = readTimestamp(r);
  return { digest, timestamp };
}

export type Sha256Bytes = (data: Uint8Array) => Promise<Uint8Array>;

async function apply(op: number, arg: Uint8Array | null, msg: Uint8Array, sha: Sha256Bytes): Promise<Uint8Array | null> {
  if (op === OP_APPEND && arg) return concat(msg, arg);
  if (op === OP_PREPEND && arg) return concat(arg, msg);
  if (op === OP_SHA256) return sha(msg);
  return null; // sha1, ripemd160, keccak: not needed for calendar commitments; such branches are left opaque
}

export interface PendingAttestation {
  readonly calendarUrl: string;
  /** The message the calendar committed to; `GET <calendar>/timestamp/<hex>` upgrades it. */
  readonly commitment: Uint8Array;
}

/** Pending attestations with the commitments they refer to. */
export async function pendingAttestations(digest: Uint8Array, ts: OtsTimestamp, sha: Sha256Bytes): Promise<PendingAttestation[]> {
  const out: PendingAttestation[] = [];
  const walk = async (msg: Uint8Array, t: OtsTimestamp): Promise<void> => {
    for (const node of t) {
      if (node.kind === 'attestation') {
        if (equalBytes(node.tag, OTS_PENDING_TAG)) {
          const r = new Reader(node.payload);
          out.push({ calendarUrl: new TextDecoder().decode(r.varbytes()), commitment: msg });
        }
      } else {
        const next = await apply(node.op, node.arg, msg, sha);
        if (next) await walk(next, node.next);
      }
    }
  };
  await walk(digest, ts);
  return out;
}

/** Bitcoin block heights attested anywhere in the proof. */
export function bitcoinAttestations(ts: OtsTimestamp): number[] {
  const out: number[] = [];
  const walk = (t: OtsTimestamp): void => {
    for (const node of t) {
      if (node.kind === 'attestation' && equalBytes(node.tag, OTS_BITCOIN_TAG)) out.push(new Reader(node.payload).varuint());
      else if (node.kind === 'op') walk(node.next);
    }
  };
  walk(ts);
  return out;
}

/**
 * Replaces the pending attestation reached at `commitment` with the calendar's completed timestamp for it, keeping
 * every other branch (OpenTimestamps "upgrade").
 */
export async function spliceUpgrade(digest: Uint8Array, ts: OtsTimestamp, commitment: Uint8Array, upgrade: OtsTimestamp, sha: Sha256Bytes): Promise<OtsTimestamp> {
  const walk = async (msg: Uint8Array, t: OtsTimestamp): Promise<OtsTimestamp> => {
    const nodes: OtsNode[] = [];
    for (const node of t) {
      if (node.kind === 'attestation') {
        if (equalBytes(node.tag, OTS_PENDING_TAG) && equalBytes(msg, commitment)) nodes.push(...upgrade);
        else nodes.push(node);
      } else {
        const next = await apply(node.op, node.arg, msg, sha);
        nodes.push(next ? { ...node, next: await walk(next, node.next) } : node);
      }
    }
    return nodes;
  };
  return walk(digest, ts);
}

export function hexToBytes(hex: string): Uint8Array {
  if (!/^(?:[0-9a-f]{2})*$/i.test(hex)) throw new RangeError('hex expected');
  return Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
