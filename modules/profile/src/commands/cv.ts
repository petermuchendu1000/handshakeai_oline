/**
 * CV import and parse (11 §3.2, §4.2; E-02). Provider calls (upload bytes, parse) happen in flows/cv.ts around these
 * commands, never inside them (00 §10).
 * [decided in build: 11 §3.2 names the upload-finalised and scan transitions without commands; they are
 * `FinaliseCvUpload` (practitioner, after the bytes are stored) and `ApplyCvScanResult` (consumer of
 * `platform.file.scanned`). `TimeOutCvParses`, `DeleteCv` and `CleanupSupersededCvs` carry the timeout, E-49 deletion
 * and retention transitions.]
 */
import { defineCommand, fail, isSystem, ok, toUuid } from '@pantheons/kernel';
import { ProfileCvParseFailed, ProfileCvParsed, ProfileCvUploaded } from '@pantheons/contracts/profile';
import { z } from 'zod';
import { CV_FAILURE_CODES, CV_MIME_TYPES, cvParseV1Schema, isAllowedCvMime, matchFields, nextCvStatus, normaliseParse, RETRYABLE_CV_FAILURES } from '../domain/cv';
import { PROFILE_ERRORS } from '../domain/errors';
import { fileFacts, finaliseUpload, newId, numberParam, registerUpload, requestFileDeletion } from '../infra/kernel';
import { findCv, findCvByFile, insertCv, insertEducation, insertExperience, setCvParsed, setCvParseFailed, setCvStatus, staleParses, supersedeCvs, supersededCvsDue, upsertLanguage, deleteCvRow } from '../infra/sections-repo';
import { listFields, publishedVersion } from '../infra/taxonomy-repo';
import { isOwnPractitioner, isSystemOrOwn } from './authorize';
import { activePractitioner, ownActivePractitioner, tid } from './support';

const anyId = z.string().min(1).transform((v) => toUuid(v));

export const PARSE_CV_JOB = 'profile.parse_cv';
export const CLEANUP_CV_JOB = 'profile.cleanup_cv_superseded';

/** profile.ImportCv: validates type and size, registers the upload, supersedes the previous CV (11 §5.1). */
export const ImportCv = defineCommand({
  name: 'profile.ImportCv',
  input: z.object({ fileName: z.string().trim().min(1).max(200), mimeType: z.string().min(1).max(200), sizeBytes: z.number().int().nonnegative() }),
  output: z.object({ cvDocumentId: z.uuid(), fileId: z.uuid(), objectPath: z.string(), bucket: z.literal('cv-documents') }),
  consequential: false,
  errors: [PROFILE_ERRORS.cvTypeNotAllowed.code, PROFILE_ERRORS.cvTooLarge.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    if (!isAllowedCvMime(input.mimeType)) return fail({ ...PROFILE_ERRORS.cvTypeNotAllowed, details: { allowed: [...CV_MIME_TYPES] } });
    const max = await numberParam(ctx, 'profile.cv_max_bytes');
    if (!max.ok) return max;
    if (input.sizeBytes === 0 || input.sizeBytes > max.value.value) return fail({ ...PROFILE_ERRORS.cvTooLarge, details: { sizeBytes: input.sizeBytes, maxBytes: max.value.value } });
    const extension = input.mimeType === 'application/pdf' ? 'pdf' : 'docx';
    return ctx.asWriter('profile', async (w) => {
      const id = await newId(w);
      const file = await registerUpload(w, {
        bucket: 'cv-documents', ownerType: 'cv_document', ownerId: id, practitionerId: p.value.id, classification: 'pii_direct', mimeType: input.mimeType,
        sizeBytes: input.sizeBytes, maxBytes: max.value.value, fileName: input.fileName, extension, userId: ctx.actor.userId, accessPermission: 'profiles:read_masked',
      });
      await insertCv(w, { id, practitionerId: p.value.id, fileId: file.fileId, mimeType: input.mimeType, sizeBytes: input.sizeBytes });
      await supersedeCvs(w, p.value.id, id);
      await ctx.recordAudit({ action: 'upload', objectType: 'cv_document', objectId: id, subjectPractitionerId: p.value.id });
      const emitted = await ctx.emit(ProfileCvUploaded, { cv_document_id: tid('cvd', id) }, { aggregateId: id, subjectPractitionerId: p.value.id });
      if (!emitted.ok) return emitted;
      return ok({ cvDocumentId: id, fileId: file.fileId, objectPath: file.objectPath, bucket: 'cv-documents' as const });
    });
  },
});

