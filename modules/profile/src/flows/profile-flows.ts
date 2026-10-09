/**
 * Application services for module 11 (37 §8): provider calls before or after a transaction, never inside one (00 §10).
 *   uploadCv              ImportCv → store the bytes → FinaliseCvUpload (26's scan then emits platform.file.scanned)
 *   runCvParses           job `profile.parse_cv`: CvParser (C15 no-training terms required) → ApplyCvParseResult
 *   addCredential         encrypt + key-hash the number → AddCredential
 *   uploadEvidence        RegisterEvidenceFile → store → FinaliseEvidenceFile
 *   runRegistryLookups    job `profile.run_registry_lookup`: adapter lookup → snapshot evidence → RecordCredentialVerification
 *   startIdentityCheck    CheckIdentityStart → IdentityVerifier.startSession → StartIdentityVerification
 *   handleIdentityWebhook signature first (R-092 allowlisted envelope only) → ApplyIdentityVerificationResult
 *   reconcileIdentity     job `profile.reconcile_identity_sessions`: abandon stale sessions, poll the rest
 *   purgeVendorData       job `profile.purge_vendor_identity_data`: deleteSubjectData → RecordVendorDeletion (C15)
 *   checkRegistryHealth   job `profile.check_registry_health`
 */
import { err, fail, kernelError, ok, systemActor, type ActorContext, type Result } from '@pantheons/kernel';
import { normaliseCredentialNumber, last4, classifyRegistryMatch } from '../domain/credentials';
import { isAllowedCvMime } from '../domain/cv';
import { PROFILE_ERRORS } from '../domain/errors';
import { ApplyCvParseResult, FinaliseCvUpload, ImportCv, TimeOutCvParses } from '../commands/cv';
import { AddCredential } from '../commands/credentials';
import { FinaliseEvidenceFile, RegisterEvidenceFile, EVIDENCE_MIME_TYPES } from '../commands/evidence';
import { AbandonStaleIdentitySessions, ApplyIdentityVerificationResult, RecordVendorDeletion, StartIdentityVerification } from '../commands/identity';
import { SetRegistryHealth } from '../commands/taxonomy';
import { RecordCredentialVerification, RecordRegistryUnavailable } from '../commands/verification-desk';
import { CheckIdentityStart, GetCvParseWork, ListPendingRegistryLookups, ListStaleIdentitySessions, ListVendorDeletionsDue } from '../queries/internal';
import { GetRegistryCoverage } from '@pantheons/contracts/profile';
import { sha256Hex } from '../infra/secret-box';
import type { NormalisedIdvResult } from '../domain/identity';
import type { ProfileRuntime } from './runtime';

const dependency = () => err(kernelError('profile', 'dependencyUnavailable'));

/** E-02 upload (JS-off form post): the server receives the file and stores it; the browser never holds a storage URL. */
export async function uploadCv(rt: ProfileRuntime, actor: ActorContext, file: { name: string; type: string; bytes: Uint8Array }) {
  if (!rt.files) return dependency();
  const imported = await rt.command(ImportCv, actor, { fileName: file.name, mimeType: file.type, sizeBytes: file.bytes.byteLength });
  if (!imported.ok) return imported;
  await rt.files.put(imported.value.bucket, imported.value.objectPath, file.bytes, file.type);
  const sniffed = sniffMime(file.bytes);
  return rt.command(FinaliseCvUpload, actor, { cvDocumentId: imported.value.cvDocumentId, sizeBytes: file.bytes.byteLength, sha256: await sha256Hex(file.bytes), sniffedMimeType: sniffed ?? file.type });
}

/** Structural type sniffing (magic bytes): PDF `%PDF-`, DOCX is a ZIP container `PK\x03\x04`. */
export function sniffMime(bytes: Uint8Array): string | null {
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'application/pdf';
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  return null;
}

export const PARSE_CV_ACTOR = 'profile.parse_cv' as const;

