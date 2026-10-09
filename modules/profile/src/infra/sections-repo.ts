/**
 * SQL for the CV and the career sections of the profile (11 §2.2): cv_documents, experience and education entries,
 * fields of practice, languages, professional links and taxonomy suggestions.
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import type { CvFailureCode, CvStatus } from '../domain/cv';

export interface CvRow {
  readonly id: string;
  readonly practitionerId: string;
  readonly fileId: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly parseStatus: CvStatus;
  readonly failureCode: CvFailureCode | null;
  readonly parserVersion: string | null;
  readonly parsedPayload: Record<string, unknown> | null;
  readonly parseStartedAt: Date | null;
  readonly parsedAt: Date | null;
  readonly confirmedAt: Date | null;
  readonly parseAttempts: number;
  readonly createdAt: Date;
}

const cvRow = (r: Record<string, unknown>): CvRow => ({
  id: r['id'] as string,
  practitionerId: r['practitioner_id'] as string,
  fileId: r['file_id'] as string,
  mimeType: r['mime_type'] as string,
  sizeBytes: r['size_bytes'] as number,
  parseStatus: r['parse_status'] as CvStatus,
  failureCode: r['failure_code'] as CvFailureCode | null,
  parserVersion: r['parser_version'] as string | null,
  parsedPayload: r['parsed_payload'] as Record<string, unknown> | null,
  parseStartedAt: r['parse_started_at'] as Date | null,
  parsedAt: r['parsed_at'] as Date | null,
  confirmedAt: r['confirmed_at'] as Date | null,
  parseAttempts: r['parse_attempts'] as number,
  createdAt: r['created_at'] as Date,
});

export async function findCv(tx: DbTransaction, id: string): Promise<CvRow | null> {
  const rows = await sqlOf(tx)`select * from profile.cv_documents where id = ${id}`;
  return rows[0] ? cvRow(rows[0]) : null;
}

export async function findCvByFile(tx: DbTransaction, fileId: string): Promise<CvRow | null> {
  const rows = await sqlOf(tx)`select * from profile.cv_documents where file_id = ${fileId}`;
  return rows[0] ? cvRow(rows[0]) : null;
}

/** The newest CV that is not deleted or superseded. */
export async function currentCv(tx: DbTransaction, practitionerId: string): Promise<CvRow | null> {
  const rows = await sqlOf(tx)`select * from profile.cv_documents where practitioner_id = ${practitionerId}
     and parse_status not in ('superseded','deleted') order by created_at desc limit 1`;
  return rows[0] ? cvRow(rows[0]) : null;
}

export async function insertCv(w: DbTransaction, c: { id: string; practitionerId: string; fileId: string; mimeType: string; sizeBytes: number }): Promise<void> {
  await sqlOf(w)`insert into profile.cv_documents (id, practitioner_id, file_id, mime_type, size_bytes)
    values (${c.id}, ${c.practitionerId}, ${c.fileId}, ${c.mimeType}, ${c.sizeBytes})`;
}

/** Previous non-terminal CVs become superseded; their unconfirmed parsed entries are soft-deleted (11 §3.2). */
export async function supersedeCvs(w: DbTransaction, practitionerId: string, exceptId: string): Promise<string[]> {
  const sql = sqlOf(w);
  const rows = await sql<{ id: string }[]>`update profile.cv_documents set parse_status = 'superseded'
     where practitioner_id = ${practitionerId} and id <> ${exceptId} and parse_status not in ('superseded','deleted','rejected') returning id`;
  const ids = rows.map((r) => r.id);
  if (ids.length > 0) {
    await sql`update profile.experience_entries set deleted_at = now() where cv_document_id = any(${ids}::uuid[]) and confirmed_at is null and deleted_at is null`;
    await sql`update profile.education_entries set deleted_at = now() where cv_document_id = any(${ids}::uuid[]) and confirmed_at is null and deleted_at is null`;
  }
  return ids;
}

export async function setCvStatus(w: DbTransaction, id: string, s: { status: CvStatus; failureCode?: CvFailureCode | null; parseStarted?: boolean; bumpAttempts?: boolean }): Promise<void> {
  await sqlOf(w)`update profile.cv_documents set parse_status = ${s.status},
      failure_code = ${s.failureCode === undefined ? null : s.failureCode},
      parse_started_at = case when ${s.parseStarted ?? false} then now() else parse_started_at end,
      parse_attempts = parse_attempts + case when ${s.bumpAttempts ?? false} then 1 else 0 end
    where id = ${id}`;
}

