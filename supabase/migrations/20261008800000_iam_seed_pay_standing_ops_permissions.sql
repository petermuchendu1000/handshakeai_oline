-- module: iam
-- class: reference
-- forward-fix: permissions and role mappings are insert-or-update by natural key and never deleted; a wrong mapping is removed by a later reference migration with a DR (staff permission change).
--
-- Staff permissions introduced by modules 17, 18 and 25 beyond the M2 trust kernel (00 §5.5: modules list the
-- permissions they introduce; 10's grant templates map them to the built-in staff roles). Sources:
--   17 §6.1  pay:reveal_pii, pay_runs:*, pay_holds:*, pay_disputes:decide, pay_adjustments:*, pay_journal:approve,
--            pay_journal:export, pay_reconciliation:decide
--   18 §6.1  decision_records:export, evidence:reveal_pii, account_reviews:*, restrictions:decide, appeals:*,
--            reason_codes:configure
--   25 §6.1  ops_queues:read, ts_signals:*, ts_rules:configure, ts_cases:*, fraud_findings:*, protective_locks:*,
--            welfare:*, exposure_caps:*, commitments:configure|approve, commitment_parameters:*, signal_inputs:configure,
--            moderation:decide (v2)
-- Mapping decisions recorded in the build report:
--   * practitioner_advocate is NOT mapped to account_reviews:read: 18 §6.2's staff policy would then open every
--     review to every advocate; the advocate policy needs app.is_advocate_for (24) and stays closed until 24 lands.
--   * appeals_reviewer gets pay:read_masked so 17's case-scoped pay reads (app.pay_staff_case: assigned cases only)
--     work for "appeals_reviewer only for practitioners in an assigned case" (17 §6.1) without a full pay:read.

insert into iam.permissions (code, actor_kind, owner_module, description) values
  -- 17 Pay
  ('pay:reveal_pii',              'staff', 'pay',      'Reveal a masked payout hint or provider ref with a stated purpose.'),
  ('pay_runs:write',              'staff', 'pay',      'Prepare runs, resolve run exceptions, mark ready, create ad-hoc runs, retry payouts, record funding.'),
  ('pay_runs:approve',            'staff', 'pay',      'Approve a pay run as the second person and classify late incidents.'),
  ('pay_holds:write',             'staff', 'pay',      'Propose and release holds.'),
  ('pay_holds:approve',           'staff', 'pay',      'Approve or reject a proposed hold.'),
  ('pay_holds:decide',            'staff', 'pay',      'Forfeit held lines after a fraud finding and an upheld appeal (two people).'),
  ('pay_disputes:decide',         'staff', 'pay',      'Acknowledge, request information on and decide pay queries.'),
  ('pay_adjustments:write',       'staff', 'pay',      'Create pay adjustments.'),
  ('pay_adjustments:approve',     'staff', 'pay',      'Approve debit adjustments and credits above the threshold.'),
  ('pay_journal:approve',         'staff', 'pay',      'Reverse journal entries, resolve money-moving reconciliation exceptions, close periods.'),
  ('pay_journal:export',          'staff', 'pay',      'Export the journal and trial balance.'),
  ('pay_reconciliation:decide',   'staff', 'pay',      'Assign and resolve reconciliation exceptions.'),
  -- 18 Standing
  ('decision_records:export',     'staff', 'standing', 'Export a decision trail.'),
  ('evidence:reveal_pii',         'staff', 'standing', 'Reveal personal data inside evidence with a stated purpose.'),
  ('account_reviews:read',        'staff', 'standing', 'Read account reviews, restrictions and Standing history within scope, never when conflict-excluded.'),
  ('account_reviews:decide',      'staff', 'standing', 'Withdraw or close account reviews of the origin team.'),
  ('restrictions:decide',         'staff', 'standing', 'Approve restrictions as the second person.'),
  ('appeals:read',                'staff', 'standing', 'Read appeals and their decisions within scope, never when conflict-excluded.'),
  ('appeals:decide',              'staff', 'standing', 'Decide an assigned appeal.'),
  ('appeals:approve',             'staff', 'standing', 'Assign appeal reviewers, retry remedies and mark remedies not applicable (appeals lead).'),
  ('reason_codes:configure',      'staff', 'standing', 'Draft and publish reason-code versions.'),
  -- 25 Ops, Trust & Safety
  ('ops_queues:read',             'staff', 'ops',      'See the ops home queues within grant scope.'),
  ('ts_signals:read',             'staff', 'ops',      'Read trust and safety signals within client scope.'),
  ('ts_signals:write',            'staff', 'ops',      'Record trust and safety signals.'),
  ('ts_signals:decide',           'staff', 'ops',      'Dismiss, merge and reopen signals.'),
  ('ts_rules:configure',          'staff', 'ops',      'Define, activate and retire trust and safety rules.'),
  ('ts_cases:read_masked',        'staff', 'ops',      'Read trust and safety cases with personal data masked.'),
  ('ts_cases:reveal_pii',         'staff', 'ops',      'Reveal reporter identity and report text with a stated purpose.'),
  ('ts_cases:write',              'staff', 'ops',      'Open and work trust and safety cases.'),
  ('ts_cases:approve',            'staff', 'ops',      'Approve a proposed restriction as the second person.'),
  ('fraud_findings:decide',       'staff', 'ops',      'Record a fraud finding.'),
  ('fraud_findings:approve',      'staff', 'ops',      'Approve a fraud finding as the second person.'),
  ('protective_locks:write',      'staff', 'ops',      'Apply protective locks and read their state.'),
  ('protective_locks:approve',    'staff', 'ops',      'Review and release protective locks.'),
  ('welfare:read',                'staff', 'ops',      'Read suppressed welfare aggregates.'),
  ('welfare_individual:read',     'staff', 'ops',      'Read individual welfare requests, consents and exposure (Welfare lead only).'),
  ('welfare:write',               'staff', 'ops',      'Acknowledge, refer and close welfare requests.'),
  ('exposure_caps:configure',     'staff', 'ops',      'Propose engagement exposure-cap overrides.'),
  ('exposure_caps:approve',       'staff', 'ops',      'Approve engagement exposure-cap overrides.'),
  ('commitments:configure',       'staff', 'ops',      'Define commitments, versions and enforcement controls.'),
  ('commitments:approve',         'staff', 'ops',      'Sign off commitment versions.'),
  ('commitment_parameters:configure', 'staff', 'ops',  'Propose commitment parameter versions.'),
  ('commitment_parameters:approve',   'staff', 'ops',  'Approve commitment parameter versions as the second person.'),
  ('signal_inputs:configure',     'staff', 'ops',      'Reclassify signal inputs (two people).'),
  ('moderation:decide',           'staff', 'ops',      'Decide Open Floor moderation reports (v2).')
on conflict (code) do update
  set actor_kind = excluded.actor_kind, owner_module = excluded.owner_module, description = excluded.description;

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from (values
    ('pay:reveal_pii',              array['finance_approver']),
    ('pay:read_masked',             array['appeals_reviewer']),
    ('pay_runs:write',              array['finance_preparer','finance_approver']),
    ('pay_runs:approve',            array['finance_approver']),
    ('pay_holds:write',             array['finance_preparer','finance_approver','ts_lead']),
    ('pay_holds:approve',           array['finance_approver']),
    ('pay_holds:decide',            array['finance_approver','ts_lead','legal_approver']),
    ('pay_disputes:decide',         array['finance_preparer','finance_approver']),
    ('pay_adjustments:write',       array['finance_preparer','finance_approver']),
    ('pay_adjustments:approve',     array['finance_approver']),
    ('pay_journal:approve',         array['finance_approver']),
    ('pay_journal:export',          array['finance_approver','external_auditor']),
    ('pay_reconciliation:decide',   array['finance_preparer','finance_approver']),
    ('decision_records:export',     array['legal_approver','external_auditor','appeals_lead','appeals_reviewer']),
    ('evidence:reveal_pii',         array['ts_lead','legal_approver']),
    ('account_reviews:read',        array['ts_investigator','ts_lead','appeals_reviewer','appeals_lead','legal_approver']),
    ('account_reviews:decide',      array['ts_lead']),
    ('restrictions:decide',         array['ts_lead','legal_approver']),
    ('appeals:read',                array['appeals_reviewer','appeals_lead']),
    ('appeals:decide',              array['appeals_reviewer','appeals_lead']),
    ('appeals:approve',             array['appeals_lead']),
    ('reason_codes:configure',      array['ts_lead','legal_approver']),
    ('ts_signals:read',             array['ts_investigator','ts_lead','legal_approver']),
    ('ts_signals:write',            array['ts_investigator','ts_lead','support_agent']),
    ('ts_signals:decide',           array['ts_investigator','ts_lead']),
    ('ts_rules:configure',          array['ts_lead']),
    ('ts_cases:read_masked',        array['ts_investigator','ts_lead','legal_approver']),
    ('ts_cases:reveal_pii',         array['ts_lead','legal_approver']),
    ('ts_cases:write',              array['ts_investigator','ts_lead']),
    ('ts_cases:approve',            array['ts_lead','legal_approver']),
    ('fraud_findings:decide',       array['ts_investigator','ts_lead']),
    ('fraud_findings:approve',      array['ts_lead','legal_approver']),
    ('protective_locks:write',      array['ts_investigator','ts_lead']),
    ('protective_locks:approve',    array['ts_lead']),
    ('welfare:read',                array['welfare_lead','ts_lead','delivery_lead','data_owner']),
    ('welfare_individual:read',     array['welfare_lead']),
    ('welfare:write',               array['welfare_lead']),
    ('exposure_caps:configure',     array['welfare_lead','delivery_lead']),
    ('exposure_caps:approve',       array['welfare_lead']),
    ('commitments:configure',       array['data_owner']),
    ('commitments:approve',         array['data_owner','legal_approver','finance_approver']),
    ('commitment_parameters:configure', array['legal_approver','welfare_lead','data_owner','finance_approver']),
    ('commitment_parameters:approve',   array['legal_approver','data_owner','finance_approver']),
    ('signal_inputs:configure',     array['data_owner','legal_approver']),
    ('moderation:decide',           array['legal_approver'])
  ) as m(permission_code, role_codes)
  join iam.permissions p on p.code = m.permission_code
  join iam.roles r on r.code = any (m.role_codes) and r.actor_kind = 'staff'
on conflict (role_id, permission_id) do nothing;

-- ops_queues:read for every staff role (25 §6.1 GetOpsHome: every staff column is "scoped").
insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from iam.roles r
  join iam.permissions p on p.code = 'ops_queues:read'
 where r.actor_kind = 'staff' and r.code <> 'external_auditor'
on conflict (role_id, permission_id) do nothing;
