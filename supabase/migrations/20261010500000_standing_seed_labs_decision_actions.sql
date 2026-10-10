-- module: standing
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted; a later reference migration corrects a row.
--
-- Forward fix for an integration defect: module 13 (labs) records Decision Records for actions that 18's catalogue
-- never had, so every consequential labs command failed with `STANDING.UNKNOWN_ACTION`. The STD-CHANGE *family* was
-- seeded in `20261008200200_standing_seed_reason_codes_and_actions.sql`, but 13 never added its own actions, which
-- 35 R-112 makes each module's job ("each later module seeds its own actions in its own reference migration").
-- Labs is the side that is right: 13 §5.1 names every one of these actions verbatim, so standing seeds them rather
-- than labs being repointed at another action.
--
-- Actions and their documents:
--   STD-CHANGE/<change_type>        13 §5.1 `labs.PublishStandardRelease` ("DR (STD-CHANGE/<change_type>, C3, C1
--                                   when retraining)"); one row per `CHANGE_TYPES` member in
--                                   `modules/labs/src/domain/enums.ts` (initial, clarification, criterion_change,
--                                   threshold_change, scope_change, safety_urgent), because the command builds the
--                                   action from the change type.
--   STD-CHANGE/withdraw            13 §5.1 `labs.WithdrawStandardRelease` ("DR reversing the publish DR").
--   STD-CHANGE/workflow_change     13 §3.9, §5.1 `labs.SaveWorkflowVersion` (C10, C1).
--   ENG-TERMS/client_pause         13 §3.6, §5.1 `labs.PauseProject` (C2; a lab member may be the actor).
--   ENG-TERMS/client_resume        13 §3.6, §5.1 `labs.ResumeProject` (C2).
--   ENG-TERMS/rate_increase        13 §5.1 `labs.RaiseEngagementRate` (two-person with finance_approver, C3).
--   ENG-TERMS/notice               13 §5.1 `labs.IssueEngagementNotice` (C2; `staffing_contact`/`general` carry no DR).
--   ENG-TERMS/withdraw_notice      13 §5.1 `labs.WithdrawEngagementNotice` ("DR reversing the notice DR").
--   ENG-END/project_wind_down      13 §5.1 `labs.AdvanceProjectPhase` → `winding_down` (C2); family added by 35 R-112.
--   ENG-END/project_complete       13 §5.1 `labs.AdvanceProjectPhase` → `complete` (C2).
--   BILLING/manual_line            13 §5.1 `labs.AddBillingMilestone` (a line that differs from the SOW fixed fee).
--   CLOCK/pause                    13 §5.1 `labs.ReturnScopeForChanges` ("PauseClock(SLA-SOW-DRAFT, waiting_on_lab)
--                                   with its DR CLOCK/pause") — the document names this one `CLOCK/pause`, unlike
--                                   12's `CLOCK/application_pause`, so the name follows the document.
--
-- [decided in build] the flag columns are not tabulated per action in 13, so they follow the rules 18 §2.2 states and
-- the guards 13 already enforces in code:
--   * `requires_second_approver` is true only where 13 names two people AND the labs command always has a second
--     approver to pass: rate_increase (finance_approver), the five grace-bearing change types and `withdraw`.
--     `STD-CHANGE/initial` is false because 13 §5.1 exempts an initial release while no placement or offer exists,
--     and `labs.releaseProblems` enforces the two-person rule in every other case before the DR is recorded.
--   * `is_adverse`/`is_c4` are false throughout: none of these decisions restricts a practitioner's standing or
--     access, and `is_c4` would demand evidence and a review route (18 §4.1 step 2) that 13 does not give.
--   * `is_c10` is false even for `workflow_change`: `is_c10` makes the kernel demand a `challenge`/`appeal` review
--     route on the DR itself, and 13's workflow decisions carry none. The C10 commitment stays in
--     `default_commitments`, which is what 13 §5.1 names.
--   * `requires_snapshot` is false throughout: 18's snapshot is a rendered practitioner message on the DR, while
--     13 notifies practitioners through `labs.engagement_notices` (13 §3.15) in the same transaction. The seeded
--     practitioner-facing `TERMS-CHANGE/publish` is false for the same reason.
--   * `min_reasoning_chars` is 10, the floor every labs command already enforces on its `reasoning` input, so the
--     database never refuses reasoning a command accepted (the catalogue default of 40 would).
--   * `requires_field_qualification` is false throughout (13 names no field-qualified decider for these).
--   * `allowed_actor_kinds` includes `lab_member` only for pause/resume, which 13 §5.1 lets a lab member take.
--   * `default_commitments` are the commitments 13 names for each command.

insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, min_reasoning_chars, default_commitments, allowed_actor_kinds) values
  ('STD-CHANGE/initial',          'labs', '{STD-CHANGE}', false, false, false, false, false, false, 10, '{C3}',     '{staff}'),
  ('STD-CHANGE/clarification',    'labs', '{STD-CHANGE}', false, false, false, true,  false, false, 10, '{C3}',     '{staff}'),
  ('STD-CHANGE/criterion_change', 'labs', '{STD-CHANGE}', false, false, false, true,  false, false, 10, '{C3}',     '{staff}'),
  ('STD-CHANGE/threshold_change', 'labs', '{STD-CHANGE}', false, false, false, true,  false, false, 10, '{C3}',     '{staff}'),
  ('STD-CHANGE/scope_change',     'labs', '{STD-CHANGE}', false, false, false, true,  false, false, 10, '{C3}',     '{staff}'),
  ('STD-CHANGE/safety_urgent',    'labs', '{STD-CHANGE}', false, false, false, true,  false, false, 10, '{C3}',     '{staff}'),
  ('STD-CHANGE/withdraw',         'labs', '{STD-CHANGE}', false, false, false, true,  false, false, 10, '{C3}',     '{staff}'),
  ('STD-CHANGE/workflow_change',  'labs', '{STD-CHANGE}', false, false, false, false, false, false, 10, '{C10,C1}', '{staff,system}'),
  ('ENG-TERMS/client_pause',      'labs', '{ENG-TERMS}',  false, false, false, false, false, false, 10, '{C2}',     '{staff,lab_member}'),
  ('ENG-TERMS/client_resume',     'labs', '{ENG-TERMS}',  false, false, false, false, false, false, 10, '{C2}',     '{staff,lab_member}'),
  ('ENG-TERMS/rate_increase',     'labs', '{ENG-TERMS}',  false, false, false, true,  false, false, 10, '{C3}',     '{staff}'),
  ('ENG-TERMS/notice',            'labs', '{ENG-TERMS}',  false, false, false, false, false, false, 10, '{C2}',     '{staff}'),
  ('ENG-TERMS/withdraw_notice',   'labs', '{ENG-TERMS}',  false, false, false, false, false, false, 10, '{C2}',     '{staff}'),
  ('ENG-END/project_wind_down',   'labs', '{ENG-END}',    false, false, false, false, false, false, 10, '{C2}',     '{staff}'),
  ('ENG-END/project_complete',    'labs', '{ENG-END}',    false, false, false, false, false, false, 10, '{C2}',     '{staff}'),
  ('BILLING/manual_line',         'labs', '{BILLING}',    false, false, false, false, false, false, 10, '{}',       '{staff}'),
  ('CLOCK/pause',                 'labs', '{CLOCK}',      false, false, false, false, false, false, 10, '{C2}',     '{staff}')
