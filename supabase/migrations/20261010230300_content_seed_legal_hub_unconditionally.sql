-- module: content
-- class: forward-fix
-- forward-fix: 20261010230000 is applied and is never edited; this migration corrects it. Reference rows are
-- insert-or-update by natural key and never deleted.
--
-- Bug (B5), found by the end-to-end slice seeder. 20261010230000 seeded content.legal_documents only when a
-- `legal_approver` staff member already existed, to fill the NOT NULL `owner_staff_id`. On a fresh
-- `supabase db reset` no staff exist yet — staff are created later, by seeds or by 10's access flow — so the
-- block returned early and seeded NOTHING. Every legal route was then missing, `PublishLegalDocumentVersion`
-- answered `CONTENT.NOT_FOUND`, and with it went C19: S-15 and the agreement version in force beside the apply
-- form had no registry row to resolve. The seeder worked around it by inserting the row itself.
--
-- The fix, and why it is the data model rather than the seed. A legal document's identity is its key, its route,
-- its audience and its hub group — facts about the document, true before anyone is assigned to it. The owner is a
-- REVIEW ASSIGNMENT ("who in Legal looks after this"), which is unknown on a clean database and is not an
-- integrity constraint on the row. Making it NOT NULL forced the registry to depend on staff data that cannot
-- exist yet, which is the chicken-and-egg. It becomes nullable here and the rows seed unconditionally; null reads
-- as "not assigned yet", which is the honest state.
--
-- Nothing weakens: accountability for a legal VERSION is `legal_document_versions.approved_by_staff_id`, which
-- stays NOT NULL and is the person who actually approved the text (23 §2.2, §3.3; C19). The document-level owner
-- is only the standing review assignment.

alter table content.legal_documents alter column owner_staff_id drop not null;

comment on column content.legal_documents.owner_staff_id is
  'iam.staff_members.id of the Legal owner who looks after this document (23 §2.2). Null until one is assigned: the registry row exists from the first migration, before any staff member does. Accountability for a published version is legal_document_versions.approved_by_staff_id, which is never null.';

-- The legal hub (23 §9: S-13 to S-21, M-11, M-12), seeded unconditionally. Routes match the pages the app serves.
insert into content.legal_documents (key, page_id, route, audience, hub_group) values
  ('terms',                  'S-13', '/legal/terms',                  'everyone',      'everyone'),
  ('privacy',                'S-14', '/legal/privacy',                'everyone',      'everyone'),
  ('privacy_practitioners',  'S-14', '/legal/privacy/practitioners',  'practitioners', 'practitioners'),
  ('privacy_requests_form',  'S-14', '/legal/privacy/requests',       'everyone',      'everyone'),
  ('practitioner_agreement', 'S-15', '/legal/practitioner-agreement', 'practitioners', 'practitioners'),
  ('client_terms',           'S-16', '/legal/client-terms',           'labs',          'labs'),
  ('dpa',                    'S-16', '/legal/dpa',                    'labs',          'labs'),
  ('cookies',                'S-17', '/legal/cookies',                'everyone',      'everyone'),
  ('subprocessors',          'S-18', '/legal/subprocessors',          'everyone',      'security'),
  ('accessibility',          'S-19', '/legal/accessibility',          'everyone',      'everyone'),
  ('referral_terms',         'S-20', '/legal/referral-terms',         'practitioners', 'practitioners'),
  ('responsible_disclosure', 'S-21', '/security/disclosure',          'everyone',      'security'),
  ('work_log_policy',        'M-11', '/work-log-policy',              'practitioners', 'practitioners')
on conflict (key) do update
  set page_id = excluded.page_id, route = excluded.route, audience = excluded.audience, hub_group = excluded.hub_group;

select platform.apply_schema_ownership('content');
