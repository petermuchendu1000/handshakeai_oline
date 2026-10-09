-- module: pay
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted; a later reference migration corrects a row.
--
-- Module 17 build, part 2: the consequential pay actions in 18's action catalogue. 35 R-112 and the M2 seed
-- (20261008200200) say "each later module seeds its own actions in its own reference migration": families and
-- actions are data. The M2 seed holds RATE/publish, PAY-RUN/approve, PAY-HOLD/forfeit and PAY-ADJ/journal_correction;
-- this file adds the rest of 17 §5.1's DRs. The reason codes the new actions need are added to the reason-code
-- taxonomy v1 only while it is still a draft (18 §3.7: publishing it stays a two-person act after Legal writes the
-- practitioner wording); labels are i18n keys, no wording is invented. [decided in build] code names where 17 names
-- the action but no code (PAY-RUN, RATE, SIGN, CLOCK, TERMS-CHANGE and the PAY-HOLD release causes).

insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, default_commitments, allowed_actor_kinds) values
  ('PAY-HOLD/propose',          'pay', '{PAY-HOLD}',            false, false, true,  false, false, false, '{C5}',  '{staff,system}'),
  ('PAY-HOLD/approve',          'pay', '{PAY-HOLD}',            false, false, true,  true,  false, false, '{C5}',  '{staff}'),
  ('PAY-HOLD/reject',           'pay', '{PAY-HOLD}',            false, false, false, false, false, false, '{C5}',  '{staff}'),
  ('PAY-HOLD/release',          'pay', '{PAY-HOLD}',            false, false, false, false, false, false, '{C5}',  '{staff,system}'),
  ('PAY-HOLD/renew',            'pay', '{PAY-HOLD}',            false, false, true,  false, false, false, '{C5}',  '{staff}'),
  ('PAY-ADJ/credit',            'pay', '{PAY-ADJ}',             false, false, false, false, false, false, '{C5}',  '{staff,system}'),
  ('PAY-ADJ/debit',             'pay', '{PAY-ADJ,FRAUD}',       false, false, true,  true,  false, false, '{C5}',  '{staff}'),
  ('PAY-ADJ/supersede',         'pay', '{PAY-ADJ}',             false, false, false, false, false, false, '{C1,C5}', '{staff,system}'),
  ('PAY-ADJ/dispute_outcome',   'pay', '{PAY-ADJ}',             false, false, false, false, false, false, '{C5}',  '{staff,system}'),
  ('PAY-ADJ/period_close',      'pay', '{PAY-ADJ}',             false, false, false, false, false, false, '{C6}',  '{staff}'),
  ('PAY-ADJ/restore',           'pay', '{PAY-ADJ}',             false, false, false, false, false, false, '{C5}',  '{system}'),
  ('PAY-RUN/exception',         'pay', '{PAY-RUN}',             false, false, false, false, false, false, '{C5}',  '{staff}'),
  ('PAY-RUN/late_classify',     'pay', '{PAY-RUN}',             false, false, false, false, false, false, '{C5}',  '{staff}'),
  ('PAY-RUN/manual_balance',    'pay', '{PAY-RUN}',             false, false, false, false, false, false, '{C5}',  '{staff}'),
  ('RATE/rail_change',          'pay', '{RATE,TERMS-CHANGE}',   false, false, false, true,  false, false, '{C20}', '{staff}'),
  ('SIGN/tax_form',             'pay', '{SIGN}',                false, false, false, false, false, false, '{C15}', '{practitioner}'),
  ('CLOCK/pay_dispute_pause',   'pay', '{CLOCK}',               false, false, false, false, false, false, '{C5}',  '{staff}')
on conflict (action) do update set
  owning_module = excluded.owning_module, allowed_families = excluded.allowed_families, is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10, is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification, requires_snapshot = excluded.requires_snapshot,
  default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;

insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description,
                                   required_evidence_types, min_evidence_count, excluded_sole_evidence_sources,
                                   standalone_banned, default_commitments)
select v.id, c.family, c.code, 'standing.reason.' || c.family || '.' || c.code, c.description, '{}'::text[], 0, '{}'::text[], false, c.commitments
  from standing.reason_code_versions v
  cross join (values
    ('PAY-HOLD', 'basis_closed',          'The basis of the hold closed without a fraud finding (X4).',            '{C5}'::text[]),
    ('PAY-HOLD', 'staff_release',         'Released by finance.',                                                  '{C5}'),
    ('PAY-HOLD', 'unnotified',            'No account review opened within the unnotified-hold limit (35 R-095).', '{C5}'),
    ('PAY-HOLD', 'review_sla_breached',   'The hold review clock breached and the hold was not renewed (35 R-106).', '{C5}'),
    ('PAY-HOLD', 'renewed_new_evidence',  'Renewed once with new evidence (35 R-106).',                            '{C5}'),
    ('PAY-HOLD', 'proposal_rejected',     'The proposed hold was rejected by the second person.',                  '{C5}'),
    ('PAY-ADJ',  'time_correction',       'A practitioner time correction changed the line (17 §4.11).',           '{C1,C5}'),
    ('PAY-ADJ',  'staff_correction',      'A staff correction that does not lower the amount (guard S).',          '{C5}'),
    ('PAY-ADJ',  'notice_change',         'An ending notice amendment or withdrawal changed a wind-down line.',     '{C2}'),
    ('PAY-ADJ',  'journal_correction',    'A misposted journal entry was reversed (17 §4.11).',                    '{C5}'),
    ('PAY-ADJ',  'period_close',          'Monthly accounting period close (17 §3.13).',                           '{C6}'),
    ('PAY-ADJ',  'fraud_finding_reversed','A fraud finding was reversed; forfeited pay is restored (35 R-067).',   '{C5}'),
    ('PAY-RUN',  'scheduled_run',         'Approval of a scheduled pay run.',                                      '{C5}'),
    ('PAY-RUN',  'ad_hoc_run',            'Approval of an ad-hoc pay run (release, retry, closure, late remediation).', '{C5}'),
    ('PAY-RUN',  'exception_paid',        'A run exception was reviewed and paid.',                                '{C5}'),
    ('PAY-RUN',  'exception_held',        'A run exception was sent for review as a staff pay query.',             '{C5}'),
    ('PAY-RUN',  'late_not_compensable',  'Late pay caused by wrong practitioner details or a fraud hold with a finding.', '{C5}'),
    ('PAY-RUN',  'late_reclassified',     'A not-compensable classification reversed after a query or appeal.',    '{C5}'),
    ('PAY-RUN',  'manual_balance',        'Provider balance recorded by finance with evidence (17 §4.3 item 6).',  '{C5}'),
    ('RATE',     'method_version',        'Publication of a pay method version (C17).',                            '{C17,C18}'),
    ('RATE',     'rail_change',           'A change to a payout rail for a country (C20).',                        '{C20}'),
    ('TERMS-CHANGE', 'pay_rail_change',   'A payout rail change that needs a 30-day notice (E-33).',               '{C20}'),
    ('SIGN',     'tax_form_signature',    'Typed signature over a tax form document hash.',                        '{C15}'),
    ('CLOCK',    'waiting_for_practitioner', 'Clock paused while finance waits for the practitioner''s information.', '{C5}')
  ) as c(family, code, description, commitments)
 where v.version_no = 1 and v.status = 'draft'
on conflict (reason_code_version_id, family, code) do nothing;
