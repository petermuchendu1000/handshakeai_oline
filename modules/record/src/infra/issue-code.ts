/**
 * IssueVerifyCode (19 §3.6, §4.4 "Issuing"), called inside the owning transaction by CreateRecordEntry,
 * FinaliseRecordEntry, SupersedeRecordEntry, SignReferenceLetter and the snapshot render. Builds the canonical
 * payload, signs it through 26's ArtifactSigner (`sign('record', …)`), stores the payload text (erasable, it carries
 * the name) and the code row. A missing or inactive `record` key returns RECORD.NO_ACTIVE_SIGNING_KEY before any
 * write, so the caller can finalise without a code and the backfill issues it later (19 §8).
 */
import { fail, formatTypedId, newVerifyCode, ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { RECORD_ERRORS } from '../domain/errors';
import { canonicalPayload, fingerprintFromDigest, ISSUER, publicEntryFacts, type VerifyPayloadV1 } from '../domain/verify';
import { codeExists, findCodeForTarget, findSigningKey, insertCode, type CodeRow } from './codes';
import { findDescription, findEntry, findSettings, findVisibility } from './entries';
import { findLetter, findRequest } from './letters';
import { recordPorts } from './runtime';
import { findSnapshot } from './sharing';
import { putText, readText } from './sql';
import { ProfileGetRecordHolder } from './upstream';

export function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * The holder's verified name through 11, or null when 11 does not answer (the payload then carries no name). Call it
 * before `asWriter`: queries run in the actor's base role, never as writer_record.
 */
export async function holderName(ctx: Pick<CommandContext, 'query' | 'tx'>, practitionerId: string): Promise<string | null> {
  const r = await ctx.query(ProfileGetRecordHolder, ctx.tx, { practitionerIds: [practitionerId] });
  return r.ok ? (r.value[0]?.verifiedName ?? null) : null;
}

/** The holder's user id (signer and decider checks); null when 11 cannot answer. */
export async function holderUserId(ctx: Pick<CommandContext, 'query' | 'tx'>, practitionerId: string): Promise<string | null> {
  const r = await ctx.query(ProfileGetRecordHolder, ctx.tx, { practitionerIds: [practitionerId] });
  return r.ok ? (r.value[0]?.userId ?? null) : null;
}

export type CodeTarget =
  | { type: 'record_entry'; id: string }
  | { type: 'reference_letter'; id: string }
  | { type: 'record_snapshot'; id: string };

interface Built {
  practitionerId: string;
  lineageId: string | null;
  versionNo: number | null;
  facts: Record<string, unknown>;
}

async function build(w: DbTransaction, target: CodeTarget): Promise<Built | null> {
  if (target.type === 'record_entry') {
    const e = await findEntry(w, target.id);
    if (!e || e.status !== 'final' || (e.entry_type === 'engagement' && e.description_state !== 'resolved')) return null;
    const d = e.record_description_id ? await findDescription(w, e.record_description_id) : null;
    const v = await findVisibility(w, e.lineage_id);
    const s = await findSettings(w, e.practitioner_id);
    const facts = publicEntryFacts(
      {
        entryType: e.entry_type,
        facts: e.facts,
        title: d?.title ?? null,
        sectorLabel: d?.sector_label ?? null,
        startedOn: e.started_on,
        endedOn: e.ended_on,
        role: e.role,
        clientDisplayName: d?.client_display_name ?? null,
        namedCreditAllowed: d?.named_credit_allowed ?? false,
      },
      {
        showClientName: v?.show_client_name ?? false,
        showHours: (s?.show_hours ?? false) && (v?.show_hours ?? false),
        showReviewSummary: s?.show_review_summaries_publicly ?? false,
        showOutcomeReason: v?.show_outcome_reason ?? false,
      },
    );
    return { practitionerId: e.practitioner_id, lineageId: e.lineage_id, versionNo: e.version_no, facts };
  }
  if (target.type === 'reference_letter') {
    const l = await findLetter(w, target.id);
    if (!l || l.status !== 'signed') return null;
    const r = await findRequest(w, l.request_id);
    if (!r) return null;
    const body = await readText(w, l.body_sha256);
    const signerName = body?.split('\n').filter((line) => line.trim().length > 0).at(-2) ?? null;
    return {
      practitionerId: r.practitioner_id,
      lineageId: null,
      versionNo: null,
      facts: { signer_name: signerName, signer_role_label: l.signer_role_label, signed_on: l.signed_at?.slice(0, 10) ?? null, purpose: r.purpose, body_sha256: l.body_sha256 },
    };
  }
  const s = await findSnapshot(w, target.id);
  if (!s || s.render_status !== 'rendered' || s.is_mvp_basic) return null;
  const codes: string[] = [];
  for (const id of s.entry_ids) {
    const c = await findCodeForTarget(w, 'record_entry', id);
    if (c) codes.push(c.code);
  }
  return {
    practitionerId: s.practitioner_id,
    lineageId: null,
    versionNo: null,
    facts: { entry_count: s.entry_ids.length, letter_count: s.letter_ids.length, as_of: s.recorded_at, entry_codes: codes },
  };
}

/** Issues the code for a target; an existing code for the same target version is returned unchanged (idempotent). */
export async function issueVerifyCode(w: DbTransaction, target: CodeTarget, at: { now: string; holderName: string | null }): Promise<Result<CodeRow>> {
  const existing = await findCodeForTarget(w, target.type, target.id);
  if (existing) return ok(existing);
  const built = await build(w, target);
  if (!built) return fail({ ...RECORD_ERRORS.entryNotShareable, details: { target: target.type } });
  const settings = await findSettings(w, built.practitionerId);
  if (!settings) return fail(RECORD_ERRORS.notFound);
  const ports = recordPorts();

  let stored = '';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    stored = newVerifyCode(ports.random).replace(/-/g, '');
    if (!(await codeExists(w, stored))) break;
  }
  const prefix = target.type === 'record_entry' ? 'rec' : target.type === 'reference_letter' ? 'ltr' : 'rsp';
  const name = at.holderName;

  // Probe the signer first so the active key ref is known; the payload names it (19 §4.4 item 2).
  let keyRef: string;
  try {
    keyRef = (await ports.signer.sign('record', 'probe')).keyRef;
  } catch {
    return fail(RECORD_ERRORS.noActiveSigningKey);
  }
  const key = await findSigningKey(w, keyRef);
  if (!key || key.purpose !== 'record' || key.status !== 'active') return fail({ ...RECORD_ERRORS.noActiveSigningKey, details: { keyRef } });

  const payload: VerifyPayloadV1 = {
    v: 1,
    code: stored,
    issuer: ISSUER,
    key_ref: keyRef,
    target_type: target.type,
    target_id: formatTypedId(prefix, target.id),
    lineage_id: built.lineageId === null ? null : formatTypedId('rec', built.lineageId),
    version_no: built.versionNo,
    record_ref: settings.record_ref,
    holder_name: name,
    issued_at: at.now,
    facts: built.facts,
  };
  const canonical = canonicalPayload(payload);
  let signed: { keyRef: string; signature: string };
  try {
    signed = await ports.signer.sign('record', canonical);
  } catch {
    return fail(RECORD_ERRORS.noActiveSigningKey);
  }
  if (signed.keyRef !== keyRef) return fail({ ...RECORD_ERRORS.noActiveSigningKey, details: { reason: 'key_rotated_during_issue' } });
  const signature = fromBase64Url(signed.signature);
  const payloadSha = hex(await ports.sha256(canonical));
  const fingerprint = fingerprintFromDigest(await ports.sha256(signature));
  const textSha = await putText(w, 'verify_payload', canonical, built.practitionerId);
  const row = await insertCode(w, {
    code: stored,
    practitionerId: built.practitionerId,
    targetType: target.type,
    targetId: target.id,
    lineageId: built.lineageId,
    signingKeyRef: keyRef,
    payloadSha256: payloadSha,
    payloadTextSha256: textSha,
    signature,
    fingerprint,
    issuedAt: at.now,
  });
  return ok(row);
}