export async function setCvParsed(w: DbTransaction, id: string, parserVersion: string, payload: Record<string, unknown>): Promise<void> {
  const sql = sqlOf(w);
  await sql`update profile.cv_documents set parse_status = 'parsed', failure_code = null, parser_version = ${parserVersion},
      parsed_payload = ${sql.json(payload as never)}, parsed_payload_schema_version = 1, parsed_at = now() where id = ${id}`;
}

export async function setCvParseFailed(w: DbTransaction, id: string, parserVersion: string | null, failure: CvFailureCode): Promise<void> {
  await sqlOf(w)`update profile.cv_documents set parse_status = 'parse_failed', failure_code = ${failure}, parser_version = coalesce(${parserVersion}, parser_version) where id = ${id}`;
}

export async function confirmCv(w: DbTransaction, id: string): Promise<void> {
  await sqlOf(w)`update profile.cv_documents set parse_status = 'confirmed', confirmed_at = now() where id = ${id} and parse_status = 'parsed'`;
}

export async function deleteCvRow(w: DbTransaction, id: string): Promise<void> {
  await sqlOf(w)`update profile.cv_documents set parse_status = 'deleted', parsed_payload = null, parsed_payload_schema_version = null where id = ${id}`;
}

export async function staleParses(tx: DbTransaction, olderThanSeconds: number, limit: number): Promise<CvRow[]> {
  const rows = await sqlOf(tx)`select * from profile.cv_documents where parse_status = 'parsing'
     and parse_started_at < now() - make_interval(secs => ${olderThanSeconds}) order by parse_started_at limit ${limit}`;
  return rows.map(cvRow);
}

export async function parsesToRun(tx: DbTransaction, limit: number): Promise<CvRow[]> {
  const rows = await sqlOf(tx)`select * from profile.cv_documents where parse_status = 'parsing' order by parse_started_at limit ${limit}`;
  return rows.map(cvRow);
}

export async function supersededCvsDue(tx: DbTransaction, days: number, limit: number): Promise<CvRow[]> {
  const rows = await sqlOf(tx)`select * from profile.cv_documents where parse_status in ('superseded','rejected')
     and updated_at < now() - make_interval(days => ${days}) order by updated_at limit ${limit}`;
  return rows.map(cvRow);
}

// ---- Entries ------------------------------------------------------------------------------------------------------

export interface ExperienceRow {
  readonly id: string;
  readonly cvDocumentId: string | null;
  readonly source: 'cv_parse' | 'manual';
  readonly parseConfidenceBps: number | null;
  readonly role: string;
  readonly organisation: string;
  readonly startOn: string;
  readonly endOn: string | null;
  readonly isCurrent: boolean;
  readonly description: string | null;
  readonly confirmedAt: Date | null;
}

export async function listExperience(tx: DbTransaction, practitionerId: string): Promise<ExperienceRow[]> {
  const rows = await sqlOf(tx)`select id, cv_document_id, source, parse_confidence_bps, role, organisation, to_char(start_on, 'YYYY-MM-DD') as start_on,
      to_char(end_on, 'YYYY-MM-DD') as end_on, is_current, description, confirmed_at
    from profile.experience_entries where practitioner_id = ${practitionerId} and deleted_at is null order by is_current desc, start_on desc`;
  return rows.map((r) => ({
    id: r['id'] as string,
    cvDocumentId: r['cv_document_id'] as string | null,
    source: r['source'] as 'cv_parse' | 'manual',
    parseConfidenceBps: r['parse_confidence_bps'] as number | null,
    role: r['role'] as string,
    organisation: r['organisation'] as string,
    startOn: r['start_on'] as string,
    endOn: r['end_on'] as string | null,
    isCurrent: r['is_current'] as boolean,
    description: r['description'] as string | null,
    confirmedAt: r['confirmed_at'] as Date | null,
  }));
}

export interface EducationRow {
  readonly id: string;
  readonly cvDocumentId: string | null;
  readonly source: 'cv_parse' | 'manual';
  readonly parseConfidenceBps: number | null;
  readonly degree: string;
  readonly institution: string;
  readonly fieldId: string | null;
  readonly completedYear: number | null;
  readonly confirmedAt: Date | null;
}

