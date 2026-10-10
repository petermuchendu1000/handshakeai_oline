/**
 * Staff desk and system queries (11 §5.2): ListCredentialQueue, GetCredentialCase, ListIdentityReviews,
 * ListTaxonomySuggestions, GetPseudonyms, GetPseudonymousProfile (v1), CountVerifiedPool, GetCohortAttributes,
 * GetCredentialMix, ExportPractitionerData. Staff reads are RLS-scoped (`credentials:read` by field,
 * `identity_checks:read`); lab reads never return a practitioner id (PRF-6, X10).
 */
import { defineQuery, fail, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import {
  CountVerifiedPool,
  ExportPractitionerData,
  GetCohortAttributes,
  GetCredentialCase,
  GetCredentialMix,
  GetPseudonymousProfile,
  GetPseudonyms,
  GetRecordHolder,
  ListCredentialQueue,
  ListIdentityReviews,
  ListTaxonomySuggestions,
} from '@pantheons/contracts/profile';
import { PROFILE_ERRORS } from '../domain/errors';
import { suppressSmallN, SMALL_N_K } from '../domain/pool';
import { credentialQueue, findCredential, listCredentials, listVerifications } from '../infra/credentials-repo';
import { findAvailability, findIdentity, ownPseudonyms, pseudonymsFor, recordHolders } from '../infra/practitioner-repo';
import { currentCv, listEducation, listExperience, listLanguages, listLinks, listOpenSuggestions, listPractitionerFields } from '../infra/sections-repo';
import { listRegistries } from '../infra/taxonomy-repo';
import { countPool, identityReviewQueue, listBgc, listIdv, listWorkAuths } from '../infra/verification-repo';
import { credentialViews } from './practitioner-queries';

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const subjectRef = (practitionerId: string) => formatTypedId('prc', practitionerId);
const isStaff = (actor: { kind: string }) => actor.kind === 'staff';

export const listCredentialQueue = defineQuery(ListCredentialQueue, {
  authorize: isStaff,
  handler: async (ctx, input) => {
    const rows = await credentialQueue(ctx.tx, { status: input.status, method: input.method, limit: input.limit });
    const creds = await Promise.all(rows.map((r) => findCredential(ctx.tx, r.credentialId)));
    return ok(rows.map((r, i) => ({ credentialId: r.credentialId, typeLabel: r.typeLabel, category: r.category, issuerName: r.issuerName, jurisdictionCode: r.jurisdictionCode, status: r.status, method: r.method, submittedAt: r.submittedAt.toISOString(), slaDueAt: iso(r.slaDueAt), pendingReferral: r.pendingReferral, registryUnavailable: r.registryUnavailable, subjectRef: subjectRef(creds[i]?.practitionerId ?? r.credentialId) })));
  },
});

export const getCredentialCase = defineQuery(GetCredentialCase, {
  authorize: isStaff,
  handler: async (ctx, input) => {
    const c = await findCredential(ctx.tx, input.credentialId);
    if (!c) return fail(PROFILE_ERRORS.notFound);
    const [view] = await credentialViews(ctx, [c]);
    const [history, registries] = await Promise.all([listVerifications(ctx.tx, [c.id]), listRegistries(ctx.tx)]);
    const reg = new Map(registries.map((r) => [r.id, r.name]));
    if (!view) return fail(PROFILE_ERRORS.notFound);
    return ok({
      credential: view,
      practitionerId: c.practitionerId,
      subjectRef: subjectRef(c.practitionerId),
      // Masked by default (A §0.8): the name on the credential is shown as initials until RevealPii.
      nameOnCredential: c.nameOnCredential ? c.nameOnCredential.split(/\s+/).map((w) => `${w[0] ?? ''}.`).join(' ') : null,
      practitionerNote: c.practitionerNote,
      hasDocument: c.documentFileId !== null,
      pendingReferral: c.pendingReferralBy && c.pendingReferralAt ? { proposedBy: c.pendingReferralBy, proposedAt: c.pendingReferralAt.toISOString() } : null,
      history: history.map((h) => ({ verificationId: h.id, attemptKind: h.attemptKind, method: h.method, result: h.result, evidenceGrade: h.evidenceGrade, registryName: h.registryId ? (reg.get(h.registryId) ?? null) : null, registryCheckedAt: iso(h.registryCheckedAt), matchSummary: h.matchSummary, decidedByKind: h.decidedByKind, decisionRecordId: h.decisionRecordId, recordedAt: h.recordedAt.toISOString() })),
      slaDueAt: view.expectedBy,
    });
  },
});

export const listIdentityReviews = defineQuery(ListIdentityReviews, {
  authorize: isStaff,
  handler: async (ctx, input) => {
    const rows = await identityReviewQueue(ctx.tx, input.limit);
    const out = [];
    for (const r of rows) {
      const attempts = (await listIdv(ctx.tx, r.practitionerId)).filter((x) => x.method === 'provider');
      out.push({ identityVerificationId: r.id, practitionerId: r.practitionerId, subjectRef: subjectRef(r.practitionerId), reason: r.manualReviewReason ?? 'practitioner_request', dueAt: iso(r.slaDueAt), requestedCheckCode: r.requestedCheckCode, attempts: attempts.length, failureCodes: attempts.map((a) => a.failureCode).filter((x): x is NonNullable<typeof x> => x !== null), createdAt: r.createdAt.toISOString() });
    }
    return ok(out);
  },
});

export const listTaxonomySuggestions = defineQuery(ListTaxonomySuggestions, {
  authorize: isStaff,
  handler: async (ctx, input) => ok((await listOpenSuggestions(ctx.tx, input.limit)).map((s) => ({ suggestionId: s.id, kind: s.kind, text: s.text, createdAt: s.createdAt.toISOString() }))),
});

export const getPseudonyms = defineQuery(GetPseudonyms, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    if ((input.audienceType === 'lab_org') !== (input.scopeId !== null)) return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation' });
    return ok(await pseudonymsFor(ctx.tx, input.audienceType, input.scopeId, input.practitionerIds));
  },
});

