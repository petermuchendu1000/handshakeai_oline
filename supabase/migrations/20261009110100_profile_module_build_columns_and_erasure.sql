-- module: profile
-- class: expand
-- forward-fix: columns are only added (nullable or with a default); a faulty policy is replaced in a later profile migration.
--
-- 11 module build (M4): three columns the commands need and the delete paths of the registered eraser (35 R-123).
--   * cv_documents.parse_attempts: RetryCvParse counts attempts against `profile.cv_parse_max_retries` (11 §5.1).
--   * credentials.practitioner_note: the one-line explanation a practitioner gives when resolving a name mismatch (E-03
--     "confirm with a one-line explanation"), read by the verification desk (A-04); pii:indirect, erased with the account.
--   * taxonomy_versions.changes: the change set of a draft version (add, rename, retire), applied by
--     PublishTaxonomyVersion (11 §3.7); immutable once published (existing guard).
-- [decided in build: 11 §2.2 names the behaviour, not the columns. Reported.]
--   * work_authorisations.eligibility_rule_version may be 0 (no rule in force for an unlisted country).
--
-- Erasure (11 §4.8, 35 R-123): the career rows of a CLOSED practitioner are deleted by writer_profile inside
-- ErasePractitionerPii; no other delete path exists (the policies require the practitioner to be closed).

alter table profile.cv_documents add column parse_attempts int not null default 0;
alter table profile.cv_documents add constraint ck_cv_documents__parse_attempts check (parse_attempts >= 0);
comment on column profile.cv_documents.parse_attempts is 'internal';

alter table profile.credentials add column practitioner_note text;
alter table profile.credentials add constraint ck_credentials__practitioner_note check (char_length(practitioner_note) <= 280);
comment on column profile.credentials.practitioner_note is 'pii:indirect';
grant select (practitioner_note) on profile.credentials to authenticated;

alter table profile.taxonomy_versions add column changes jsonb not null default '[]'::jsonb;
alter table profile.taxonomy_versions add constraint ck_taxonomy_versions__changes check (jsonb_typeof(changes) = 'array');
comment on column profile.taxonomy_versions.changes is 'public';

-- An unlisted country has no eligibility rule version (vetting.CheckEligibility returns `versionNo: null`): 0 records
-- "no rule in force" instead of refusing the declaration (11 §4.6 item 2: an ineligible declaration is recorded).
alter table profile.work_authorisations drop constraint ck_work_authorisations__eligibility_rule_version;
alter table profile.work_authorisations add constraint ck_work_authorisations__eligibility_rule_version check (eligibility_rule_version >= 0);

do $erase$
declare
  v_table text;
begin
  foreach v_table in array array['experience_entries','education_entries','practitioner_languages','professional_links',
                                 'taxonomy_suggestions'] loop
    execute format(
      'create policy %I on profile.%I for delete to writer_profile using (exists (select 1 from profile.practitioners p where p.id = practitioner_id and p.status = %L))',
      v_table || '__delete__writer_erasure', v_table, 'closed');
    execute format('grant delete on profile.%I to writer_profile', v_table);
  end loop;
end
$erase$;

select platform.apply_schema_ownership('profile');