/** Job `profile.parse_cv`: parses CVs in `parsing`, then times out the ones that took too long (11 §3.2, §7). */
export async function runCvParses(rt: ProfileRuntime, correlationId: string): Promise<Result<{ parsed: number; failed: number }>> {
  const actor = systemActor(PARSE_CV_ACTOR, correlationId);
  if (!rt.cvParser || !rt.files) return dependency();
  // C15: the parse adapter is only callable with the no-training contract flag set (ADR-0012).
  if (!rt.cvParser.noTrainingTerms) return fail(PROFILE_ERRORS.cvParserTermsMissing);
  const work = await rt.query(GetCvParseWork, actor, { limit: 5 });
  if (!work.ok) return work;
  let parsed = 0;
  let failed = 0;
  for (const item of work.value) {
    const bytes = await rt.files.get(item.bucket, item.objectPath);
    const mime = item.mimeType;
    const outcome = bytes && isAllowedCvMime(mime) ? await rt.cvParser.parse({ bytes, mimeType: mime, fileName: item.objectPath.split('/').at(-1) ?? 'cv' }) : ({ ok: false, failure: 'provider_error' } as const);
    const applied = await rt.command(ApplyCvParseResult, actor, outcome.ok ? { cvDocumentId: item.cvDocumentId, parserVersion: rt.cvParser.version, payload: outcome.payload } : { cvDocumentId: item.cvDocumentId, parserVersion: rt.cvParser.version, failureCode: outcome.failure });
    if (applied.ok && applied.value.status === 'parsed') parsed += 1;
    else failed += 1;
  }
  await rt.command(TimeOutCvParses, actor, { batchSize: 100 });
  return ok({ parsed, failed });
}

/** E-03: the number is encrypted and keyed-hashed here; the command never sees it in clear. */
export async function protectNumber(rt: ProfileRuntime, typeCode: string, jurisdiction: string | null, number: string) {
  if (!rt.secrets) return null;
  const normalised = normaliseCredentialNumber(typeCode, jurisdiction, number);
  const cipher = await rt.secrets.encrypt(number.trim());
  return { ciphertextBase64: btoa(String.fromCharCode(...cipher)), hmac: await rt.secrets.hmac(normalised), last4: last4(number) };
}

export async function addCredential(
  rt: ProfileRuntime,
  actor: ActorContext,
  form: { credentialTypeId: string; credentialTypeCode: string; jurisdictionCode: string | null; issuerName: string; number: string | null; nameOnCredential: string | null; issuedOn: string | null; expiresOn: string | null; fieldId: string | null; documentFileId: string | null },
) {
  let number = null;
  if (form.number && form.number.trim().length > 0) {
    number = await protectNumber(rt, form.credentialTypeCode, form.jurisdictionCode, form.number);
    if (number === null) return dependency();
  }
  return rt.command(AddCredential, actor, { credentialTypeId: form.credentialTypeId, jurisdictionCode: form.jurisdictionCode, issuerName: form.issuerName, number, nameOnCredential: form.nameOnCredential, issuedOn: form.issuedOn, expiresOn: form.expiresOn, fieldId: form.fieldId, documentFileId: form.documentFileId });
}

export async function uploadEvidence(rt: ProfileRuntime, actor: ActorContext, purpose: 'credential_document' | 'registry_snapshot' | 'lookup_capture', file: { name: string; type: string; bytes: Uint8Array }, credentialId: string | null, practitionerId: string | null = null) {
  if (!rt.files) return dependency();
  if (!(EVIDENCE_MIME_TYPES as readonly string[]).includes(file.type)) return fail({ ...PROFILE_ERRORS.cvTypeNotAllowed, details: { allowed: [...EVIDENCE_MIME_TYPES] } });
  const reg = await rt.command(RegisterEvidenceFile, actor, { purpose, credentialId, practitionerId, fileName: file.name, mimeType: file.type as (typeof EVIDENCE_MIME_TYPES)[number], sizeBytes: file.bytes.byteLength });
  if (!reg.ok) return reg;
  await rt.files.put('evidence', reg.value.objectPath, file.bytes, file.type);
  const fin = await rt.command(FinaliseEvidenceFile, actor, { fileId: reg.value.fileId, sizeBytes: file.bytes.byteLength, sha256: await sha256Hex(file.bytes), sniffedMimeType: sniffMime(file.bytes) });
  return fin.ok ? ok({ fileId: reg.value.fileId }) : fin;
}