/** uploaded → scanning once the bytes are stored (platform.FinaliseUpload, 11 §3.2); 26's structural scan follows. */
export const FinaliseCvUpload = defineCommand({
  name: 'profile.FinaliseCvUpload',
  input: z.object({ cvDocumentId: z.uuid(), sizeBytes: z.number().int().positive(), sha256: z.string().regex(/^[0-9a-f]{64}$/), sniffedMimeType: z.string().nullable() }),
  output: z.object({ status: z.literal('scanning') }),
  consequential: false,
  errors: [PROFILE_ERRORS.cvTooLarge.code, PROFILE_ERRORS.invalidTransition.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const cv = await findCv(ctx.tx, input.cvDocumentId);
    if (!cv || cv.practitionerId !== ctx.actor.practitionerId) return fail(PROFILE_ERRORS.notFound);
    if (nextCvStatus(cv.parseStatus, 'scan_started') === null) return fail(PROFILE_ERRORS.invalidTransition);
    if (input.sniffedMimeType !== null && input.sniffedMimeType !== cv.mimeType) return fail({ ...PROFILE_ERRORS.cvTypeNotAllowed, details: { sniffed: input.sniffedMimeType } });
    return ctx.asWriter('profile', async (w) => {
      await finaliseUpload(w, cv.fileId, input.sizeBytes, input.sha256, input.sniffedMimeType);
      await setCvStatus(w, cv.id, { status: 'scanning' });
      return ok({ status: 'scanning' as const });
    });
  },
});

/** Consumer of `platform.file.scanned` for CVs: clean → parsing (the parse job picks it up), blocked → rejected (R-023). */
export const ApplyCvScanResult = defineCommand({
  name: 'profile.ApplyCvScanResult',
  input: z.object({ fileId: anyId, result: z.enum(['clean', 'blocked']) }),
  output: z.object({ status: z.enum(['parsing', 'rejected', 'ignored']) }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const cv = await findCvByFile(ctx.tx, input.fileId);
    if (!cv) return ok({ status: 'ignored' as const });
    const next = nextCvStatus(cv.parseStatus, input.result === 'clean' ? 'scan_clean' : 'scan_blocked');
    if (next === null) return ok({ status: 'ignored' as const });
    return ctx.asWriter('profile', async (w) => {
      if (next === 'parsing') {
        await setCvStatus(w, cv.id, { status: 'parsing', parseStarted: true, bumpAttempts: true });
        return ok({ status: 'parsing' as const });
      }
      await setCvStatus(w, cv.id, { status: 'rejected', failureCode: 'malware' });
      const e = await ctx.emit(ProfileCvParseFailed, { cv_document_id: tid('cvd', cv.id), failure_code: 'malware' }, { aggregateId: cv.id, subjectPractitionerId: cv.practitionerId });
      return e.ok ? ok({ status: 'rejected' as const }) : e;
    });
  },
});

/**
 * profile.ApplyCvParseResult (system, `profile.parse_cv`): validates `CvParseV1` (invalid output counts as a parse
 * failure), inserts unconfirmed entries labelled "From your CV", matches fields to the taxonomy (11 §4.2 item 4).
 */
