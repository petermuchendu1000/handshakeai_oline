/**
 * Credential claims (11 §3.3, §4.3; E-03, E-07): AddCredential, UpdateCredential, WithdrawCredential,
 * ResolveCredentialAttention and StartCredentialCheck. The number arrives already envelope-encrypted and keyed-hashed
 * by the flow (secrets stay out of commands, 37 §2).
 */
import { defineCommand, fail, isSystem, ok, toUuid, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { ProfileCredentialAdded, ProfileCredentialDuplicateDetected, ProfileCredentialUpdated, ProfileCredentialWithdrawn } from '@pantheons/contracts/profile';
import { z } from 'zod';
import { nextCredentialStatus, type AttemptKind, type CredentialStatus, type VerificationMethod } from '../domain/credentials';
import { PROFILE_ERRORS } from '../domain/errors';
import { contractingCalendarId, fileFacts, newId, numberParam, resumeClock, startClock, stopClock } from '../infra/kernel';
import { findCredential, findCredentialFull, insertCredential, insertVerification, latestVerification, listVerifications, sameNumberHolders, setCredentialState, updateCredentialClaim } from '../infra/credentials-repo';
import { findCredentialType, resolveCoverage } from '../infra/taxonomy-repo';
import { isOwnPractitioner } from './authorize';
import { clockActor, ownActivePractitioner, tid } from './support';

const civil = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const jurisdiction = z.string().regex(/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/);
const protectedNumber = z.object({ ciphertextBase64: z.string().min(1).max(4000), hmac: z.string().regex(/^[0-9a-f]{64}$/), last4: z.string().max(4) });

const decode = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** Starts the SLA-CRED-VERIFY clock for a credential (fails closed without a definition, 35 R-136). */
async function startVerifyClock(ctx: CommandContext, w: DbTransaction, credentialId: string, practitionerId: string, calendarId: string | null): Promise<Result<string>> {
  const days = await numberParam(ctx, 'profile.credential_verify_business_days');
  if (!days.ok) return days;
  return startClock(w, { code: 'SLA-CRED-VERIFY', subjectType: 'credential', subjectId: credentialId, targetValue: days.value.value, parameterRef: days.value.ref, calendarId, practitionerId, correlationId: ctx.actor.correlationId, actorKind: ctx.actor.kind === 'system' ? 'system' : ctx.actor.kind, actorId: ctx.actor.userId });
}

/** The method a credential is checked with: the default coverage row, else document review by a person (11 §4.3 item 1). */
export async function methodFor(tx: DbTransaction, credentialTypeId: string, jurisdictionCode: string | null): Promise<{ method: VerificationMethod; registryId: string | null; turnaroundHours: number | null }> {
  const coverage = await resolveCoverage(tx, credentialTypeId, jurisdictionCode);
  return coverage ? { method: coverage.method, registryId: coverage.registryId, turnaroundHours: coverage.expectedTurnaroundHours } : { method: 'document_review', registryId: null, turnaroundHours: null };
}

/** A `pending` verification row records a started check (11 §2.2). */
async function startAttempt(w: DbTransaction, tx: DbTransaction, credentialId: string, credentialTypeId: string, jurisdictionCode: string | null, attemptKind: AttemptKind): Promise<string> {
  const m = await methodFor(tx, credentialTypeId, jurisdictionCode);
  return insertVerification(w, { credentialId, attemptKind, method: m.method, result: 'pending', evidenceGrade: null, registryId: m.method === 'registry_api' || m.method === 'registry_manual' ? m.registryId : null, registryCheckedAt: null, matchSummary: null, evidenceItemId: null, decisionRecordId: null, decidedByKind: 'system', decidedBy: null, secondApproverId: null, recordedBy: null });
}

/** profile.AddCredential (E-03): → submitted; own duplicate refused, cross-account duplicate signalled to 25 (C4). */
export const AddCredential = defineCommand({
  name: 'profile.AddCredential',
  input: z.object({
    credentialTypeId: z.uuid(),
    jurisdictionCode: jurisdiction.nullable(),
    issuerName: z.string().trim().min(1).max(200),
    number: protectedNumber.nullable(),
    nameOnCredential: z.string().trim().max(200).nullable().default(null),
    issuedOn: civil.nullable().default(null),
    expiresOn: civil.nullable().default(null),
    fieldId: z.uuid().nullable().default(null),
    documentFileId: z.uuid().nullable().default(null),
  }),
  output: z.object({ credentialId: z.uuid(), slaClockId: z.uuid() }),
  consequential: false,
  errors: [PROFILE_ERRORS.credentialDuplicate.code, PROFILE_ERRORS.numberRequired.code, PROFILE_ERRORS.credentialTypeInactive.code, PROFILE_ERRORS.clockUnavailable.code, PROFILE_ERRORS.fieldRequired.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    const type = await findCredentialType(ctx.tx, input.credentialTypeId);
    if (!type || type.status !== 'active') return fail(PROFILE_ERRORS.credentialTypeInactive);
    if (type.requiresNumber && input.number === null) return fail(PROFILE_ERRORS.numberRequired);
    if (input.expiresOn && input.issuedOn && input.expiresOn < input.issuedOn) return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation', details: { reason: 'expires_before_issued' } });
    if (input.documentFileId) {
      const f = await fileFacts(ctx.tx, input.documentFileId);
      if (!f || f.bucket !== 'evidence') return fail(PROFILE_ERRORS.notFound);
    }
    // 11 §2.2 field_id: the field the credential qualifies; `profile.credential.added` carries it (31 §3).
    const fieldId = input.fieldId ?? type.defaultFieldIds[0] ?? null;
    if (fieldId === null) return fail({ ...PROFILE_ERRORS.fieldRequired, details: { reason: 'credential_field' } });
    const calendarId = await contractingCalendarId(ctx.tx);
    return ctx.asWriter('profile', async (w) => {
      const holders = input.number ? await sameNumberHolders(w, input.number.hmac) : [];
      const own = holders.find((h) => h.practitionerId === p.value.id);
      if (own) return fail({ ...PROFILE_ERRORS.credentialDuplicate, details: { existingCredentialId: own.id } });
      const id = await newId(w);
      await insertCredential(w, {
        id, practitionerId: p.value.id, credentialTypeId: type.id, fieldId, jurisdictionCode: input.jurisdictionCode,
        issuerName: input.issuerName, numberCiphertext: input.number ? decode(input.number.ciphertextBase64) : null, numberLast4: input.number?.last4 ?? null,
        numberHmac: input.number?.hmac ?? null, nameOnCredential: input.nameOnCredential, issuedOn: input.issuedOn, expiresOn: input.expiresOn, documentFileId: input.documentFileId,
      });
      const clock = await startVerifyClock(ctx, w, id, p.value.id, calendarId);
      if (!clock.ok) return clock;
      await setCredentialState(w, id, { status: 'submitted', slaClockId: clock.value });
      for (const other of holders) {
        const d = await ctx.emit(ProfileCredentialDuplicateDetected, { credential_id: tid('crd', id), other_credential_id: tid('crd', other.id) }, { aggregateId: id, subjectPractitionerId: p.value.id });
        if (!d.ok) return d;
      }
      await ctx.recordAudit({ action: 'create', objectType: 'credential', objectId: id, subjectPractitionerId: p.value.id });
      const e = await ctx.emit(
        ProfileCredentialAdded,
        { credential_id: tid('crd', id), credential_type_id: tid('cty', type.id), field_id: tid('fld', fieldId), jurisdiction_code: input.jurisdictionCode },
        { aggregateId: id, subjectPractitionerId: p.value.id },
      );
      return e.ok ? ok({ credentialId: id, slaClockId: clock.value }) : e;
    });
  },
});

/** profile.StartCredentialCheck (system, consumer of `profile.credential.added`): submitted → checking with a pending row. */
export const StartCredentialCheck = defineCommand({
  name: 'profile.StartCredentialCheck',
  input: z.object({ credentialId: z.string().min(1).transform((v) => toUuid(v)) }),
  output: z.object({ status: z.enum(['checking', 'ignored']), method: z.string().nullable() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const c = await findCredential(ctx.tx, input.credentialId);
    if (!c) return fail(PROFILE_ERRORS.notFound);
    if (nextCredentialStatus(c.status, { kind: 'start_check' }) === null) return ok({ status: 'ignored' as const, method: null });
    return ctx.asWriter('profile', async (w) => {
      const vid = await startAttempt(w, ctx.tx, c.id, c.credentialTypeId, c.jurisdictionCode, 'initial');
      await setCredentialState(w, c.id, { status: 'checking', currentVerificationId: vid });
      const latest = await latestVerification(w, c.id);
      return ok({ status: 'checking' as const, method: latest?.method ?? null });
    });
  },
});

/** profile.UpdateCredential (E-03, E-07, E-47): changed claim or new evidence → checking, new clock and attempt row. */
export const UpdateCredential = defineCommand({
  name: 'profile.UpdateCredential',
  input: z.object({
    credentialId: z.uuid(),
    expectedLockVersion: z.number().int().nonnegative(),
    issuerName: z.string().trim().min(1).max(200).optional(),
    jurisdictionCode: jurisdiction.nullable().optional(),
    number: protectedNumber.nullable().optional(),
    nameOnCredential: z.string().trim().max(200).nullable().optional(),
    issuedOn: civil.nullable().optional(),
    expiresOn: civil.nullable().optional(),
    documentFileId: z.uuid().nullable().optional(),
  }),
  output: z.object({ status: z.literal('checking') }),
  consequential: false,
  errors: [PROFILE_ERRORS.credentialWithdrawn.code, PROFILE_ERRORS.credentialDuplicate.code, PROFILE_ERRORS.clockUnavailable.code, PROFILE_ERRORS.staleVersion.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    const c = await findCredential(ctx.tx, input.credentialId);
    if (!c || c.practitionerId !== p.value.id) return fail(PROFILE_ERRORS.notFound);
    if (c.status === 'withdrawn') return fail(PROFILE_ERRORS.credentialWithdrawn);
    if (c.lockVersion !== input.expectedLockVersion) return fail(PROFILE_ERRORS.staleVersion);
    const next: CredentialStatus | null = nextCredentialStatus(c.status, { kind: 'update' }) ?? (c.status === 'checking' ? 'checking' : null);
    if (next === null) return fail(PROFILE_ERRORS.invalidTransition);
    const calendarId = await contractingCalendarId(ctx.tx);
    return ctx.asWriter('profile', async (w) => {
      if (input.number) {
        const holders = await sameNumberHolders(w, input.number.hmac);
        const own = holders.find((h) => h.practitionerId === p.value.id && h.id !== c.id);
        if (own) return fail({ ...PROFILE_ERRORS.credentialDuplicate, details: { existingCredentialId: own.id } });
      }
      await updateCredentialClaim(w, c.id, {
        ...(input.issuerName !== undefined ? { issuerName: input.issuerName } : {}),
        ...(input.jurisdictionCode !== undefined ? { jurisdictionCode: input.jurisdictionCode } : {}),
        ...(input.number !== undefined ? { numberCiphertext: input.number ? decode(input.number.ciphertextBase64) : null, numberLast4: input.number?.last4 ?? null, numberHmac: input.number?.hmac ?? null } : {}),
        ...(input.nameOnCredential !== undefined ? { nameOnCredential: input.nameOnCredential } : {}),
        ...(input.issuedOn !== undefined ? { issuedOn: input.issuedOn } : {}),
        ...(input.expiresOn !== undefined ? { expiresOn: input.expiresOn } : {}),
        ...(input.documentFileId !== undefined ? { documentFileId: input.documentFileId } : {}),
      });
      if (c.slaClockId) await stopClock(w, c.slaClockId, 'superseded', clockActor(ctx));
      const clock = await startVerifyClock(ctx, w, c.id, p.value.id, calendarId);
      if (!clock.ok) return clock;
      const vid = await startAttempt(w, ctx.tx, c.id, c.credentialTypeId, input.jurisdictionCode !== undefined ? input.jurisdictionCode : c.jurisdictionCode, 'resubmission');
      await setCredentialState(w, c.id, { status: 'checking', currentVerificationId: c.status === 'verified' ? null : vid, slaClockId: clock.value, attentionCode: null, attentionDetail: null });
      await ctx.recordAudit({ action: 'edit', objectType: 'credential', objectId: c.id, subjectPractitionerId: p.value.id });
      const e = await ctx.emit(ProfileCredentialUpdated, { credential_id: tid('crd', c.id), status: 'checking' }, { aggregateId: c.id, subjectPractitionerId: p.value.id });
      return e.ok ? ok({ status: 'checking' as const }) : e;
    });
  },
});

/** profile.WithdrawCredential (E-03): → withdrawn; the Record stops showing it at once (19 reads live, R-068). */
export const WithdrawCredential = defineCommand({
  name: 'profile.WithdrawCredential',
  input: z.object({ credentialId: z.uuid() }),
  output: z.object({ status: z.literal('withdrawn') }),
  consequential: false,
  errors: [PROFILE_ERRORS.credentialWithdrawn.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    const c = await findCredential(ctx.tx, input.credentialId);
    if (!c || c.practitionerId !== p.value.id) return fail(PROFILE_ERRORS.notFound);
    if (c.status === 'withdrawn') return fail(PROFILE_ERRORS.credentialWithdrawn);
    return ctx.asWriter('profile', async (w) => {
      if (c.slaClockId) await stopClock(w, c.slaClockId, 'withdrawn', clockActor(ctx));
      await setCredentialState(w, c.id, { status: 'withdrawn' });
      await ctx.recordAudit({ action: 'edit', objectType: 'credential', objectId: c.id, subjectPractitionerId: p.value.id, details: { change: 'withdrawn' } });
      const e = await ctx.emit(ProfileCredentialWithdrawn, { credential_id: tid('crd', c.id) }, { aggregateId: c.id, subjectPractitionerId: p.value.id });
      return e.ok ? ok({ status: 'withdrawn' as const }) : e;
    });
  },
});

/**
 * profile.ResolveCredentialAttention (E-03, E-07): confirm the name with a one-line explanation, attach a name-change
 * document, or correct the number → checking; the paused clock resumes on the DR that paused it.
 */
export const ResolveCredentialAttention = defineCommand({
  name: 'profile.ResolveCredentialAttention',
  input: z.discriminatedUnion('resolution', [
    z.object({ credentialId: z.uuid(), resolution: z.literal('confirm_name'), explanation: z.string().trim().min(1).max(280) }),
    z.object({ credentialId: z.uuid(), resolution: z.literal('name_change_document'), documentFileId: z.uuid() }),
    z.object({ credentialId: z.uuid(), resolution: z.literal('corrected_number'), number: protectedNumber }),
  ]),
  output: z.object({ status: z.literal('checking') }),
  consequential: false,
  errors: [PROFILE_ERRORS.notNeedsAttention.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    const c = await findCredential(ctx.tx, input.credentialId);
    if (!c || c.practitionerId !== p.value.id) return fail(PROFILE_ERRORS.notFound);
    if (c.status !== 'needs_attention') return fail(PROFILE_ERRORS.notNeedsAttention);
    if (input.resolution === 'name_change_document') {
      const f = await fileFacts(ctx.tx, input.documentFileId);
      if (!f || f.bucket !== 'evidence') return fail(PROFILE_ERRORS.notFound);
    }
    const history = await listVerifications(ctx.tx, [c.id]);
    const pausedBy = [...history].reverse().find((v) => v.result === 'needs_attention')?.decisionRecordId ?? null;
    return ctx.asWriter('profile', async (w) => {
      if (input.resolution === 'corrected_number') {
        const holders = await sameNumberHolders(w, input.number.hmac);
        if (holders.some((h) => h.practitionerId === p.value.id && h.id !== c.id)) return fail(PROFILE_ERRORS.credentialDuplicate);
        await updateCredentialClaim(w, c.id, { numberCiphertext: decode(input.number.ciphertextBase64), numberLast4: input.number.last4, numberHmac: input.number.hmac });
      }
      if (input.resolution === 'name_change_document') await updateCredentialClaim(w, c.id, { documentFileId: input.documentFileId });
      if (c.slaClockId && pausedBy) await resumeClock(w, c.slaClockId, pausedBy, clockActor(ctx));
      const full = await findCredentialFull(w, c.id);
      const vid = await startAttempt(w, ctx.tx, c.id, c.credentialTypeId, full?.jurisdictionCode ?? c.jurisdictionCode, 'resubmission');
      await setCredentialState(w, c.id, { status: 'checking', currentVerificationId: vid, practitionerNote: input.resolution === 'confirm_name' ? input.explanation : null });
      const e = await ctx.emit(ProfileCredentialUpdated, { credential_id: tid('crd', c.id), status: 'checking' }, { aggregateId: c.id, subjectPractitionerId: p.value.id });
      return e.ok ? ok({ status: 'checking' as const }) : e;
    });
  },
});
