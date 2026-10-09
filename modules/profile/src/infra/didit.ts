/**
 * `IdentityVerifier` on Didit (ADR-0005, ADR-0025; Didit API v3, docs checked 9 Oct 2026):
 *   - sessions: `POST https://verification.didit.me/v3/session/` with `x-api-key`, body `{ workflow_id, vendor_data,
 *     callback, language }` → `{ session_id, url, status }` (idempotent per (workflow, vendor_data) while unfinished);
 *   - result: `GET /v3/session/{id}/decision/`;
 *   - webhook: `X-Signature` = HMAC-SHA256 of the raw body, `X-Signature-V2` = HMAC-SHA256 of the canonical JSON
 *     (sorted keys, compact, Unicode preserved), `X-Timestamp` within 300 s; constant-time compare;
 *   - deletion: `DELETE /v3/session/{id}/delete/` with `retain_face_embeddings: false` (and
 *     `deletion_instruction: privacy_erasure` on account erasure).
 * C15 / R-091 / R-092: the adapter maps the decision to `NormalisedIdvResult` in memory. Image URLs, document numbers,
 * dates of birth and addresses in the decision are never returned, logged or stored; the full name is returned only
 * so the command can compute `name_match` (and prefill an empty legal name on a pass).
 */
import type { DocumentType, IdvCheck, IdvFailureCode, NormalisedIdvResult } from '../domain/identity';
import type { IdentityVerifier, IdvFlow, IdvWebhook } from '../domain/ports';
import { defaultFetch, type FetchLike } from './http';

export interface DiditConfig {
  readonly apiKey: string | null;
  /** KYC workflow (OCR + liveness + face match): the account's "Free KYC" workflow. */
  readonly workflowId: string | null;
  /** Document-only or assisted workflow for manual reviews (R-091); null until one exists in the Didit console. */
  readonly documentOnlyWorkflowId: string | null;
  readonly webhookSecret: string | null;
  readonly baseUrl?: string;
}

const enc = new TextEncoder();

function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

/** Constant-time comparison of two hex strings. */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((k) => [k, sortKeys((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

/** Didit's V2 canonical form (sorted keys, compact separators, Unicode unescaped; whole floats are ints in JS already). */
export function diditCanonicalJson(body: unknown): string {
  return JSON.stringify(sortKeys(body));
}

/** Verifies `X-Signature` (raw bytes) or `X-Signature-V2` (canonical JSON) and the timestamp window. */
export async function verifyDiditSignature(rawBody: string, headers: { get(name: string): string | null }, secret: string, nowSeconds: number): Promise<'ok' | 'signature' | 'stale' | 'malformed'> {
  const ts = Number(headers.get('x-timestamp'));
  if (!Number.isFinite(ts) || ts <= 0) return 'stale';
  if (Math.abs(nowSeconds - ts) > 300) return 'stale';
  const raw = headers.get('x-signature');
  if (raw && timingSafeEqualHex(raw.toLowerCase(), await hmacHex(secret, rawBody))) return 'ok';
  const v2 = headers.get('x-signature-v2');
  if (v2) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return 'malformed';
    }
    if (timingSafeEqualHex(v2.toLowerCase(), await hmacHex(secret, diditCanonicalJson(parsed)))) return 'ok';
  }
  return 'signature';
}

const DOC_TYPES: Record<string, DocumentType> = {
  passport: 'passport',
  "driver's license": 'driving_licence',
  'driving licence': 'driving_licence',
  'identity card': 'national_id',
  'residence permit': 'residence_permit',
};

/** ISO 3166-1 alpha-3 → alpha-2 for the document countries Didit returns (only the mapping we need for the result). */
function alpha2(code: unknown): string | null {
  if (typeof code !== 'string') return null;
  const c = code.trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(c)) return c;
  return ALPHA3_TO_ALPHA2[c] ?? null;
}

/** Didit risk codes → our failure codes (plain-language copy keys on E-06). Unknown codes → `vendor_error`. */
export function failureFromRisks(risks: readonly string[]): IdvFailureCode {
  const has = (re: RegExp) => risks.some((r) => re.test(r));
  if (has(/^DOCUMENT_EXPIRED$/)) return 'document_expired';
  if (has(/BLURRY|IMAGE_QUALITY_TOO_LOW|IMAGE_RESOLUTION_TOO_LOW|NOT_FULLY_VISIBLE|OCCLUSION/)) return 'blurred';
  if (has(/TOO_BRIGHT|TOO_DARK|LUMINANCE/)) return 'glare';
  if (has(/DOCUMENT_NOT_SUPPORTED|COULD_NOT_RECOGNIZE_DOCUMENT|COULD_NOT_DETECT_DOCUMENT_TYPE/)) return 'document_unsupported';
  if (has(/FACE_MATCH|LOW_FRONT_CAMERA_FACE_MATCH_SIMILARITY|NO_FACE_IN_SELFIE/)) return 'face_mismatch';
  if (has(/LIVENESS|NO_FACE_DETECTED|MULTIPLE_FACES|FACE_ATTACK|VIRTUAL_CAMERA|FRAME_INJECTION/)) return 'liveness_failed';
  if (has(/FULL_NAME_MISMATCH|NAME_NOT_DETECTED/)) return 'name_mismatch';
  return 'vendor_error';
}

type Obj = Record<string, unknown>;
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => typeof x === 'object' && x !== null) : []);