export const ApplyCvParseResult = defineCommand({
  name: 'profile.ApplyCvParseResult',
  input: z.object({ cvDocumentId: z.uuid(), parserVersion: z.string().min(1).max(200), payload: z.unknown().optional(), failureCode: z.enum(CV_FAILURE_CODES).optional() }),
  output: z.object({ status: z.enum(['parsed', 'parse_failed', 'ignored']), fieldsFound: z.number().int().nonnegative() }),
  consequential: false,
  errors: [PROFILE_ERRORS.cvParseSchemaInvalid.code],
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const cv = await findCv(ctx.tx, input.cvDocumentId);
    if (!cv) return fail(PROFILE_ERRORS.notFound);
    if (cv.parseStatus !== 'parsing') return ok({ status: 'ignored' as const, fieldsFound: 0 });
    const parsed = input.failureCode === undefined ? cvParseV1Schema.safeParse(input.payload) : null;
    if (parsed === null || !parsed.success) {
      const failure = input.failureCode ?? 'provider_error';
      return ctx.asWriter('profile', async (w) => {
        await setCvParseFailed(w, cv.id, input.parserVersion, failure);
        const e = await ctx.emit(ProfileCvParseFailed, { cv_document_id: tid('cvd', cv.id), failure_code: failure }, { aggregateId: cv.id, subjectPractitionerId: cv.practitionerId });
        return e.ok ? ok({ status: 'parse_failed' as const, fieldsFound: 0 }) : e;
      });
    }
    const parse = normaliseParse(parsed.data);
    const version = await publishedVersion(ctx.tx);
    const taxonomy = version ? await listFields(ctx.tx, version.versionNo) : [];
    const { matched, unmatched } = matchFields(parse.fields.map((f) => f.label), taxonomy);
    return ctx.asWriter('profile', async (w) => {
      for (const e of parse.experience) {
        await insertExperience(w, cv.practitionerId, { cvDocumentId: cv.id, confidenceBps: e.confidenceBps, role: e.role, organisation: e.organisation, startOn: `${e.startOn}-01`, endOn: e.endOn ? `${e.endOn}-01` : null, isCurrent: e.isCurrent, description: e.description, confirmed: false });
      }
      for (const e of parse.education) {
        await insertEducation(w, cv.practitionerId, { cvDocumentId: cv.id, confidenceBps: e.confidenceBps, degree: e.degree, institution: e.institution, fieldId: null, completedYear: e.completedYear, confirmed: false });
      }
      for (const l of parse.languages) await upsertLanguage(w, cv.practitionerId, l.code, l.level, 'cv_parse', false);
      await setCvParsed(w, cv.id, input.parserVersion, { ...parse, matchedFieldIds: matched, unmatchedFieldLabels: unmatched });
      const e = await ctx.emit(ProfileCvParsed, { cv_document_id: tid('cvd', cv.id), fields_found_count: matched.length, parser_version: input.parserVersion }, { aggregateId: cv.id, subjectPractitionerId: cv.practitionerId });
      return e.ok ? ok({ status: 'parsed' as const, fieldsFound: matched.length }) : e;
    });
  },
});

/** profile.RetryCvParse: parse_failed with a retryable code and attempts left → parsing (11 §5.1). */
export const RetryCvParse = defineCommand({
  name: 'profile.RetryCvParse',
  input: z.object({ cvDocumentId: z.uuid() }),
  output: z.object({ status: z.literal('parsing') }),
  consequential: false,
  errors: [PROFILE_ERRORS.cvParseNotRetryable.code],
  authorize: isSystemOrOwn(),
  handler: async (ctx, input) => {
    const cv = await findCv(ctx.tx, input.cvDocumentId);
    if (!cv || (ctx.actor.kind === 'practitioner' && cv.practitionerId !== ctx.actor.practitionerId)) return fail(PROFILE_ERRORS.notFound);
    const max = await numberParam(ctx, 'profile.cv_parse_max_retries');
    if (!max.ok) return max;
    if (cv.parseStatus !== 'parse_failed' || cv.failureCode === null || !RETRYABLE_CV_FAILURES.includes(cv.failureCode) || cv.parseAttempts > max.value.value) {
      return fail(PROFILE_ERRORS.cvParseNotRetryable);
    }
    return ctx.asWriter('profile', async (w) => {
      await setCvStatus(w, cv.id, { status: 'parsing', parseStarted: true, bumpAttempts: true });
      return ok({ status: 'parsing' as const });
    });
  },
});

