/**
 * Profile sections (11 §5.1; E-02, E-03, E-47): ConfirmParsedProfile, UpdateProfile, SetFields and
 * SuggestTaxonomyEntry. Every change emits `profile.profile.updated` with the sections it touched.
 */
import { civilDateIn, defineCommand, fail, ok, type CommandContext, type DbTransaction } from '@pantheons/kernel';
import { ProfileProfileUpdated } from '@pantheons/contracts/profile';
import { z } from 'zod';
import { computeYearsInPractice } from '../domain/cv';
import { PROFILE_ERRORS } from '../domain/errors';
import { setConfirmed, updateIdentityNames, updatePractitionerFields, findIdentity, insertLink } from '../infra/practitioner-repo';
import {
  confirmAllEntries,
  confirmCv,
  currentCv,
  insertEducation,
  insertExperience,
  insertSuggestion,
  languageKnown,
  listExperience,
  removeEntry,
  removeLink,
  replacePractitionerFields,
  updateEducation,
  updateExperience,
  updateLink,
  upsertLanguage,
} from '../infra/sections-repo';
import { fieldsStatus, listPracticeSettings, publishedVersion } from '../infra/taxonomy-repo';
import { isOwnPractitioner } from './authorize';
import { ownActivePractitioner, tid } from './support';

const ym = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const text = (max: number) => z.string().trim().min(1).max(max);

const experienceEdit = z.object({
  id: z.uuid().nullable(),
  remove: z.boolean().default(false),
  role: text(200),
  organisation: text(200),
  startOn: ym,
  endOn: ym.nullable(),
  isCurrent: z.boolean(),
  description: z.string().trim().max(280).nullable(),
});

const educationEdit = z.object({
  id: z.uuid().nullable(),
  remove: z.boolean().default(false),
  degree: text(200),
  institution: text(200),
  fieldId: z.uuid().nullable(),
  completedYear: z.number().int().min(1900).max(2100).nullable(),
});

const languageEdit = z.object({ code: z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/), level: z.enum(['native', 'fluent', 'professional', 'basic']) });

const fieldSelection = z.object({
  fieldId: z.uuid(),
  isPrimary: z.boolean(),
  yearsInPractice: z.number().int().min(0).max(70).nullable(),
  yearsSource: z.enum(['declared', 'computed']),
  isCurrentPractice: z.boolean().default(true),
  practiceSettingCode: z.string().regex(/^[a-z][a-z_]{1,40}$/).nullable().default(null),
});

