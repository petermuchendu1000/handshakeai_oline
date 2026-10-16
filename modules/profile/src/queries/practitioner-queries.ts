/**
 * Practitioner-facing and system queries (11 §5.2): GetTaxonomy, GetRegistryCoverage, GetProfile,
 * GetVerificationStatus, GetReusableSteps, EvaluateCredentialRequirements, GetAvailability, GetIdentitySummary,
 * ListRecordCredentials. Visibility is RLS: an owner query has no practitioner filter beyond the owner's own id.
 */
import { defineQuery, fail, isSystem, ok, type ActorContext, type DbTransaction, type QueryContext } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import {
  EvaluateCredentialRequirements,
  GetAvailability,
  GetIdentitySummary,
  GetProfile,
  GetRegistryCoverage,
  GetReusableSteps,
  GetTaxonomy,
  GetVerificationStatus,
  ListRecordCredentials,
} from '@pantheons/contracts/profile';
import type { z } from 'zod';
import { isLooking } from '../domain/availability';
import { RETRYABLE_CV_FAILURES } from '../domain/cv';
import { PROFILE_ERRORS } from '../domain/errors';
import { listCredentials, listVerifications, type CredentialRow, type VerificationRow } from '../infra/credentials-repo';
import { findAvailability, findIdentity, findPractitioner, minimumRateFor, myMinimumRate, ownPseudonyms } from '../infra/practitioner-repo';
import { currentCv, listEducation, listExperience, listLanguages, listLinks, listPractitionerFields } from '../infra/sections-repo';
import { listCoverage, listCredentialTypes, listFields, listPracticeSettings, listRegistries, publishedVersion } from '../infra/taxonomy-repo';
import { listBgc, listIdv, listWorkAuths } from '../infra/verification-repo';

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Whose rows a query reads: the owner's own id, a named id for staff and system, never another practitioner's. */
export function subjectOf(actor: ActorContext, requested: string | undefined): string | null {
  if (actor.kind === 'practitioner') return requested === undefined || requested === actor.practitionerId ? (actor.practitionerId ?? null) : null;
  if (actor.kind === 'staff' || actor.kind === 'system') return requested ?? null;
  return null;
}

const ownerStaffOrSystem = (actor: ActorContext) => actor.kind === 'practitioner' || actor.kind === 'staff' || actor.kind === 'system';

export const getTaxonomy = defineQuery(GetTaxonomy, {
  handler: async (ctx) => {
    const v = await publishedVersion(ctx.tx);
    if (!v) return ok({ versionNo: null, publishedAt: null, fields: [], credentialTypes: [], practiceSettings: [] });
    const [fields, types, settings] = await Promise.all([listFields(ctx.tx, v.versionNo), listCredentialTypes(ctx.tx, v.versionNo), listPracticeSettings(ctx.tx, v.versionNo)]);
    return ok({ versionNo: v.versionNo, publishedAt: iso(v.publishedAt), fields, credentialTypes: types, practiceSettings: settings });
  },
});

export const getRegistryCoverage = defineQuery(GetRegistryCoverage, {
  handler: async (ctx, input) => {
    const [coverage, registries, version] = await Promise.all([listCoverage(ctx.tx), listRegistries(ctx.tx), publishedVersion(ctx.tx)]);
    const types = version ? await listCredentialTypes(ctx.tx, version.versionNo) : [];
    const typeLabel = new Map(types.map((t) => [t.id, t.label]));
    const reg = new Map(registries.map((r) => [r.id, r]));
    return ok({
      coverage: coverage
        .filter((c) => (input.credentialTypeId === undefined || c.credentialTypeId === input.credentialTypeId) && (input.jurisdictionCode === undefined || c.jurisdictionCode.startsWith(input.jurisdictionCode.slice(0, 2))))
        .map((c) => ({
          coverageId: c.id,
          credentialTypeId: c.credentialTypeId,
          credentialTypeLabel: typeLabel.get(c.credentialTypeId) ?? '',
          jurisdictionCode: c.jurisdictionCode,
          method: c.method,
          registryId: c.registryId,
          registryName: c.registryId ? (reg.get(c.registryId)?.name ?? null) : null,
          registryStatus: c.registryId ? (reg.get(c.registryId)?.status ?? null) : null,
          expectedTurnaroundHours: c.expectedTurnaroundHours,
          isDefault: c.isDefault,
        })),
      registries: registries.map((r) => ({ registryId: r.id, name: r.name, jurisdictionCode: r.jurisdictionCode, kind: r.kind, adapterKey: r.adapterKey, status: r.status, statusChangedAt: r.statusChangedAt.toISOString(), requiresPaidContract: r.requiresPaidContract, lookupUrl: r.lookupUrl })),
    });
  },
});