/**
 * A-04 capture tool (11 §4.4 item 2): a server-side fetch of the registry's own lookup page, stamped with URL and time,
 * stored as evidence. Only URLs on the registry's lookup host are fetched (no open fetcher).
 */
export async function captureRegistryPage(rt: ProfileRuntime, actor: ActorContext, credentialId: string, registryId: string, url: string, fetchFn: typeof fetch = fetch) {
  const coverage = await rt.query(GetRegistryCoverage, actor, {});
  if (!coverage.ok) return coverage;
  const registry = coverage.value.registries.find((r) => r.registryId === registryId);
  if (!registry?.lookupUrl) return fail(PROFILE_ERRORS.notFound);
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation' });
  }
  if (target.protocol !== 'https:' || target.host !== new URL(registry.lookupUrl).host) return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation', details: { reason: 'not_registry_host' } });
  const response = await fetchFn(target.toString(), { redirect: 'error', signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!response || !response.ok) return dependency();
  const body = new TextEncoder().encode(`<!-- captured ${rt.clock.now()} from ${target.toString()} -->\n${await response.text()}`);
  return uploadEvidence(rt, actor, 'lookup_capture', { name: `capture-${registryId}.html`, type: 'text/html', bytes: body }, credentialId);
}

export const REGISTRY_LOOKUP_ACTOR = 'profile.run_registry_lookup' as const;

/** Job `profile.run_registry_lookup` (11 §4.3): no API registry is contracted at MVP (D-42), so the list starts empty. */
export async function runRegistryLookups(rt: ProfileRuntime, correlationId: string): Promise<Result<{ looked: number; unavailable: number }>> {
  const actor = systemActor(REGISTRY_LOOKUP_ACTOR, correlationId);
  const work = await rt.query(ListPendingRegistryLookups, actor, { limit: 50 });
  if (!work.ok) return work;
  let looked = 0;
  let unavailable = 0;
  for (const item of work.value) {
    const adapter = rt.registries.get(item.adapterKey);
    if (!adapter || item.registryStatus === 'down') {
      await rt.command(RecordRegistryUnavailable, actor, { credentialId: item.credentialId, registryId: item.registryId });
      unavailable += 1;
      continue;
    }
    const number = item.numberCiphertextBase64 && rt.secrets ? await rt.secrets.decrypt(Uint8Array.from(atob(item.numberCiphertextBase64), (c) => c.charCodeAt(0))) : null;
    const answer = await adapter.lookup({ credentialTypeCode: item.typeCode, jurisdictionCode: item.jurisdictionCode, number, name: item.nameOnCredential ?? item.legalName });
    if (!answer.ok) {
      await rt.command(RecordRegistryUnavailable, actor, { credentialId: item.credentialId, registryId: item.registryId });
      unavailable += 1;
      continue;
    }
    const outcome = classifyRegistryMatch(answer.match);
    const snapshot = await uploadEvidence(rt, actor, 'registry_snapshot', { name: `registry-${item.registryId}.json`, type: 'application/json', bytes: answer.snapshot.bytes }, item.credentialId);
    if (!snapshot.ok) return snapshot;
    if (outcome.kind === 'to_person') {
      // A partial picture or a discipline flag goes to a person at A-04; the flag itself is a T&S signal (never a decline).
      looked += 1;
      continue;
    }
    await rt.command(RecordCredentialVerification, actor, {
      credentialId: item.credentialId,
      method: 'registry_api',
      result: outcome.kind === 'verified' ? 'verified' : outcome.kind === 'expired' ? 'expired' : 'needs_attention',
      evidenceFileId: snapshot.value.fileId,
      evidenceGrade: outcome.kind === 'verified' ? 'primary' : null,
      registryId: item.registryId,
      registryCheckedAt: answer.registryCheckedAt,
      matchSummary: answer.match,
      attentionCode: outcome.kind === 'needs_attention' ? outcome.attentionCode : null,
      reasoning: 'Exact match at the primary registry: name, number and active status.',
    });
    looked += 1;
  }
  return ok({ looked, unavailable });
}