const linkEdit = z.object({
  id: z.uuid().nullable(),
  remove: z.boolean().default(false),
  kind: z.enum(['linkedin', 'orcid', 'registry_listing', 'portfolio', 'other']),
  url: z.string().trim().max(500).regex(/^https:\/\//),
  visibility: z.enum(['private', 'referees_and_staff', 'record']),
});

async function applyExperience(w: DbTransaction, practitionerId: string, edits: readonly z.infer<typeof experienceEdit>[], confirm: boolean): Promise<boolean> {
  for (const e of edits) {
    const row = { role: e.role, organisation: e.organisation, startOn: `${e.startOn}-01`, endOn: e.isCurrent || e.endOn === null ? null : `${e.endOn}-01`, isCurrent: e.isCurrent, description: e.description, confirmed: confirm };
    if (row.endOn !== null && row.endOn < row.startOn) return false;
    if (e.id && e.remove) await removeEntry(w, 'experience_entries', practitionerId, e.id);
    else if (e.id) await updateExperience(w, practitionerId, e.id, row);
    else if (!e.remove) await insertExperience(w, practitionerId, { ...row, cvDocumentId: null, confidenceBps: null });
  }
  return true;
}

/** Validates a field selection against the published taxonomy: active fields, one primary, known practice settings. */
async function checkFields(ctx: CommandContext, fields: readonly z.infer<typeof fieldSelection>[]) {
  if (fields.length === 0) return fail(PROFILE_ERRORS.fieldRequired);
  if (fields.filter((f) => f.isPrimary).length !== 1) return fail({ ...PROFILE_ERRORS.fieldRequired, details: { reason: 'one_primary' } });
  if (new Set(fields.map((f) => f.fieldId)).size !== fields.length) return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation' as const });
  const status = await fieldsStatus(ctx.tx, fields.map((f) => f.fieldId));
  if (fields.some((f) => status.get(f.fieldId) !== 'active')) return fail(PROFILE_ERRORS.fieldRetired);
  const version = await publishedVersion(ctx.tx);
  const settings = new Set((version ? await listPracticeSettings(ctx.tx, version.versionNo) : []).map((s) => s.code));
  if (fields.some((f) => f.practiceSettingCode !== null && !settings.has(f.practiceSettingCode))) return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation' as const });
  return ok(true);
}

/**
 * profile.ConfirmParsedProfile (E-02): headline role present and ≥ 1 field; edits applied and every entry confirmed;
 * years computed from experience rows when `years_source = computed` (D-69); `still_accurate` re-confirms (E-02
 * returning applicant).
 */
export const ConfirmParsedProfile = defineCommand({
  name: 'profile.ConfirmParsedProfile',
  input: z.object({
    headline: z.object({ role: z.string().trim().max(200), organisation: z.string().trim().max(200).nullable() }),
    experience: z.array(experienceEdit).max(60).default([]),
    education: z.array(educationEdit).max(30).default([]),
    languages: z.array(languageEdit).max(30).default([]),
    fields: z.array(fieldSelection).max(20),
    stillAccurate: z.boolean().default(false),
  }),
  output: z.object({ confirmed: z.literal(true), cvConfirmed: z.boolean() }),
  consequential: false,
  errors: [PROFILE_ERRORS.headlineRequired.code, PROFILE_ERRORS.fieldRequired.code, PROFILE_ERRORS.fieldRetired.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    if (input.headline.role.length === 0) return fail(PROFILE_ERRORS.headlineRequired);
    const fieldsOk = await checkFields(ctx, input.fields);
    if (!fieldsOk.ok) return fieldsOk;
    for (const l of input.languages) if (!(await languageKnown(ctx.tx, l.code.split('-')[0] as string)) && !(await languageKnown(ctx.tx, l.code))) return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation', details: { language: l.code } });
    const cv = await currentCv(ctx.tx, p.value.id);
    const asOf = civilDateIn(ctx.now, ctx.actor.timeZone).slice(0, 7);
    return ctx.asWriter('profile', async (w) => {
      if (!(await applyExperience(w, p.value.id, input.experience, true))) return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation', details: { reason: 'end_before_start' } });
      // The headline is the current role: kept as a current experience entry (E-02 "Headline (current role, organisation)").
      const rows = await listExperience(w, p.value.id);
      const head = rows.find((r) => r.isCurrent && r.role.toLowerCase() === input.headline.role.toLowerCase());
      if (!head) {
        await insertExperience(w, p.value.id, { cvDocumentId: null, confidenceBps: null, role: input.headline.role, organisation: input.headline.organisation ?? input.headline.role, startOn: `${asOf}-01`, endOn: null, isCurrent: true, description: null, confirmed: true });
      }
      for (const e of input.education) {
        const row = { degree: e.degree, institution: e.institution, fieldId: e.fieldId, completedYear: e.completedYear, confirmed: true };
        if (e.id && e.remove) await removeEntry(w, 'education_entries', p.value.id, e.id);
        else if (e.id) await updateEducation(w, p.value.id, e.id, row);
        else if (!e.remove) await insertEducation(w, p.value.id, { ...row, cvDocumentId: null, confidenceBps: null });
      }
      for (const l of input.languages) await upsertLanguage(w, p.value.id, l.code, l.level, 'manual', true);
      await confirmAllEntries(w, p.value.id);
      const confirmedRows = await listExperience(w, p.value.id);
      const computed = computeYearsInPractice(confirmedRows.map((r) => ({ startOn: r.startOn, endOn: r.endOn, isCurrent: r.isCurrent })), asOf);
      await replacePractitionerFields(w, p.value.id, input.fields.map((f) => ({ ...f, yearsInPractice: f.yearsSource === 'computed' ? computed : f.yearsInPractice })));
      let cvConfirmed = false;
      if (cv && cv.parseStatus === 'parsed') {
        await confirmCv(w, cv.id);
        cvConfirmed = true;
      }
      await setConfirmed(w, p.value.id, input.stillAccurate && p.value.profileConfirmedAt !== null);
      const e = await ctx.emit(ProfileProfileUpdated, { practitioner_id: tid('prc', p.value.id), sections: ['cv', 'experience', 'education', 'languages', 'fields'], confirmed: true }, { aggregateId: p.value.id, subjectPractitionerId: p.value.id });
      return e.ok ? ok({ confirmed: true as const, cvConfirmed }) : e;
    });
  },
});

/** profile.UpdateProfile (E-47, E-02): one section at a time; the locked legal name is never edited here (PRF-10). */
export const UpdateProfile = defineCommand({
  name: 'profile.UpdateProfile',
  input: z.discriminatedUnion('section', [
    z.object({
      section: z.literal('identity'),
      preferredName: z.string().trim().max(120).nullable().optional(),
      pronouns: z.string().trim().max(40).nullable().optional(),
      professionalName: z.string().trim().max(120).nullable().optional(),
      declaresNoLinkedin: z.boolean().optional(),
      legalName: z.string().optional(),
    }),
    z.object({ section: z.literal('experience'), experience: z.array(experienceEdit).min(1).max(60) }),
    z.object({ section: z.literal('education'), education: z.array(educationEdit).min(1).max(30) }),
    z.object({ section: z.literal('languages'), languages: z.array(languageEdit).min(1).max(30) }),
    z.object({ section: z.literal('links'), links: z.array(linkEdit).min(1).max(20) }),
  ]),
  output: z.object({ sections: z.array(z.string()) }),
  consequential: false,
  errors: [PROFILE_ERRORS.fieldLocked.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    if (input.section === 'identity' && input.legalName !== undefined) {
      const identity = await findIdentity(ctx.tx, p.value.id);
      if (identity?.legalNameLockedAt) return fail({ ...PROFILE_ERRORS.fieldLocked, details: { field: 'legal_name', route: 'RequestLegalNameChange' } });
      // An unlocked legal name is declared on E-08 (DeclareWorkAuthorisation), not here.
      return fail({ ...PROFILE_ERRORS.fieldLocked, details: { field: 'legal_name', route: 'DeclareWorkAuthorisation' } });
    }
    if (input.section === 'languages') {
      for (const l of input.languages) if (!(await languageKnown(ctx.tx, l.code)) && !(await languageKnown(ctx.tx, l.code.split('-')[0] as string))) return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation', details: { language: l.code } });
    }
    return ctx.asWriter('profile', async (w) => {
      const id = p.value.id;
      switch (input.section) {
        case 'identity':
          await updateIdentityNames(w, id, { ...(input.preferredName !== undefined ? { preferredName: input.preferredName || null } : {}), ...(input.pronouns !== undefined ? { pronouns: input.pronouns || null } : {}) });
          await updatePractitionerFields(w, id, { ...(input.professionalName !== undefined ? { professionalName: input.professionalName || null } : {}), ...(input.declaresNoLinkedin !== undefined ? { declaresNoLinkedin: input.declaresNoLinkedin } : {}) });
          break;
        case 'experience':
          if (!(await applyExperience(w, id, input.experience, true))) return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation', details: { reason: 'end_before_start' } });
          break;
        case 'education':
          for (const e of input.education) {
            const row = { degree: e.degree, institution: e.institution, fieldId: e.fieldId, completedYear: e.completedYear, confirmed: true };
            if (e.id && e.remove) await removeEntry(w, 'education_entries', id, e.id);
            else if (e.id) await updateEducation(w, id, e.id, row);
            else if (!e.remove) await insertEducation(w, id, { ...row, cvDocumentId: null, confidenceBps: null });
          }
          break;
        case 'languages':
          for (const l of input.languages) await upsertLanguage(w, id, l.code, l.level, 'manual', true);
          break;
        case 'links':
          for (const l of input.links) {
            if (l.id && l.remove) await removeLink(w, id, l.id);
            else if (l.id) await updateLink(w, id, l.id, l.url, l.visibility);
            else if (!l.remove) await insertLink(w, id, l.kind, l.url, l.visibility);
          }
          break;
      }
      const e = await ctx.emit(ProfileProfileUpdated, { practitioner_id: tid('prc', id), sections: [input.section], confirmed: false }, { aggregateId: id, subjectPractitionerId: id });
      return e.ok ? ok({ sections: [input.section] }) : e;
    });
  },
});

/** profile.SetFields (E-03, E-47): fields active in the current taxonomy, exactly one primary (11 §5.1). */
export const SetFields = defineCommand({
  name: 'profile.SetFields',
  input: z.object({ fields: z.array(fieldSelection).min(1).max(20) }),
  output: z.object({ count: z.number().int() }),
  consequential: false,
  errors: [PROFILE_ERRORS.fieldRetired.code, PROFILE_ERRORS.fieldRequired.code],
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    const fieldsOk = await checkFields(ctx, input.fields);
    if (!fieldsOk.ok) return fieldsOk;
    const asOf = civilDateIn(ctx.now, ctx.actor.timeZone).slice(0, 7);
    const rows = await listExperience(ctx.tx, p.value.id);
    const computed = computeYearsInPractice(rows.filter((r) => r.confirmedAt !== null).map((r) => ({ startOn: r.startOn, endOn: r.endOn, isCurrent: r.isCurrent })), asOf);
    return ctx.asWriter('profile', async (w) => {
      await replacePractitionerFields(w, p.value.id, input.fields.map((f) => ({ ...f, yearsInPractice: f.yearsSource === 'computed' ? computed : f.yearsInPractice })));
      const e = await ctx.emit(ProfileProfileUpdated, { practitioner_id: tid('prc', p.value.id), sections: ['fields'], confirmed: false }, { aggregateId: p.value.id, subjectPractitionerId: p.value.id });
      return e.ok ? ok({ count: input.fields.length }) : e;
    });
  },
});

/** profile.SuggestTaxonomyEntry (E-02 "Can't find your field? Describe it"): routed to supply ops. */
export const SuggestTaxonomyEntry = defineCommand({
  name: 'profile.SuggestTaxonomyEntry',
  input: z.object({ kind: z.enum(['field', 'credential_type']), text: text(300) }),
  output: z.object({ suggestionId: z.uuid() }),
  consequential: false,
  authorize: isOwnPractitioner,
  handler: async (ctx, input) => {
    const p = await ownActivePractitioner(ctx);
    if (!p.ok) return p;
    return ctx.asWriter('profile', async (w) => {
      const id = await insertSuggestion(w, p.value.id, input.kind, input.text);
      await ctx.recordAudit({ action: 'create', objectType: 'taxonomy_suggestion', objectId: id, subjectPractitionerId: p.value.id });
      return ok({ suggestionId: id });
    });
  },
});
