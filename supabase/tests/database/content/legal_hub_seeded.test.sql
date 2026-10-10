-- The legal hub exists on a clean database (23 §2.2, §9; C19).
-- Regression test for B5: the original seed (20261010230000) only ran when a `legal_approver` staff member already
-- existed, which is never true on a fresh `supabase db reset`, so every legal route was missing and
-- PublishLegalDocumentVersion answered CONTENT.NOT_FOUND. These rows must be present with no staff data at all.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(8);

select is(
  (select count(*)::int from content.legal_documents), 13,
  'content.legal_hub_seeded: all 13 legal documents exist on a clean database (23 §2.2 key check list)');

-- The chicken-and-egg itself: the rows do not depend on staff data, which cannot exist when they are created.
select is(
  (select count(*)::int from content.legal_documents d
    where d.owner_staff_id is not null
      and not exists (select 1 from iam.staff_members s where s.id = d.owner_staff_id)),
  0, 'content.legal_hub_seeded: an assigned owner is always a real staff member');

select ok(
  (select bool_and(owner_staff_id is null) from content.legal_documents),
  'content.legal_hub_seeded: owners are unassigned until Legal takes a document, which is the honest state');

-- The pages C19 depends on resolve: S-15 (the agreement) and M-11 (the work log policy).
select is(
  (select route from content.legal_documents where key = 'practitioner_agreement'), '/legal/practitioner-agreement',
  'content.legal_hub_seeded: the practitioner agreement resolves (C19, S-15 and the apply form)');
select is(
  (select route from content.legal_documents where key = 'work_log_policy'), '/work-log-policy',
  'content.legal_hub_seeded: the work log policy resolves (M-11, C9)');

select is(
  (select count(distinct route)::int from content.legal_documents), 13,
  'content.legal_hub_seeded: every legal document has its own route');

-- Accountability did not move: a VERSION still names the person who approved it.
select is(
  (select is_nullable from information_schema.columns
    where table_schema = 'content' and table_name = 'legal_document_versions' and column_name = 'approved_by_staff_id'),
  'NO', 'content.legal_versions_immutable: a published version still names its approver (C19)');

select is(
  (select is_nullable from information_schema.columns
    where table_schema = 'content' and table_name = 'legal_documents' and column_name = 'owner_staff_id'),
  'YES', 'content.legal_hub_seeded: the document-level owner is a review assignment, not an integrity constraint');

select * from finish();
rollback;