export const IDV_ACTOR = 'profile.apply_identity_verification_result' as const;

/** E-06 "Start verification": guard first, then the vendor session, then the command (no orphan sessions on refusal). */
export async function startIdentityCheck(rt: ProfileRuntime, actor: ActorContext, options: { handoff: 'none' | 'qr_shown'; flow?: 'standard' }) {
  if (!rt.identity || !rt.identity.supports(options.flow ?? 'standard')) return fail(PROFILE_ERRORS.idvUnavailable);
  const check = await rt.query(CheckIdentityStart, actor, {});
  if (!check.ok) return check;
  const session = await rt.identity.startSession({ practitionerRef: actor.practitionerId as string, callbackUrl: `${rt.appOrigin}/verify/identity?returned=1`, flow: options.flow ?? 'standard', language: actor.locale });
  if (!session.ok) return session.failure === 'not_configured' ? fail(PROFILE_ERRORS.idvUnavailable) : dependency();
  const started = await rt.command(StartIdentityVerification, actor, { provider: rt.identity.provider, vendorSessionRef: session.sessionRef, handoff: options.handoff });
  return started.ok ? ok({ ...started.value, hostedUrl: session.hostedUrl }) : started;
}

async function applyResult(rt: ProfileRuntime, actor: ActorContext, sessionRef: string, eventId: string | null, result: NormalisedIdvResult) {
  return rt.command(ApplyIdentityVerificationResult, actor, {
    provider: rt.identity?.provider ?? 'didit',
    vendorSessionRef: sessionRef,
    vendorEventId: eventId,
    status: result.status,
    failureCode: result.failureCode,
    documentCountry: result.documentCountry,
    documentType: result.documentType,
    checksPassed: [...result.checksPassed],
    fullName: result.fullName,
  });
}

/**
 * Didit webhook (route `/api/webhooks/didit`): the signature is verified over the raw body before anything is parsed;
 * nothing from the body is stored (R-092: only the normalised result reaches the command). A terminal status without a
 * decision in the body is re-read from the vendor API.
 */
export async function handleIdentityWebhook(rt: ProfileRuntime, rawBody: string, headers: { get(name: string): string | null }, correlationId: string): Promise<{ status: number; code: string }> {
  if (!rt.identity) return { status: 503, code: 'PROFILE.IDV_UNAVAILABLE' };
  const verified = await rt.identity.verifyWebhook(rawBody, headers, Math.floor(Date.parse(rt.clock.now()) / 1000));
  if (!verified.ok) return verified.failure === 'not_configured' ? { status: 503, code: 'PROFILE.IDV_UNAVAILABLE' } : { status: 401, code: 'PROFILE.WEBHOOK_SIGNATURE_INVALID' };
  if (verified.webhook === null) return { status: 200, code: 'ignored' };
  const actor = systemActor(IDV_ACTOR, correlationId);
  let result = verified.webhook.result;
  if ((result.status === 'passed' || result.status === 'failed') && result.checksPassed.length === 0 && result.fullName === null) {
    const fetched = await rt.identity.getResult(verified.webhook.sessionRef);
    if (fetched.ok) result = { ...fetched.result, vendorEventId: verified.webhook.eventId };
  }
  const applied = await applyResult(rt, actor, verified.webhook.sessionRef, verified.webhook.eventId, result);
  if (applied.ok) return { status: 200, code: 'applied' };
  // Unknown session: acknowledged so the vendor stops retrying; the failure is logged by the caller (dead letter + alert).
  return applied.error.code === PROFILE_ERRORS.idvSessionUnknown.code ? { status: 200, code: applied.error.code } : { status: 500, code: applied.error.code };
}

