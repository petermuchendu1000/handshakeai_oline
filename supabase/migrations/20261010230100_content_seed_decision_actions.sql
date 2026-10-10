-- module: content
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted; a later reference migration
-- corrects a row.
--
-- Module 23 build: the consequential content actions in 18's action catalogue and the TERMS-CHANGE reason codes
-- (23 §11 Q-CNT-3, resolved by 35 R-112: the family is seeded, "each later module seeds its own actions in its own
-- reference migration"). The M2 seed (20261008200200) holds the family and `TERMS-CHANGE/publish`; this file adds
-- `TERMS-CHANGE/withdraw` (23 §5.1 WithdrawLegalDocumentVersion, "DR TERMS-CHANGE/withdraw reversal if one was
-- recorded") and the three codes Q-CNT-3 names.
--
-- [decided in build] `TERMS-CHANGE/publish` is not marked `requires_second_approver`: 23 §5.1 names one actor
-- (`legal_approver`) and the approver of record from the pull request; the two-person rule applies to benchmarks
-- (`BENCHMARK/publish`, `BENCHMARK/retract`), where 23 §3.6 states it in words ("a second data_owner … different
-- from the author", "two people").

insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, default_commitments, allowed_actor_kinds) values
  ('TERMS-CHANGE/withdraw', 'content', '{TERMS-CHANGE}', false, false, false, false, false, false, '{C19}',     '{staff}'),
  ('BENCHMARK/publish',     'content', '{BENCHMARK}',    false, false, false, true,  false, false, '{C6,C16}',  '{staff}'),
  ('BENCHMARK/retract',     'content', '{BENCHMARK}',    false, false, false, true,  false, false, '{C6,C22}',  '{staff}')
on conflict (action) do update set
  owning_module = excluded.owning_module, allowed_families = excluded.allowed_families, is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10, is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification, requires_snapshot = excluded.requires_snapshot,
  default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;

insert into standing.reason_code_families (code, staff_label, practitioner_label_key, owner_module, requires_evidence)
values ('BENCHMARK', 'Benchmark publication and retraction', null, 'content', false)
on conflict (code) do update set staff_label = excluded.staff_label, owner_module = excluded.owner_module;

insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description,
                                   required_evidence_types, min_evidence_count, excluded_sole_evidence_sources,
                                   standalone_banned, default_commitments)
select v.id, c.family, c.code, 'standing.reason.' || c.family || '.' || c.code, c.description,
       '{}'::text[], 0, '{}'::text[], false, c.commitments
  from standing.reason_code_versions v
  cross join (values
    ('TERMS-CHANGE', 'material_change',    'A material change to practitioner-facing terms, published with the notice period (C19, S-13).', '{C19,C3}'::text[]),
    ('TERMS-CHANGE', 'legal_requirement',  'A change required by law, a court order or a regulator (23 §10.2).',                             '{C19}'),
    ('TERMS-CHANGE', 'clarification',      'Wording made clearer with no change in meaning (non-material, with the reason stated).',         '{C19}'),
    ('BENCHMARK',    'first_publication',  'First publication of a benchmark version with its method article (23 §3.6).',                    '{C6,C16}'),
    ('BENCHMARK',    'new_version',        'A new version of a published benchmark; the previous version stays viewable.',                    '{C6}'),
    ('BENCHMARK',    'retraction',         'A published benchmark version was retracted with a note; the rows stay visible, struck.',         '{C6,C22}')
  ) as c(family, code, description, commitments)
 where v.version_no = 1 and v.status = 'draft'
on conflict (reason_code_version_id, family, code) do nothing;