async function maskedIdentity(tx: DbTransaction, practitionerId: string) {
  const rows = await sqlOf(tx)<{ initials: string | null; country_of_residence: string | null; legal_name_locked: boolean }[]>`
    select initials, country_of_residence, legal_name_locked from profile.identities_masked_v where practitioner_id = ${practitionerId}`;
  const r = rows[0];
  return r ? { initials: r.initials, countryOfResidence: r.country_of_residence?.trim() ?? null, legalNameLocked: r.legal_name_locked } : null;
}

export const getProfile = defineQuery(GetProfile, {
  authorize: ownerStaffOrSystem,
  handler: async (ctx, input) => {
    const id = subjectOf(ctx.actor, input.practitionerId);
    if (id === null) return fail(PROFILE_ERRORS.notFound);
    const p = await findPractitioner(ctx.tx, id);
    if (!p) return fail(PROFILE_ERRORS.notFound);
    const owner = ctx.actor.kind === 'practitioner' || ctx.actor.kind === 'system';
    const [identity, cv, experience, education, fields, languages, links, pseudonyms, typesVersion] = await Promise.all([
      owner ? findIdentity(ctx.tx, id) : Promise.resolve(null),
      currentCv(ctx.tx, id),
      listExperience(ctx.tx, id),
      listEducation(ctx.tx, id),
      listPractitionerFields(ctx.tx, id),
      listLanguages(ctx.tx, id),
      listLinks(ctx.tx, id),
      owner ? ownPseudonyms(ctx.tx, id) : Promise.resolve([]),
      publishedVersion(ctx.tx),
    ]);
    const fieldLabels = new Map((typesVersion ? await listFields(ctx.tx, typesVersion.versionNo) : []).map((f) => [f.id, f.label]));
    const low = await ctx.getParameter<number>('profile.cv_low_confidence_bps', ctx.now);
    const payload = (cv?.parsedPayload ?? null) as { headline?: { role: string; organisation: string | null; confidenceBps: number } | null; matchedFieldIds?: string[]; unmatchedFieldLabels?: string[] } | null;
    const updated = [p.profileReconfirmedAt, p.profileConfirmedAt].filter((d): d is Date => d !== null).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    return ok({
      practitionerId: p.id,
      handle: p.handle,
      status: p.status,
      professionalName: owner ? p.professionalName : null,
      declaresNoLinkedin: p.declaresNoLinkedin,
      profileConfirmedAt: iso(p.profileConfirmedAt),
      profileReconfirmedAt: iso(p.profileReconfirmedAt),
      lastUpdatedAt: iso(updated),
      lockVersion: p.lockVersion,
      identity: identity
        ? { preferredName: identity.preferredName, pronouns: identity.pronouns, legalName: identity.legalName, legalNameLocked: identity.legalNameLockedAt !== null, pendingLegalName: identity.pendingLegalName, countryOfResidence: identity.countryOfResidence?.trim() ?? null }
        : null,
      masked: owner ? null : await maskedIdentity(ctx.tx, id),
      cv: cv
        ? {
            cvDocumentId: cv.id,
            status: cv.parseStatus,
            failureCode: cv.failureCode,
            mimeType: cv.mimeType,
            sizeBytes: cv.sizeBytes,
            parserVersion: cv.parserVersion,
            uploadedAt: cv.createdAt.toISOString(),
            parsedAt: iso(cv.parsedAt),
            retryable: cv.parseStatus === 'parse_failed' && cv.failureCode !== null && RETRYABLE_CV_FAILURES.includes(cv.failureCode),
            headline: payload?.headline ?? null,
            suggestedFieldIds: payload?.matchedFieldIds ?? [],
            unmatchedFieldLabels: payload?.unmatchedFieldLabels ?? [],
          }
        : null,
      lowConfidenceBps: low.ok && typeof low.value.value === 'number' ? low.value.value : null,
      experience: experience.map((e) => ({ id: e.id, source: e.source, confidenceBps: e.parseConfidenceBps, role: e.role, organisation: e.organisation, startOn: e.startOn, endOn: e.endOn, isCurrent: e.isCurrent, description: e.description, confirmed: e.confirmedAt !== null })),
      education: education.map((e) => ({ id: e.id, source: e.source, confidenceBps: e.parseConfidenceBps, degree: e.degree, institution: e.institution, fieldId: e.fieldId, completedYear: e.completedYear, confirmed: e.confirmedAt !== null })),
      fields: fields.map((f) => ({ fieldId: f.fieldId, label: fieldLabels.get(f.fieldId) ?? '', isPrimary: f.isPrimary, yearsInPractice: f.yearsInPractice, yearsSource: f.yearsSource, isCurrentPractice: f.isCurrentPractice, practiceSettingCode: f.practiceSettingCode })),
      languages: languages.map((l) => ({ code: l.languageCode, level: l.level, source: l.source as 'cv_parse' | 'manual', confirmed: l.confirmedAt !== null })),
      links: owner ? links.map((l) => ({ id: l.id, kind: l.kind, url: l.url, visibility: l.visibility as 'private' | 'referees_and_staff' | 'record' })) : links.filter((l) => l.visibility !== 'private').map((l) => ({ id: l.id, kind: l.kind, url: l.url, visibility: l.visibility as 'referees_and_staff' | 'record' })),
      pseudonyms: pseudonyms.map((x) => ({ audienceType: x.audienceType, code: x.code, retired: x.retiredAt !== null })),
    });
  },
});