/** Maps a Didit status and decision to the normalised result (pure; exported for tests). */
export function normaliseDidit(status: unknown, decision: unknown, eventId: string | null): NormalisedIdvResult {
  const d = (typeof decision === 'object' && decision !== null ? decision : {}) as Obj;
  const ids = arr(d['id_verifications']);
  const live = arr(d['liveness_checks']);
  const faces = arr(d['face_matches']);
  const first = ids[0] ?? {};
  const checks: IdvCheck[] = [];
  if (ids.length > 0 && ids.every((x) => x['status'] === 'Approved')) checks.push('document');
  if (live.length > 0 && live.every((x) => x['status'] === 'Approved')) checks.push('liveness');
  if (faces.length > 0 && faces.every((x) => x['status'] === 'Approved')) checks.push('face_match');
  const risks = [...ids, ...live, ...faces].flatMap((x) => arr(x['warnings']).map((w) => String(w['risk'] ?? '')));
  const docTypeRaw = typeof first['document_type'] === 'string' ? first['document_type'].toLowerCase() : null;
  const mapped: NormalisedIdvResult['status'] =
    status === 'Approved'
      ? 'passed'
      : status === 'Declined'
        ? 'failed'
        : status === 'In Review'
          ? 'in_review'
          : status === 'Abandoned' || status === 'Expired' || status === 'Kyc Expired'
            ? 'abandoned'
            : status === 'In Progress' || status === 'Resubmitted'
              ? 'processing'
              : 'started';
  return {
    status: mapped,
    vendorEventId: eventId,
    failureCode: mapped === 'failed' ? failureFromRisks(risks) : null,
    documentCountry: alpha2(first['issuing_state']),
    documentType: docTypeRaw ? (DOC_TYPES[docTypeRaw] ?? 'other') : null,
    checksPassed: checks,
    fullName: typeof first['full_name'] === 'string' ? first['full_name'] : null,
  };
}

export class DiditIdentityVerifier implements IdentityVerifier {
  readonly provider = 'didit' as const;
  readonly #base: string;

  constructor(
    private readonly config: DiditConfig,
    private readonly fetchFn: FetchLike = defaultFetch,
  ) {
    this.#base = config.baseUrl ?? 'https://verification.didit.me';
  }

  supports(flow: IdvFlow): boolean {
    return flow === 'standard' ? this.config.workflowId !== null : this.config.documentOnlyWorkflowId !== null;
  }