export async function listEducation(tx: DbTransaction, practitionerId: string): Promise<EducationRow[]> {
  const rows = await sqlOf(tx)`select id, cv_document_id, source, parse_confidence_bps, degree, institution, field_id, completed_year, confirmed_at
    from profile.education_entries where practitioner_id = ${practitionerId} and deleted_at is null order by completed_year desc nulls last`;
  return rows.map((r) => ({
    id: r['id'] as string,
    cvDocumentId: r['cv_document_id'] as string | null,
    source: r['source'] as 'cv_parse' | 'manual',
    parseConfidenceBps: r['parse_confidence_bps'] as number | null,
    degree: r['degree'] as string,
    institution: r['institution'] as string,
    fieldId: r['field_id'] as string | null,
    completedYear: r['completed_year'] as number | null,
    confirmedAt: r['confirmed_at'] as Date | null,
  }));
}

export async function insertExperience(
  w: DbTransaction,
  practitionerId: string,
  e: { cvDocumentId: string | null; confidenceBps: number | null; role: string; organisation: string; startOn: string; endOn: string | null; isCurrent: boolean; description: string | null; confirmed: boolean },
): Promise<string> {
  const rows = await sqlOf(w)<{ id: string }[]>`insert into profile.experience_entries
      (practitioner_id, cv_document_id, source, parse_confidence_bps, role, organisation, start_on, end_on, is_current, description, confirmed_at)
    values (${practitionerId}, ${e.cvDocumentId}, ${e.cvDocumentId ? 'cv_parse' : 'manual'}, ${e.confidenceBps}, ${e.role}, ${e.organisation},
      ${e.startOn}, ${e.endOn}, ${e.isCurrent}, ${e.description}, case when ${e.confirmed} then now() end) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function updateExperience(w: DbTransaction, practitionerId: string, id: string, e: { role: string; organisation: string; startOn: string; endOn: string | null; isCurrent: boolean; description: string | null; confirmed: boolean }): Promise<boolean> {
  const rows = await sqlOf(w)`update profile.experience_entries set organisation = ${e.organisation}, role = ${e.role}, start_on = ${e.startOn},
      end_on = ${e.endOn}, is_current = ${e.isCurrent}, description = ${e.description},
      confirmed_at = case when ${e.confirmed} then coalesce(confirmed_at, now()) else confirmed_at end
    where id = ${id} and practitioner_id = ${practitionerId} and deleted_at is null returning id`;
  return rows.length > 0;
}

export async function removeEntry(w: DbTransaction, table: 'experience_entries' | 'education_entries', practitionerId: string, id: string): Promise<boolean> {
  const sql = sqlOf(w);
  const rows =
    table === 'experience_entries'
      ? await sql`update profile.experience_entries set deleted_at = now() where id = ${id} and practitioner_id = ${practitionerId} and deleted_at is null returning id`
      : await sql`update profile.education_entries set deleted_at = now() where id = ${id} and practitioner_id = ${practitionerId} and deleted_at is null returning id`;
  return rows.length > 0;
}

export async function insertEducation(
  w: DbTransaction,
  practitionerId: string,
  e: { cvDocumentId: string | null; confidenceBps: number | null; degree: string; institution: string; fieldId: string | null; completedYear: number | null; confirmed: boolean },
): Promise<string> {
  const rows = await sqlOf(w)<{ id: string }[]>`insert into profile.education_entries
      (practitioner_id, cv_document_id, source, parse_confidence_bps, degree, institution, field_id, completed_year, confirmed_at)
    values (${practitionerId}, ${e.cvDocumentId}, ${e.cvDocumentId ? 'cv_parse' : 'manual'}, ${e.confidenceBps}, ${e.degree}, ${e.institution},
      ${e.fieldId}, ${e.completedYear}, case when ${e.confirmed} then now() end) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function updateEducation(w: DbTransaction, practitionerId: string, id: string, e: { degree: string; institution: string; fieldId: string | null; completedYear: number | null; confirmed: boolean }): Promise<boolean> {
  const rows = await sqlOf(w)`update profile.education_entries set degree = ${e.degree}, institution = ${e.institution}, field_id = ${e.fieldId},
      completed_year = ${e.completedYear}, confirmed_at = case when ${e.confirmed} then coalesce(confirmed_at, now()) else confirmed_at end
    where id = ${id} and practitioner_id = ${practitionerId} and deleted_at is null returning id`;
  return rows.length > 0;
}

export async function confirmAllEntries(w: DbTransaction, practitionerId: string): Promise<void> {
  const sql = sqlOf(w);
  await sql`update profile.experience_entries set confirmed_at = now() where practitioner_id = ${practitionerId} and confirmed_at is null and deleted_at is null`;
  await sql`update profile.education_entries set confirmed_at = now() where practitioner_id = ${practitionerId} and confirmed_at is null and deleted_at is null`;
  await sql`update profile.practitioner_languages set confirmed_at = now() where practitioner_id = ${practitionerId} and confirmed_at is null`;
}

// ---- Languages ----------------------------------------------------------------------------------------------------

export async function listLanguages(tx: DbTransaction, practitionerId: string): Promise<{ id: string; languageCode: string; level: string; source: string; confirmedAt: Date | null }[]> {
  const rows = await sqlOf(tx)`select id, language_code, level, source, confirmed_at from profile.practitioner_languages where practitioner_id = ${practitionerId} order by language_code`;
  return rows.map((r) => ({ id: r['id'] as string, languageCode: r['language_code'] as string, level: r['level'] as string, source: r['source'] as string, confirmedAt: r['confirmed_at'] as Date | null }));
}

export async function upsertLanguage(w: DbTransaction, practitionerId: string, code: string, level: string, source: 'cv_parse' | 'manual', confirmed: boolean): Promise<void> {
  await sqlOf(w)`insert into profile.practitioner_languages (practitioner_id, language_code, level, source, confirmed_at)
    values (${practitionerId}, ${code}, ${level}, ${source}, case when ${confirmed} then now() end)
    on conflict (practitioner_id, language_code) do update set level = excluded.level,
      confirmed_at = case when ${confirmed} then coalesce(profile.practitioner_languages.confirmed_at, now()) else profile.practitioner_languages.confirmed_at end`;
}

export async function languageKnown(tx: DbTransaction, code: string): Promise<boolean> {
  const rows = await sqlOf(tx)`select 1 from platform.languages where code = ${code}`;
  return rows.length > 0;
}

/** Removing a language deletes the row only for a closed practitioner (erasure); otherwise it is replaced. */
export async function deleteLanguagesExcept(w: DbTransaction, practitionerId: string, keep: readonly string[]): Promise<void> {
  // Languages have no soft-delete column; an omitted language is kept unconfirmed rather than deleted (11 §6.2: no
  // owner delete path). [decided in build]
  await sqlOf(w)`update profile.practitioner_languages set confirmed_at = null where practitioner_id = ${practitionerId} and not (language_code = any(${keep as string[]}))`;
}

// ---- Links --------------------------------------------------------------------------------------------------------

export async function listLinks(tx: DbTransaction, practitionerId: string): Promise<{ id: string; kind: string; url: string; visibility: string }[]> {
  const rows = await sqlOf(tx)`select id, kind, url, visibility from profile.professional_links where practitioner_id = ${practitionerId} and removed_at is null order by created_at`;
  return rows.map((r) => ({ id: r['id'] as string, kind: r['kind'] as string, url: r['url'] as string, visibility: r['visibility'] as string }));
}

export async function updateLink(w: DbTransaction, practitionerId: string, id: string, url: string, visibility: string): Promise<boolean> {
  const rows = await sqlOf(w)`update profile.professional_links set url = ${url}, visibility = ${visibility} where id = ${id} and practitioner_id = ${practitionerId} and removed_at is null returning id`;
  return rows.length > 0;
}

export async function removeLink(w: DbTransaction, practitionerId: string, id: string): Promise<boolean> {
  const rows = await sqlOf(w)`update profile.professional_links set removed_at = now() where id = ${id} and practitioner_id = ${practitionerId} and removed_at is null returning id`;
  return rows.length > 0;
}

// ---- Fields of practice -----------------------------------------------------------------------------------------

export interface PractitionerFieldRow {
  readonly id: string;
  readonly fieldId: string;
  readonly isPrimary: boolean;
  readonly yearsInPractice: number | null;
  readonly yearsSource: 'declared' | 'computed';
  readonly isCurrentPractice: boolean;
  readonly practiceSettingCode: string | null;
  readonly confirmedAt: Date | null;
}

export async function listPractitionerFields(tx: DbTransaction, practitionerId: string): Promise<PractitionerFieldRow[]> {
  const rows = await sqlOf(tx)`select id, field_id, is_primary, years_in_practice, years_source, is_current_practice, practice_setting_code, confirmed_at
    from profile.practitioner_fields where practitioner_id = ${practitionerId} and removed_at is null order by is_primary desc, created_at`;
  return rows.map((r) => ({
    id: r['id'] as string,
    fieldId: r['field_id'] as string,
    isPrimary: r['is_primary'] as boolean,
    yearsInPractice: r['years_in_practice'] as number | null,
    yearsSource: r['years_source'] as 'declared' | 'computed',
    isCurrentPractice: r['is_current_practice'] as boolean,
    practiceSettingCode: r['practice_setting_code'] as string | null,
    confirmedAt: r['confirmed_at'] as Date | null,
  }));
}

/** Replaces the field set: removed fields get `removed_at`, the primary flag moves in one statement order. */
export async function replacePractitionerFields(
  w: DbTransaction,
  practitionerId: string,
  fields: readonly { fieldId: string; isPrimary: boolean; yearsInPractice: number | null; yearsSource: 'declared' | 'computed'; isCurrentPractice: boolean; practiceSettingCode: string | null }[],
): Promise<void> {
  const sql = sqlOf(w);
  const keep = fields.map((f) => f.fieldId);
  await sql`update profile.practitioner_fields set removed_at = now(), is_primary = false
     where practitioner_id = ${practitionerId} and removed_at is null and not (field_id = any(${keep}::uuid[]))`;
  await sql`update profile.practitioner_fields set is_primary = false where practitioner_id = ${practitionerId} and removed_at is null`;
  for (const f of fields) {
    const updated = await sql`update profile.practitioner_fields set is_primary = ${f.isPrimary}, years_in_practice = ${f.yearsInPractice},
        years_source = ${f.yearsSource}, is_current_practice = ${f.isCurrentPractice}, practice_setting_code = ${f.practiceSettingCode}, confirmed_at = now()
      where practitioner_id = ${practitionerId} and field_id = ${f.fieldId} and removed_at is null returning id`;
    if (updated.length === 0) {
      await sql`insert into profile.practitioner_fields (practitioner_id, field_id, is_primary, years_in_practice, years_source, is_current_practice, practice_setting_code, confirmed_at)
        values (${practitionerId}, ${f.fieldId}, ${f.isPrimary}, ${f.yearsInPractice}, ${f.yearsSource}, ${f.isCurrentPractice}, ${f.practiceSettingCode}, now())`;
    }
  }
}

// ---- Taxonomy suggestions ---------------------------------------------------------------------------------------

export async function insertSuggestion(w: DbTransaction, practitionerId: string, kind: 'field' | 'credential_type', text: string): Promise<string> {
  const rows = await sqlOf(w)<{ id: string }[]>`insert into profile.taxonomy_suggestions (practitioner_id, kind, text) values (${practitionerId}, ${kind}, ${text}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function resolveSuggestion(w: DbTransaction, id: string, status: 'accepted' | 'merged' | 'declined', fieldId: string | null, versionNo: number | null, by: string): Promise<{ practitionerId: string } | null> {
  const rows = await sqlOf(w)<{ practitioner_id: string }[]>`update profile.taxonomy_suggestions set status = ${status}, resolved_field_id = ${fieldId},
      resolved_in_version = ${versionNo}, resolved_by = ${by}, resolved_at = now() where id = ${id} and status = 'open' returning practitioner_id`;
  return rows[0] ? { practitionerId: rows[0].practitioner_id } : null;
}

export async function listOpenSuggestions(tx: DbTransaction, limit: number): Promise<{ id: string; kind: string; text: string; createdAt: Date }[]> {
  const rows = await sqlOf(tx)`select id, kind, text, created_at from profile.taxonomy_suggestions where status = 'open' order by created_at limit ${limit}`;
  return rows.map((r) => ({ id: r['id'] as string, kind: r['kind'] as string, text: r['text'] as string, createdAt: r['created_at'] as Date }));
}