type CredentialView = z.input<typeof GetVerificationStatus.output>['credentials'][number];

/** One E-07 row with its 3-step track: Submitted → Checked with [method] → result (E-07 layout item 2). */
export async function credentialViews(ctx: QueryContext, creds: readonly CredentialRow[]): Promise<CredentialView[]> {
  if (creds.length === 0) return [];
  const [history, version, registries] = await Promise.all([listVerifications(ctx.tx, creds.map((c) => c.id)), publishedVersion(ctx.tx), listRegistries(ctx.tx)]);
  const types = new Map((version ? await listCredentialTypes(ctx.tx, version.versionNo) : []).map((t) => [t.id, t]));
  const reg = new Map(registries.map((r) => [r.id, r]));
  const dueRows = await sqlOf(ctx.tx)<{ id: string; due_at: Date | null }[]>`select id, due_at from platform.sla_clocks where id = any(${creds.map((c) => c.slaClockId).filter((x): x is string => x !== null)}::uuid[])`;
  const due = new Map(dueRows.map((r) => [r.id, r.due_at]));
  return creds.map((c) => {
    const rows = history.filter((h) => h.credentialId === c.id);
    const current: VerificationRow | undefined = rows.find((h) => h.id === c.currentVerificationId) ?? rows.at(-1);
    const decided = [...rows].reverse().find((h) => h.result !== 'pending' && h.result !== 'registry_unavailable' && h.result !== 'forgery_referred');
    const outage = rows.at(-1)?.result === 'registry_unavailable' ? (rows.at(-1)?.recordedAt ?? null) : null;
    const t = types.get(c.credentialTypeId);
    return {
      credentialId: c.id,
      credentialTypeId: c.credentialTypeId,
      typeLabel: t?.label ?? '',
      category: t?.category ?? 'other',
      fieldId: c.fieldId,
      jurisdictionCode: c.jurisdictionCode,
      issuerName: c.issuerName,
      numberLast4: c.numberLast4,
      issuedOn: c.issuedOn,
      expiresOn: c.expiresOn,
      status: c.status,
      attentionCode: c.attentionCode,
      attentionDetail: c.attentionDetail,
      method: current?.method ?? null,
      registryName: current?.registryId ? (reg.get(current.registryId)?.name ?? null) : null,
      registryUnavailableSince: iso(outage),
      evidenceGrade: decided?.evidenceGrade ?? null,
      verifiedAt: iso(c.verifiedAt),
      expectedBy: c.slaClockId ? iso(due.get(c.slaClockId) ?? null) : null,
      updatedAt: c.updatedAt.toISOString(),
      lockVersion: c.lockVersion,
      track: [
        { step: 'submitted' as const, at: c.createdAt.toISOString(), method: null, result: null },
        { step: 'checked' as const, at: iso(rows.find((h) => h.result === 'pending')?.recordedAt ?? null), method: current?.method ?? null, result: null },
        { step: 'result' as const, at: iso(decided?.recordedAt ?? null), method: decided?.method ?? null, result: decided?.result ?? null },
      ],
    };
  });
}