/** v1 (L-09, D-78): through the definer function `profile.pseudonymous_profile`, which checks `network:read`. */
export const getPseudonymousProfile = defineQuery(GetPseudonymousProfile, {
  authorize: (actor) => actor.kind === 'lab_member',
  handler: async (ctx, input) => {
    const rows = await sqlOf(ctx.tx)<{ profile: Record<string, unknown> | null }[]>`select profile.pseudonymous_profile(${input.labOrgId}, ${input.code}) as profile`;
    return ok((rows[0]?.profile ?? null) as never);
  },
});

export const countVerifiedPool = defineQuery(CountVerifiedPool, {
  authorize: (actor) => actor.kind === 'lab_member' || actor.kind === 'staff' || isSystem(actor),
  handler: async (ctx, input) => {
    const c = input.criteria;
    const criteria = { field_ids: c.fieldIds, credential_type_ids: c.credentialTypeIds, language_codes: c.languageCodes, hours_bands: c.hoursBands, identity_verified: c.identityVerified, looking_only: c.lookingOnly };
    if (ctx.actor.kind === 'lab_member' && input.labOrgId === null) return fail({ code: 'PROFILE.FORBIDDEN', category: 'forbidden' });
    const r = await countPool(ctx.tx, criteria, input.labOrgId);
    return ok({ matching: r.matching, active30d: r.active30d, available: r.available, suppressed: r.suppressed, kThreshold: r.k });
  },
});

/**
 * `GetRecordHolder` (19 masthead and signed verify payloads, 35 R-070). The name is the D-69 professional name; the
 * legal name reaches only the holder themself, because `profile.practitioner_identities` carries an owner-only
 * select policy and this query never runs a definer function or the audited `RevealPii` path. Every row carries the
 * `prc_…` Record reference, which is what 19 renders when `verifiedName` is null (C15, PRF-6).
 */
