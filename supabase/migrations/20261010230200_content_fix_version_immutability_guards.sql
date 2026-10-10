-- module: content
-- class: forward-fix
-- forward-fix: this IS the forward fix 20261008730000 anticipated ("a faulty guard is replaced with `create or
-- replace` in a later content migration"). No data is touched.
--
-- Bug found by 23's module build (content.revocation_retires_content, CNT-6): `content.document_versions_immutable`
-- compares `to_jsonb(new) - 'status'` with `to_jsonb(old) - 'status'` in a BEFORE UPDATE trigger, but
-- `content.document_versions.search_tsv` is a STORED GENERATED column, and Postgres computes generated columns
-- AFTER before-row triggers: inside the trigger `new.search_tsv` is null while `old.search_tsv` holds the stored
-- value. Every update therefore looked like a change to another column and raised
-- `CONTENT.VERSION_IMMUTABLE`, so no document version could ever move to `superseded` or `withdrawn` — which is
-- what `PublishDocument` does for the previous version and what `RevokeConsent` must do to stop serving a story
-- the moment its consent is withdrawn (23 §3.2, §4.6).
--
-- The fix keeps the invariant exactly as 23 §2.2 states it ("rows are created already immutable; only `status` may
-- change") and simply excludes the generated column from the comparison. The same mistake is not present in the
-- other guards of that migration: `content.consents`, `content.legal_document_versions`,
-- `content.benchmark_versions` and `content.diligence_documents` have no generated columns.

create or replace function content.document_versions_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  -- `search_tsv` is generated and therefore null in a BEFORE trigger; comparing it would make every update fail.
  v_ignored constant text[] := array['status', 'search_tsv'];
begin
  if tg_op = 'DELETE' then
    raise exception 'CONTENT.VERSION_IMMUTABLE: document versions are never deleted' using errcode = 'restrict_violation';
  end if;
  if (pg_catalog.to_jsonb(new) - v_ignored) is distinct from (pg_catalog.to_jsonb(old) - v_ignored)
     or not (new.status = old.status
             or (old.status = 'published' and new.status in ('superseded','withdrawn'))
             or (old.status = 'superseded' and new.status = 'withdrawn')) then
    raise exception 'CONTENT.VERSION_IMMUTABLE: only status moves (% -> %)', old.status, new.status using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

comment on function content.document_versions_immutable() is
  'CNT-3 companion for document versions (23 §2.2, §3.2): a version is created immutable and only its status moves (published -> superseded | withdrawn, superseded -> withdrawn). The generated search_tsv is excluded from the comparison because a BEFORE trigger sees it as null.';

select platform.apply_schema_ownership('content');

revoke all on function content.document_versions_immutable() from public;