export const getVerificationStatus = defineQuery(GetVerificationStatus, {
  authorize: ownerStaffOrSystem,
  handler: async (ctx, input) => {
    const id = subjectOf(ctx.actor, input.practitionerId);
    if (id === null) return fail(PROFILE_ERRORS.notFound);
    const [creds, idv, wa, bgc] = await Promise.all([listCredentials(ctx.tx, id), listIdv(ctx.tx, id), listWorkAuths(ctx.tx, id), listBgc(ctx.tx, id)]);
    const max = await ctx.getParameter<number>('profile.idv_max_attempts', ctx.now);
    const providerRows = idv.filter((r) => r.method === 'provider');
    const latest = idv.at(-1) ?? null;
    const passed = [...idv].reverse().find((r) => r.status === 'passed') ?? null;
    const review = [...idv].reverse().find((r) => r.method === 'manual_review' && r.status === 'in_review') ?? null;
    const status = passed ? 'passed' : review ? 'in_review' : (latest?.status ?? 'not_started');
    const lastPass = passed?.createdAt ?? null;
    const current = wa.find((w) => w.status === 'current') ?? null;
    return ok({
      credentials: await credentialViews(ctx, creds.filter((c) => c.status !== 'withdrawn')),
      identity: {
        status,
        identityVerificationId: (passed ?? review ?? latest)?.id ?? null,
        method: (passed ?? review ?? latest)?.method ?? null,
        attemptNo: providerRows.filter((r) => r.status === 'failed' && (lastPass === null || r.createdAt > lastPass)).length,
        maxAttempts: max.ok && typeof max.value.value === 'number' ? max.value.value : null,
        failureCode: latest?.status === 'failed' ? latest.failureCode : null,
        handoffState: latest && (latest.status === 'started' || latest.status === 'processing') ? latest.handoffState : null,
        passedAt: iso(passed?.completedAt ?? null),
        documentCountry: passed?.documentCountry?.trim() ?? null,
        vendorDataDeleteOn: passed?.vendorDataDeleteOn ?? null,
        manualReview: review ? { identityVerificationId: review.id, reason: review.manualReviewReason ?? 'practitioner_request', dueAt: iso(review.slaDueAt), requestedCheckCode: review.requestedCheckCode } : null,
      },
      workAuthorisation: current
        ? { status: 'current' as const, versionNo: current.versionNo, residenceCountry: current.residenceCountry.trim(), taxResidenceCountry: current.taxResidenceCountry.trim(), eligibilityStatus: current.eligibilityStatus, declaredAt: current.declaredAt.toISOString() }
        : { status: 'not_started' as const, versionNo: null, residenceCountry: null, taxResidenceCountry: null, eligibilityStatus: null, declaredAt: null },
      backgroundChecks: bgc.map((b) => ({ backgroundCheckId: b.id, engagementId: b.engagementId, status: b.status, consentedAt: iso(b.consentedAt), resultReceivedAt: iso(b.resultReceivedAt), validUntil: b.validUntil })),
    });
  },
});

