-- module: standing
-- class: reference
-- forward-fix: reference rows are insert-or-ignore by natural key; a correction is a later reference migration or a new taxonomy version.
--
-- Module 18 build, part 3: reason codes Standing's own commands record their Decision Records under, added to the
-- DRAFT taxonomy version 1 (18 §3.7; nothing is published here: publishing stays a two-person staff decision after
-- Legal writes the practitioner wording, 35 R-112). Names follow the documents where they name the reason
-- (35 R-113 `practitioner_agreed_extension`); the others are [decided in build] and flagged for Legal and T&S in the
-- version's change summary:
--   CLOCK/practitioner_agreed_extension   AgreeAppealExtension's DR CLOCK/extend (35 R-113)
--   REVIEW/withdrawn_in_favour            WithdrawAccountReview's DR REVIEW/withdraw (18 §3.1)
--   REVIEW/information_confirmed          CloseInformationRequest's DR (18 §3.1, outcome information_confirmed)
--   REVIEW/remedy_already_fulfilled       MarkRemedyNotApplicable's DR (18 §3.5)
--   REASON-CODES/taxonomy_version         PublishReasonCodeVersion's DR (18 §3.7)
insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description, default_commitments)
select v.id, c.family, c.code, c.label_key, c.description, c.commitments
  from standing.reason_code_versions v
  cross join (values
    ('CLOCK',        'practitioner_agreed_extension', 'standing.reason.CLOCK.practitioner_agreed_extension', 'The practitioner agreed to extend the review deadline (35 R-113).', '{C4}'::text[]),
    ('REVIEW',       'withdrawn_in_favour',           'standing.reason.REVIEW.withdrawn_in_favour',          'The origin team withdrew the account review in the practitioner''s favour.', '{C4}'),
    ('REVIEW',       'information_confirmed',         'standing.reason.REVIEW.information_confirmed',        'The requested information was confirmed; the request is closed.', '{C4}'),
    ('REVIEW',       'remedy_already_fulfilled',      null,                                                  'The remedy''s target was already in the remedied state through another path.', '{C4}'),
    ('REASON-CODES', 'taxonomy_version',              null,                                                  'Publication of a reason-code taxonomy version.', '{C4}')
  ) as c(family, code, label_key, description, commitments)
 where v.version_no = 1 and v.status = 'draft'
on conflict (reason_code_version_id, family, code) do nothing;

update standing.reason_code_versions
   set change_summary = left(change_summary || ' Module 18 build added CLOCK/practitioner_agreed_extension (35 R-113) and, decided in build for Legal and T&S review: REVIEW/withdrawn_in_favour, REVIEW/information_confirmed, REVIEW/remedy_already_fulfilled, REASON-CODES/taxonomy_version.', 2000)
 where version_no = 1 and status = 'draft' and change_summary not like '%Module 18 build added%';