on conflict (action) do update set
  owning_module = excluded.owning_module, allowed_families = excluded.allowed_families, is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10, is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification, requires_snapshot = excluded.requires_snapshot,
  min_reasoning_chars = excluded.min_reasoning_chars,
  default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;

-- The reason codes those actions record under, added to taxonomy v1 while it is still a draft. 13 §11 Q-5 names the
-- set verbatim: "STD-CHANGE (per change type, withdraw, workflow_change), ENG-TERMS (client_pause, client_resume,
-- rate_increase, notice), BILLING/manual_line; ENG-END gains project_wind_down, project_complete" — plus the codes
-- the labs commands pass that the question does not spell out: the five `PAUSE_REASONS` a `client_pause` carries,
-- the two issuable notice types, `withdraw_notice`, and `CLOCK/waiting_on_lab` (13 §5.1 ReturnScopeForChanges).
-- Labels are i18n keys; no practitioner wording is invented here (18 §3.7).
insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description,
                                   required_evidence_types, min_evidence_count, excluded_sole_evidence_sources,
                                   standalone_banned, default_commitments)
-- `practitioner_label_key` is set only where the family itself has one (a decision of that family reaches a
-- practitioner); `BILLING` is staff-only in `standing.reason_code_families`, so its code carries no label key.
select v.id, c.family, c.code,
       case when f.practitioner_label_key is null then null else 'standing.reason.' || c.family || '.' || c.code end,
       c.description, '{}'::text[], 0, '{}'::text[], false, c.commitments
  from standing.reason_code_versions v
  cross join (values
    -- STD-CHANGE: one code per change type (the command passes the change type as the reason code), plus withdraw
    -- and workflow_change.
    ('STD-CHANGE', 'initial',            'First release of a Standard version.',                                              '{C3}'::text[]),
    ('STD-CHANGE', 'clarification',      'Wording clarified; the rule itself does not change.',                                '{C3}'),
    ('STD-CHANGE', 'criterion_change',   'A judging criterion changed.',                                                       '{C3}'),
    ('STD-CHANGE', 'threshold_change',   'A threshold or score band changed.',                                                 '{C3}'),
    ('STD-CHANGE', 'scope_change',       'The scope of the Standard changed.',                                                 '{C3}'),
    ('STD-CHANGE', 'safety_urgent',      'Urgent safety change; grace may be zero and Legal approves (13 §4.6).',             '{C3}'),
    ('STD-CHANGE', 'withdraw',           'A published release was withdrawn before it took effect.',                          '{C3}'),
    ('STD-CHANGE', 'workflow_change',    'A review workflow version changed sample rate, rework cap or blind-first.',          '{C10,C1}'),
    -- ENG-TERMS: the pause reasons (13 enum PAUSE_REASONS), resume, rate increase, the issuable notice types and
    -- the withdrawal of a notice.
    ('ENG-TERMS',  'client_request',     'The client asked for the project to be paused.',                                     '{C2}'),
    ('ENG-TERMS',  'budget_review',      'The client paused the project for a budget review.',                                 '{C2}'),
    ('ENG-TERMS',  'data_issue',         'The project is paused while a data issue is resolved.',                               '{C2}'),
    ('ENG-TERMS',  'legal_hold',         'The project is paused under a legal hold.',                                           '{C2}'),
    ('ENG-TERMS',  'safety_review',      'The project is paused for a safety review.',                                          '{C2}'),
    ('ENG-TERMS',  'client_resume',      'The client resumed the project.',                                                     '{C2}'),
    ('ENG-TERMS',  'rate_increase',      'The engagement rate was raised; rates never fall within an engagement.',              '{C3}'),
    ('ENG-TERMS',  'hours_change',       'The hours available on the engagement changed.',                                      '{C2}'),
    ('ENG-TERMS',  'timeline_change',    'The expected end date of the engagement moved later.',                                '{C2}'),
    ('ENG-TERMS',  'withdraw_notice',    'An engagement notice was withdrawn before it took effect.',                           '{C2}'),
    -- ENG-END additions named by 35 R-112.
    ('ENG-END',    'project_wind_down',  'The project moved to wind-down; notice and wind-down pay apply.',                     '{C2}'),
    ('ENG-END',    'project_complete',   'The project is complete.',                                                            '{C2}'),
    -- BILLING and the SOW-draft clock pause.
    ('BILLING',    'manual_line',        'A billing line that differs from the SOW fixed fee, with written reasoning.',         '{}'),
    ('CLOCK',      'waiting_on_lab',     'The SOW-draft clock is paused while the scope is back with the lab.',                 '{C2}')
  ) as c(family, code, description, commitments)
  join standing.reason_code_families f on f.code = c.family
 where v.version_no = 1 and v.status = 'draft'
on conflict (reason_code_version_id, family, code) do nothing;

select platform.apply_schema_ownership('standing');