export const getReusableSteps = defineQuery(GetReusableSteps, {
  authorize: (actor, input) => isSystem(actor) || (actor.kind === 'practitioner' && actor.practitionerId === input.practitionerId),
  handler: async (ctx, input) => {
    const id = input.practitionerId;
    const [p, creds, idv, wa, bgc, avail] = await Promise.all([
      findPractitioner(ctx.tx, id),
      listCredentials(ctx.tx, id),
      listIdv(ctx.tx, id),
      listWorkAuths(ctx.tx, id),
      listBgc(ctx.tx, id),
      findAvailability(ctx.tx, id),
    ]);
    if (!p) return fail(PROFILE_ERRORS.notFound);
    const confirmed = p.profileReconfirmedAt ?? p.profileConfirmedAt;
    const live = creds.filter((c) => c.status !== 'withdrawn');
    const verified = live.filter((c) => c.status === 'verified');
    const passed = [...idv].reverse().find((r) => r.status === 'passed');
    const review = idv.find((r) => r.status === 'in_review');
    const current = wa.find((w) => w.status === 'current');
    const check = input.engagementId ? bgc.find((b) => b.engagementId === input.engagementId) : undefined;
    const steps: z.input<typeof GetReusableSteps.output> = [
      { kind: 'profile', status: confirmed ? 'done' : 'not_started', doneAt: iso(confirmed), reusableUntil: null, blockingReason: null },
      {
        kind: 'credentials',
        status: live.length === 0 ? 'not_started' : live.some((c) => c.status === 'needs_attention') ? 'attention' : verified.length > 0 ? 'done' : 'in_progress',
        doneAt: iso(verified.map((c) => c.verifiedAt).filter((d): d is Date => d !== null).sort((a, b) => a.getTime() - b.getTime())[0] ?? null),
        reusableUntil: null,
        blockingReason: live.some((c) => c.status === 'needs_attention') ? 'needs_attention' : null,
      },
      { kind: 'identity', status: passed ? 'done' : review ? 'with_a_person' : idv.some((r) => r.status === 'started' || r.status === 'processing') ? 'in_progress' : 'not_started', doneAt: iso(passed?.completedAt ?? null), reusableUntil: null, blockingReason: null },
      { kind: 'work_authorisation', status: current ? 'done' : 'not_started', doneAt: iso(current?.declaredAt ?? null), reusableUntil: null, blockingReason: current && current.eligibilityStatus !== 'eligible' ? `eligibility_${current.eligibilityStatus}` : null },
      /**
       * Availability (E-04; the fact 12 plans its `availability` step against, 12 §3.1).
       *
       * "Declared" is `hours_band is not null`, which is **11's own existing test** for a usable availability
       * declaration: `profile.pool_counts` counts the available bucket as
       * `p.is_looking and p.hours_band is not null`
       * (`20261008700000_profile_create_profile_credentials.sql:1134`). Nothing but `profile.SetAvailability`
       * ever sets `hours_band` — it has no column default, while `createPractitioner` inserts the row with
       * only a time zone (`infra/practitioner-repo.ts:71`) and `time_zone` defaults to `'UTC'`. So the row's
       * existence, and its time zone, say nothing; `hours_band` is the one field that means a person answered.
       *
       * A pause (E-47 "Pause new offers") does **not** un-declare it: it is the separate, reversible second
       * fact in that same pool expression, and it is reported as the blocking reason rather than folded into
       * the status, so an applicant who paused does not have to redo the step to apply.
       *
       * `doneAt` is the row's `updated_at`: availability is one mutable row with no version history, so that
       * is the only timestamp 11 holds for it. It feeds E-05's "Done for a previous application on 12 Sep".
       */
      {
        kind: 'availability',
        status: avail !== null && avail.hoursBand !== null ? 'done' : 'not_started',
        doneAt: avail !== null && avail.hoursBand !== null ? iso(avail.updatedAt) : null,
        reusableUntil: null,
        blockingReason: avail !== null && avail.hoursBand !== null && !isLooking(iso(avail.lookingPausedUntil), ctx.now) ? 'looking_paused' : null,
      },
    ];
    if (check) {
      steps.push({ kind: 'background_check', status: check.status === 'clear' ? 'done' : check.status === 'needs_review' ? 'with_a_person' : check.status === 'required' ? 'not_started' : 'in_progress', doneAt: iso(check.resultReceivedAt), reusableUntil: check.validUntil ? `${check.validUntil}T23:59:59.000Z` : null, blockingReason: check.status === 'declined' ? 'declined' : null });
    }
    return ok(steps);
  },
});

export const evaluateCredentialRequirements = defineQuery(EvaluateCredentialRequirements, {
  authorize: (actor) => isSystem(actor) || actor.kind === 'practitioner',
  handler: async (ctx, input) => {
    const id = subjectOf(ctx.actor, input.practitionerId);
    if (id === null) return fail(PROFILE_ERRORS.notFound);
    const creds = (await listCredentials(ctx.tx, id)).filter((c) => c.status !== 'withdrawn');
    return ok(
      input.requirements.map((r) => {
        const candidates = creds.filter(
          (c) =>
            r.credentialTypeIds.includes(c.credentialTypeId) &&
            (r.fieldIds.length === 0 || (c.fieldId !== null && r.fieldIds.includes(c.fieldId))) &&
            (r.jurisdictionCodes.length === 0 || (c.jurisdictionCode !== null && r.jurisdictionCodes.some((j) => c.jurisdictionCode === j || c.jurisdictionCode?.startsWith(`${j}-`)))),
        );
        const best = candidates.find((c) => c.status === 'verified') ?? candidates.find((c) => c.status !== 'expired' && c.status !== 'unverifiable') ?? candidates[0];
        const met = best !== undefined && (r.mustBeVerified ? best.status === 'verified' : best.status !== 'expired' && best.status !== 'unverifiable');
        return { key: r.key, met, credentialId: best?.id ?? null, credentialStatus: best?.status ?? null };
      }),
    );
  },
});

