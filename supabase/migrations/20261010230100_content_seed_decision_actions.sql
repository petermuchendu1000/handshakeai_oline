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
-- (`legal_approver`) and the approver of record from the pull request.
-- [decided in build] No decision family is added for benchmarks: 23 §5.1 gives `PublishBenchmark` and
-- `RetractBenchmarkVersion` no Decision Record, and a research number is not one of 00 §12.1's consequential
-- subjects (access, money, level, record, terms, notice, a Standard, a rate, a Ledger figure, staff permissions).
-- The two-person rule of 23 §3.6 is enforced in the commands and recorded in the audit trail instead.

insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, default_commitments, allowed_actor_kinds) values
  ('TERMS-CHANGE/withdraw', 'content', '{TERMS-CHANGE}', false, false, false, false, false, false, '{C19}', '{staff}')
on conflict (action) do update set
  owning_module = excluded.owning_module, allowed_families = excluded.allowed_families, is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10, is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification, requires_snapshot = excluded.requires_snapshot,
  default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;

insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description,
                                   required_evidence_types, min_evidence_count, excluded_sole_evidence_sources,
                                   standalone_banned, default_commitments)
select v.id, c.family, c.code, 'standing.reason.' || c.family || '.' || c.code, c.description,
       '{}'::text[], 0, '{}'::text[], false, c.commitments
  from standing.reason_code_versions v
  cross join (values
    ('TERMS-CHANGE', 'material_change',    'A material change to practitioner-facing terms, published with the notice period (C19, S-13).', '{C19,C3}'::text[]),
    ('TERMS-CHANGE', 'legal_requirement',  'A change required by law, a court order or a regulator (23 §10.2).',                             '{C19}'),
    ('TERMS-CHANGE', 'clarification',      'Wording made clearer with no change in meaning (non-material, with the reason stated).',         '{C19}')
  ) as c(family, code, description, commitments)
 where v.version_no = 1 and v.status = 'draft'
on conflict (reason_code_version_id, family, code) do nothing;