  async startSession(input: { practitionerRef: string; callbackUrl: string; flow: IdvFlow; language: string }) {
    const workflow = input.flow === 'standard' ? this.config.workflowId : this.config.documentOnlyWorkflowId;
    if (!this.config.apiKey || !workflow) return { ok: false as const, failure: 'not_configured' as const };
    try {
      const response = await this.fetchFn(`${this.#base}/v3/session/`, {
        method: 'POST',
        headers: { 'x-api-key': this.config.apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflow_id: workflow, vendor_data: input.practitionerRef, callback: input.callbackUrl, callback_method: 'both', language: input.language.slice(0, 2) }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) return { ok: false as const, failure: 'unavailable' as const };
      const body = (await response.json()) as { session_id?: unknown; url?: unknown };
      if (typeof body.session_id !== 'string' || typeof body.url !== 'string' || !body.url.startsWith('https://')) return { ok: false as const, failure: 'unavailable' as const };
      return { ok: true as const, sessionRef: body.session_id, hostedUrl: body.url };
    } catch {
      return { ok: false as const, failure: 'unavailable' as const };
    }
  }

  async getResult(sessionRef: string) {
    if (!this.config.apiKey) return { ok: false as const, failure: 'not_configured' as const };
    try {
      const response = await this.fetchFn(`${this.#base}/v3/session/${encodeURIComponent(sessionRef)}/decision/`, {
        headers: { 'x-api-key': this.config.apiKey },
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 404) return { ok: false as const, failure: 'not_found' as const };
      if (!response.ok) return { ok: false as const, failure: 'unavailable' as const };
      const decision = (await response.json()) as Obj;
      return { ok: true as const, result: normaliseDidit(decision['status'], decision, null) };
    } catch {
      return { ok: false as const, failure: 'unavailable' as const };
    }
  }

  async verifyWebhook(rawBody: string, headers: { get(name: string): string | null }, nowSeconds: number) {
    if (!this.config.webhookSecret) return { ok: false as const, failure: 'not_configured' as const };
    const verdict = await verifyDiditSignature(rawBody, headers, this.config.webhookSecret, nowSeconds);
    if (verdict !== 'ok') return { ok: false as const, failure: verdict };
    let body: Obj;
    try {
      body = JSON.parse(rawBody) as Obj;
    } catch {
      return { ok: false as const, failure: 'malformed' as const };
    }
    // Only session status events concern 11; other families (entities, transactions) are acknowledged and ignored.
    if (body['webhook_type'] !== 'status.updated' || typeof body['session_id'] !== 'string') return { ok: true as const, webhook: null };
    const webhook: IdvWebhook = {
      sessionRef: body['session_id'],
      eventId: typeof body['event_id'] === 'string' ? body['event_id'] : null,
      result: normaliseDidit(body['status'], body['decision'], typeof body['event_id'] === 'string' ? body['event_id'] : null),
    };
    return { ok: true as const, webhook };
  }

  async deleteSubjectData(sessionRef: string, options: { erasure: boolean; instructionId: string }) {
    if (!this.config.apiKey) return { ok: false as const, failure: 'not_configured' as const };
    try {
      const response = await this.fetchFn(`${this.#base}/v3/session/${encodeURIComponent(sessionRef)}/delete/`, {
        method: 'DELETE',
        headers: { 'x-api-key': this.config.apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          retain_face_embeddings: false,
          deletion_instruction: options.erasure ? 'privacy_erasure' : 'operational_session_delete',
          instruction_id: options.instructionId.slice(0, 255),
        }),
        signal: AbortSignal.timeout(15_000),
      });
      // 404: already gone (deleted earlier or never created), which is the outcome we want.
      if (response.ok || response.status === 404) return { ok: true as const };
      return { ok: false as const, failure: 'unavailable' as const };
    } catch {
      return { ok: false as const, failure: 'unavailable' as const };
    }
  }
}

/** ISO 3166-1 alpha-3 → alpha-2 (complete officially assigned list). */
const ALPHA3_TO_ALPHA2: Readonly<Record<string, string>> = Object.fromEntries(
  (
    'AFG:AF ALA:AX ALB:AL DZA:DZ ASM:AS AND:AD AGO:AO AIA:AI ATA:AQ ATG:AG ARG:AR ARM:AM ABW:AW AUS:AU AUT:AT AZE:AZ BHS:BS BHR:BH BGD:BD BRB:BB BLR:BY BEL:BE BLZ:BZ BEN:BJ BMU:BM BTN:BT BOL:BO BES:BQ BIH:BA BWA:BW BVT:BV BRA:BR IOT:IO BRN:BN BGR:BG BFA:BF BDI:BI CPV:CV KHM:KH CMR:CM CAN:CA CYM:KY CAF:CF TCD:TD CHL:CL CHN:CN CXR:CX CCK:CC COL:CO COM:KM COG:CG COD:CD COK:CK CRI:CR CIV:CI HRV:HR CUB:CU CUW:CW CYP:CY CZE:CZ DNK:DK DJI:DJ DMA:DM DOM:DO ECU:EC EGY:EG SLV:SV GNQ:GQ ERI:ER EST:EE SWZ:SZ ETH:ET FLK:FK FRO:FO FJI:FJ FIN:FI FRA:FR GUF:GF PYF:PF ATF:TF GAB:GA GMB:GM GEO:GE DEU:DE GHA:GH GIB:GI GRC:GR GRL:GL GRD:GD GLP:GP GUM:GU GTM:GT GGY:GG GIN:GN GNB:GW GUY:GY HTI:HT HMD:HM VAT:VA HND:HN HKG:HK HUN:HU ISL:IS IND:IN IDN:ID IRN:IR IRQ:IQ IRL:IE IMN:IM ISR:IL ITA:IT JAM:JM JPN:JP JEY:JE JOR:JO KAZ:KZ KEN:KE KIR:KI PRK:KP KOR:KR KWT:KW KGZ:KG LAO:LA LVA:LV LBN:LB LSO:LS LBR:LR LBY:LY LIE:LI LTU:LT LUX:LU MAC:MO MDG:MG MWI:MW MYS:MY MDV:MV MLI:ML MLT:MT MHL:MH MTQ:MQ MRT:MR MUS:MU MYT:YT MEX:MX FSM:FM MDA:MD MCO:MC MNG:MN MNE:ME MSR:MS MAR:MA MOZ:MZ MMR:MM NAM:NA NRU:NR NPL:NP NLD:NL NCL:NC NZL:NZ NIC:NI NER:NE NGA:NG NIU:NU NFK:NF MKD:MK MNP:MP NOR:NO OMN:OM PAK:PK PLW:PW PSE:PS PAN:PA PNG:PG PRY:PY PER:PE PHL:PH PCN:PN POL:PL PRT:PT PRI:PR QAT:QA REU:RE ROU:RO RUS:RU RWA:RW BLM:BL SHN:SH KNA:KN LCA:LC MAF:MF SPM:PM VCT:VC WSM:WS SMR:SM STP:ST SAU:SA SEN:SN SRB:RS SYC:SC SLE:SL SGP:SG SXM:SX SVK:SK SVN:SI SLB:SB SOM:SO ZAF:ZA SGS:GS SSD:SS ESP:ES LKA:LK SDN:SD SUR:SR SJM:SJ SWE:SE CHE:CH SYR:SY TWN:TW TJK:TJ TZA:TZ THA:TH TLS:TL TGO:TG TKL:TK TON:TO TTO:TT TUN:TN TUR:TR TKM:TM TCA:TC TUV:TV UGA:UG UKR:UA ARE:AE GBR:GB USA:US UMI:UM URY:UY UZB:UZ VUT:VU VEN:VE VNM:VN VGB:VG VIR:VI WLF:WF ESH:EH YEM:YE ZMB:ZM ZWE:ZW'
  )
    .split(' ')
    .map((p) => p.split(':') as [string, string]),
);