export const getAvailability = defineQuery(GetAvailability, {
  // Staff read through RLS (`profiles:read_masked`, never the minimum rate); lab actors never (C20).
  authorize: (actor) => actor.kind === 'practitioner' || isSystem(actor) || actor.kind === 'staff',
  handler: async (ctx, input) => {
    const id = subjectOf(ctx.actor, input.practitionerId);
    if (id === null) return fail(PROFILE_ERRORS.notFound);
    const a = await findAvailability(ctx.tx, id);
    if (!a) return fail(PROFILE_ERRORS.notFound);
    // PRF-13: the owner reads it through the definer function, matching as the system; staff never.
    const rate = ctx.actor.kind === 'practitioner' ? await myMinimumRate(ctx.tx) : isSystem(ctx.actor) ? await minimumRateFor(ctx.tx, id) : null;
    return ok({
      hoursBand: a.hoursBand as 'under_10' | '10_20' | '20_30' | '30_plus' | null,
      timeZone: a.timeZone,
      startOn: a.startOn,
      workingWindowsMask: a.workingWindowsMask,
      preferredEngagementTypes: a.preferredEngagementTypes,
      minRate: rate ? { amountMinor: rate.minor.toString(), currency: rate.currency.trim() } : null,
      lookingPausedUntil: iso(a.lookingPausedUntil),
      lookingPausedReason: ctx.actor.kind === 'practitioner' ? a.lookingPausedReason : null,
      isLooking: isLooking(iso(a.lookingPausedUntil), ctx.now),
      lockVersion: a.lockVersion,
    });
  },
});

export const getIdentitySummary = defineQuery(GetIdentitySummary, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const [identity, idv, wa] = await Promise.all([findIdentity(ctx.tx, input.practitionerId), listIdv(ctx.tx, input.practitionerId), listWorkAuths(ctx.tx, input.practitionerId)]);
    const current = wa.find((w) => w.status === 'current');
    const passed = idv.some((r) => r.status === 'passed');
    return ok({
      hasLegalName: Boolean(identity?.legalName),
      legalNameLocked: identity?.legalNameLockedAt !== null && identity?.legalNameLockedAt !== undefined,
      residenceCountry: current?.residenceCountry.trim() ?? null,
      taxResidenceCountry: current?.taxResidenceCountry.trim() ?? null,
      identityStatus: passed ? 'passed' : (idv.at(-1)?.status ?? 'not_started'),
      eligibilityStatus: current?.eligibilityStatus ?? null,
    });
  },
});

export const listRecordCredentials = defineQuery(ListRecordCredentials, {
  authorize: (actor, input) => isSystem(actor) || (actor.kind === 'practitioner' && actor.practitionerId === input.practitionerId),
  handler: async (ctx, input) => {
    const creds = (await listCredentials(ctx.tx, input.practitionerId)).filter((c) => c.status === 'verified' || (c.status === 'expired' && c.verifiedAt !== null));
    if (creds.length === 0) return ok([]);
    const history = await listVerifications(ctx.tx, creds.map((c) => c.id));
    const version = await publishedVersion(ctx.tx);
    const types = new Map((version ? await listCredentialTypes(ctx.tx, version.versionNo) : []).map((t) => [t.id, t]));
    const out: z.input<typeof ListRecordCredentials.output> = [];
    for (const c of creds) {
      // C11: only a verification with method and grade is a Record fact; unverified claims never reach the Record.
      const v = [...history].reverse().find((h) => h.credentialId === c.id && (h.result === 'verified' || h.result === 'verified_with_note') && h.evidenceGrade !== null);
      if (!v || !c.verifiedAt || !v.evidenceGrade) continue;
      out.push({ credentialId: c.id, typeLabel: types.get(c.credentialTypeId)?.label ?? '', category: types.get(c.credentialTypeId)?.category ?? 'other', fieldId: c.fieldId, method: v.method, evidenceGrade: v.evidenceGrade, verifiedOn: c.verifiedAt.toISOString().slice(0, 10), status: c.status === 'expired' ? 'expired' : 'verified', activeUntil: c.status === 'expired' ? c.expiresOn : null });
    }
    return ok(out);
  },
});