export const getRecordHolder = defineQuery(GetRecordHolder, {
  authorize: (actor) => isSystem(actor) || actor.kind === 'staff' || actor.kind === 'practitioner',
  handler: async (ctx, input) => {
    const ids = ctx.actor.kind === 'practitioner' ? input.practitionerIds.filter((id) => id === ctx.actor.practitionerId) : input.practitionerIds;
    const rows = await recordHolders(ctx.tx, ids);
    return ok(rows.map((r) => ({ practitionerId: r.id, userId: r.userId, verifiedName: r.professionalName ?? r.legalName, recordRef: subjectRef(r.id) })));
  },
});

export const getCohortAttributes = defineQuery(GetCohortAttributes, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    if (input.practitionerIds.length === 0) return ok([]);
    const rows = await sqlOf(ctx.tx)<{ practitioner_id: string; field_id: string; parent_id: string | null; depth: number; practice_setting_code: string | null; region_group: string | null }[]>`
      select pf.practitioner_id, pf.field_id, f.parent_id, f.depth, pf.practice_setting_code, pi.region_group
        from profile.practitioner_fields pf join profile.fields f on f.id = pf.field_id
        left join profile.pool_index pi on pi.practitioner_id = pf.practitioner_id
       where pf.practitioner_id = any(${input.practitionerIds}::uuid[]) and pf.is_primary and pf.removed_at is null`;
    const byId = new Map(rows.map((r) => [r.practitioner_id, r]));
    return ok(
      input.practitionerIds.map((id) => {
        const r = byId.get(id);
        const sub = r && r.depth > 0;
        return { practitionerId: id, fieldId: r ? (sub ? r.parent_id : r.field_id) : null, subFieldId: r && sub ? r.field_id : null, regionGroup: r?.region_group ?? null, practiceSettingCode: r?.practice_setting_code ?? null };
      }),
    );
  },
});

const yearsBand = (y: number | null) => (y === null ? 'unknown' : y < 5 ? '0_4' : y < 10 ? '5_9' : y < 20 ? '10_19' : '20_plus');

/** Merges cells below k into one `other` cell (00 §4 suppressSmallN); returns how many cells were merged. */
function mergeSmall<T extends { count: number }>(cells: T[], k: number, other: (n: number) => T): { cells: T[]; merged: number } {
  const keep = cells.filter((c) => c.count >= k);
  const small = cells.filter((c) => c.count < k);
  const total = small.reduce((n, c) => n + c.count, 0);
  return { cells: total >= k ? [...keep, other(total)] : keep, merged: small.length };
}