/** Job command: CVs still parsing after `profile.cv_parse_timeout_seconds` become parse_failed(timeout) (11 §3.2). */
export const TimeOutCvParses = defineCommand({
  name: 'profile.TimeOutCvParses',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ timedOut: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const timeout = await numberParam(ctx, 'profile.cv_parse_timeout_seconds');
    if (!timeout.ok) return timeout;
    const stale = await staleParses(ctx.tx, timeout.value.value, input.batchSize);
    return ctx.asWriter('profile', async (w) => {
      for (const cv of stale) {
        await setCvParseFailed(w, cv.id, null, 'timeout');
        const e = await ctx.emit(ProfileCvParseFailed, { cv_document_id: tid('cvd', cv.id), failure_code: 'timeout' }, { aggregateId: cv.id, subjectPractitionerId: cv.practitionerId });
        if (!e.ok) return e;
      }
      return ok({ timedOut: stale.length });
    });
  },
});

/** profile.DeleteCv (E-49, 11 §3.2): the file is deleted; confirmed entries stay (they are the practitioner's profile). */
export const DeleteCv = defineCommand({
  name: 'profile.DeleteCv',
  input: z.object({ cvDocumentId: z.uuid() }),
  output: z.object({ status: z.literal('deleted') }),
  consequential: false,
  errors: [PROFILE_ERRORS.invalidTransition.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const cv = await findCv(ctx.tx, input.cvDocumentId);
    if (!cv || cv.practitionerId !== ctx.actor.practitionerId) return fail(PROFILE_ERRORS.notFound);
    const p = await activePractitioner(ctx.tx, cv.practitionerId);
    if (!p.ok) return p;
    return ctx.asWriter('profile', async (w) => {
      if (cv.parseStatus !== 'superseded' && cv.parseStatus !== 'confirmed' && cv.parseStatus !== 'rejected') {
        // A CV still being read is superseded first, then deleted (practitioner request).
        await setCvStatus(w, cv.id, { status: 'superseded' });
      }
      await requestFileDeletion(w, cv.fileId, 'practitioner_request');
      await deleteCvRow(w, cv.id);
      await ctx.recordAudit({ action: 'delete', objectType: 'cv_document', objectId: cv.id, subjectPractitionerId: cv.practitionerId });
      return ok({ status: 'deleted' as const });
    });
  },
});

/** Job command `profile.cleanup_cv_superseded`: superseded and rejected CVs past retention are deleted (D-08). */
export const CleanupSupersededCvs = defineCommand({
  name: 'profile.CleanupSupersededCvs',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ deleted: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, CLEANUP_CV_JOB),
  handler: async (ctx, input) => {
    const days = await numberParam(ctx, 'profile.cv_superseded_retention_days');
    if (!days.ok) return days;
    const due = await supersededCvsDue(ctx.tx, days.value.value, input.batchSize);
    const facts = await Promise.all(due.map((cv) => fileFacts(ctx.tx, cv.fileId)));
    return ctx.asWriter('profile', async (w) => {
      let n = 0;
      for (const [i, cv] of due.entries()) {
        const f = facts[i];
        if (f && f.status !== 'deleted' && f.status !== 'deletion_pending') await requestFileDeletion(w, cv.fileId, 'retention');
        await deleteCvRow(w, cv.id);
        n += 1;
      }
      return ok({ deleted: n });
    });
  },
});