export const RECONCILE_ACTOR = 'profile.reconcile_identity_sessions' as const;

export async function reconcileIdentity(rt: ProfileRuntime, correlationId: string): Promise<Result<{ polled: number; abandoned: number }>> {
  const actor = systemActor(RECONCILE_ACTOR, correlationId);
  const abandoned = await rt.command(AbandonStaleIdentitySessions, actor, { batchSize: 100 });
  if (!abandoned.ok) return abandoned;
  if (!rt.identity) return ok({ polled: 0, abandoned: abandoned.value.abandoned });
  const stale = await rt.query(ListStaleIdentitySessions, actor, { limit: 50 });
  if (!stale.ok) return stale;
  let polled = 0;
  for (const s of stale.value) {
    const r = await rt.identity.getResult(s.vendorSessionRef);
    if (!r.ok) continue;
    await applyResult(rt, actor, s.vendorSessionRef, null, r.result);
    polled += 1;
  }
  return ok({ polled, abandoned: abandoned.value.abandoned });
}

export const PURGE_ACTOR = 'profile.purge_vendor_identity_data' as const;

/** C15 (PRF-12): vendor copies deleted on or before their date; a failure stays due and alerts (A-27 enforcement). */
export async function purgeVendorData(rt: ProfileRuntime, correlationId: string): Promise<Result<{ deleted: number; failed: number }>> {
  const actor = systemActor(PURGE_ACTOR, correlationId);
  if (!rt.identity) return dependency();
  const due = await rt.query(ListVendorDeletionsDue, actor, { limit: 100 });
  if (!due.ok) return due;
  let deleted = 0;
  let failed = 0;
  for (const d of due.value) {
    const r = await rt.identity.deleteSubjectData(d.vendorSessionRef, { erasure: d.erasure, instructionId: `profile:${d.identityVerificationId}` });
    if (!r.ok) {
      failed += 1;
      continue;
    }
    const rec = await rt.command(RecordVendorDeletion, actor, { identityVerificationId: d.identityVerificationId });
    if (rec.ok) deleted += 1;
    else failed += 1;
  }
  return failed > 0 ? fail({ code: 'PROFILE.VENDOR_DELETION_FAILED', category: 'dependency', details: { deleted, failed } }) : ok({ deleted, failed });
}

export const HEALTH_ACTOR = 'profile.check_registry_health' as const;

export async function checkRegistryHealth(rt: ProfileRuntime, correlationId: string, slowMs: number): Promise<Result<{ checked: number }>> {
  const actor = systemActor(HEALTH_ACTOR, correlationId);
  const coverage = await rt.query(GetRegistryCoverage, actor, {});
  if (!coverage.ok) return coverage;
  let checked = 0;
  for (const r of coverage.value.registries) {
    if (r.kind !== 'api' || r.status === 'retired') continue;
    const adapter = r.adapterKey ? rt.registries.get(r.adapterKey) : undefined;
    if (!adapter) continue;
    const h = await adapter.health().catch(() => ({ ok: false, latencyMs: Number.POSITIVE_INFINITY }));
    await rt.command(SetRegistryHealth, actor, { registryId: r.registryId, status: !h.ok ? 'down' : h.latencyMs > slowMs ? 'degraded' : 'active' });
    checked += 1;
  }
  return ok({ checked });
}