export const getCredentialMix = defineQuery(GetCredentialMix, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const sql = sqlOf(ctx.tx);
    const ids = (await sql<{ practitioner_id: string }[]>`select practitioner_id from profile.pseudonyms where audience_type = 'lab_org' and scope_id = ${input.labOrgId} and code = any(${input.codes})`).map((r) => r.practitioner_id);
    const k = SMALL_N_K;
    if (ids.length < k) return ok({ k, credentialMethods: [], yearsInPractice: [], languages: [], practiceSettings: [], suppressedCells: suppressSmallN(ids.length, k) === null ? 1 : 0 });
    const cm = await sql<{ type_label: string; method: string; n: number }[]>`
      select t.label as type_label, v.method, count(*)::int as n from profile.credentials c join profile.credential_types t on t.id = c.credential_type_id
        join profile.credential_verifications v on v.id = c.current_verification_id
       where c.practitioner_id = any(${ids}::uuid[]) and c.status = 'verified' group by t.label, v.method`;
    const yrs = await sql<{ y: number | null }[]>`select max(years_in_practice) as y from profile.practitioner_fields where practitioner_id = any(${ids}::uuid[]) and removed_at is null group by practitioner_id`;
    const langs = await sql<{ code: string; n: number }[]>`select language_code as code, count(distinct practitioner_id)::int as n from profile.practitioner_languages where practitioner_id = any(${ids}::uuid[]) group by language_code`;
    const settings = await sql<{ code: string; n: number }[]>`select practice_setting_code as code, count(distinct practitioner_id)::int as n from profile.practitioner_fields where practitioner_id = any(${ids}::uuid[]) and removed_at is null and practice_setting_code is not null group by practice_setting_code`;
    const bands = new Map<string, number>();
    for (const r of yrs) bands.set(yearsBand(r.y), (bands.get(yearsBand(r.y)) ?? 0) + 1);
    const a = mergeSmall(cm.map((r) => ({ typeLabel: r.type_label, method: r.method, count: r.n })), k, (n) => ({ typeLabel: 'other', method: 'other', count: n }));
    const b = mergeSmall([...bands].map(([band, count]) => ({ band, count })), k, (n) => ({ band: 'other', count: n }));
    const c = mergeSmall(langs.map((r) => ({ code: r.code, count: r.n })), k, (n) => ({ code: 'other', count: n }));
    const d = mergeSmall(settings.map((r) => ({ code: r.code, count: r.n })), k, (n) => ({ code: 'other', count: n }));
    return ok({ k, credentialMethods: a.cells, yearsInPractice: b.cells, languages: c.cells, practiceSettings: d.cells, suppressedCells: a.merged + b.merged + c.merged + d.merged });
  },
});

/** 34 §9.4 parts for module 11 (R-125): no identity images exist to export (C15); credential numbers stay encrypted. */
export const exportPractitionerData = defineQuery(ExportPractitionerData, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const id = input.practitionerId;
    const [identity, cv, experience, education, fields, languages, links, creds, idv, wa, availability, pseudonyms, bgc] = await Promise.all([
      findIdentity(ctx.tx, id), currentCv(ctx.tx, id), listExperience(ctx.tx, id), listEducation(ctx.tx, id), listPractitionerFields(ctx.tx, id), listLanguages(ctx.tx, id),
      listLinks(ctx.tx, id), listCredentials(ctx.tx, id), listIdv(ctx.tx, id), listWorkAuths(ctx.tx, id), findAvailability(ctx.tx, id), ownPseudonyms(ctx.tx, id), listBgc(ctx.tx, id),
    ]);
    const history = creds.length > 0 ? await listVerifications(ctx.tx, creds.map((c) => c.id)) : [];
    const texts = await sqlOf(ctx.tx)<{ details_sha256: string; residence_region: string | null; residence_city: string | null; postal_code: string | null }[]>`
      select details_sha256, residence_region, residence_city, postal_code from profile.work_authorisation_texts where practitioner_id = ${id}`;
    const json = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x: unknown) => (typeof x === 'bigint' ? x.toString() : x))) as unknown;
    return ok({
      module: 'profile' as const,
      parts: {
        identity: json(identity),
        experience: json(experience),
        education: json(education),
        fields: json(fields),
        languages: json(languages),
        links: json(links),
        credentials: json(creds.map((c) => ({ ...c, numberHmac: undefined }))),
        credential_verifications: json(history),
        identity_verifications: json(idv.map((r) => ({ ...r, vendorSessionRef: r.vendorSessionRef ? 'held by the vendor until the deletion date' : null }))),
        work_authorisations: json(wa.map((w) => ({ ...w, details: texts.find((t) => t.details_sha256 === w.detailsSha256) ?? null }))),
        availability: json(availability),
        pseudonyms: json(pseudonyms),
        background_checks: json(bgc),
      },
      files: [
        ...(cv ? [{ fileId: cv.fileId, bucket: 'cv-documents', purpose: 'cv' }] : []),
        ...creds.filter((c) => c.documentFileId !== null).map((c) => ({ fileId: c.documentFileId as string, bucket: 'evidence', purpose: 'credential_document' })),
      ],
    });
  },
});
