-- module: iam
-- class: reference
-- forward-fix: permissions and role mappings are insert-or-update by natural key and never deleted; a wrong mapping is removed by a later reference migration with a DR (staff permission change).
--
-- Permissions introduced by 14 (§6 table) and 15 (§6 "Permissions introduced") that their RLS policies read,
-- mapped to the built-in roles of 10 as the module documents set them (00 §5.5).
--   14: panels:read, panels:configure, intake:approve, waitlist:read_masked, matching:read, matching:configure,
--       matching:approve, offers:read, offers:write, placements:read, placement_rates:approve, endings:write,
--       endings:approve, referrals:decide; lab panel_specs:read, panel_specs:write, staffing:read, network:read (v1).
--   15: work:read, work:write, work_log:read (never a lab role, D-07), time_corrections:decide, problem_reports:read,
--       problem_reports:write, brief_configs:write, brief_types:configure; lab items:write (L-17, lab role and API scope).
-- "Lead grant" cells of 14 (intake:approve, matching:approve to supply_ops leads) are mapped to the role; the
-- lead distinction is a grant template in 10, not a role. network:read needs a named-panel contract (D-78) and is
-- mapped to no role here. `items:read` (15) is not seeded: no policy reads it and 15 does not say which actor
-- kind holds it. Staff `content:read` (15 §6.1 GetItemContent: delivery_lead and qa_lead, scoped) maps the
-- existing code to those staff roles; app.staff_can checks the grant's client scope, and app.has_lab_permission
-- reads lab memberships only, so this opens nothing to labs.

insert into iam.permissions (code, actor_kind, owner_module, description) values
  ('panels:read',             'staff',      'staffing', 'Read panels, memberships, intake, forecasts and published waits.'),
  ('panels:configure',        'staff',      'staffing', 'Create panels and set intake.'),
  ('intake:approve',          'staff',      'staffing', 'Second approval for intake above the recommendation.'),
  ('waitlist:read_masked',    'staff',      'staffing', 'Read waitlist subscriptions without email addresses.'),
  ('matching:read',           'staff',      'staffing', 'Read match runs, candidates and panel specs within the grant''s client scope.'),
  ('matching:configure',      'staff',      'staffing', 'Draft matching policy versions.'),
  ('matching:approve',        'staff',      'staffing', 'Second approval to publish a matching policy version.'),
  ('offers:read',             'staff',      'staffing', 'Read offers, terms revisions and signatures within the grant''s client scope.'),
  ('offers:write',            'staff',      'staffing', 'Compose, send, revise and withdraw offers.'),
  ('placements:read',         'staff',      'staffing', 'Read placements, rate changes, onboarding and endings within the grant''s client scope.'),
  ('placement_rates:approve', 'staff',      'staffing', 'Approve individual placement rate raises and hours reductions.'),
  ('endings:write',           'staff',      'staffing', 'Prepare and issue ending notices.'),
  ('endings:approve',         'staff',      'staffing', 'Second approval of ending notices.'),
  ('referrals:decide',        'staff',      'staffing', 'Read referrals and disqualify with a reason.'),
  ('panel_specs:read',        'lab_member', 'staffing', 'Read the project''s panel spec and funnel counts.'),
  ('panel_specs:write',       'lab_member', 'staffing', 'Draft and confirm the project''s panel spec.'),
  ('staffing:read',           'lab_member', 'staffing', 'Read suppressed staffing counts of the organisation''s engagements.'),
  ('network:read',            'lab_member', 'staffing', 'Read the pseudonymous practitioner directory under a named-panel contract (v1).'),
  ('work:read',               'staff',      'work',     'Read briefs, configurations, imports, skips and training progress within the grant''s client scope.'),
  ('work:write',              'staff',      'work',     'Withdraw items, void briefs and resolve problem reports.'),
  ('work_log:read',           'staff',      'work',     'Read per-person Work log time within the grant''s client scope.'),
  ('time_corrections:decide', 'staff',      'work',     'Decide pending time corrections (never one''s own).'),
  ('problem_reports:read',    'staff',      'work',     'Read problem reports on the routes and clients in scope.'),
  ('problem_reports:write',   'staff',      'work',     'Acknowledge and resolve problem reports.'),
  ('brief_configs:write',     'staff',      'work',     'Draft brief configurations.'),
  ('brief_types:configure',   'staff',      'work',     'Activate, deprecate and retire brief type versions.'),
  ('items:write',             'lab_member', 'work',     'Import items into the organisation''s engagements.')
on conflict (code) do update
  set actor_kind = excluded.actor_kind, owner_module = excluded.owner_module, description = excluded.description;

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from (values
    -- 14 §6 permission table
    ('panels:read',             array['supply_ops','delivery_lead','comms_editor','data_owner','support_agent','practitioner_advocate']),
    ('panels:configure',        array['supply_ops']),
    ('intake:approve',          array['supply_ops','delivery_lead']),
    ('waitlist:read_masked',    array['supply_ops']),
    ('matching:read',           array['delivery_lead','supply_ops','data_owner','external_auditor']),
    ('matching:configure',      array['data_owner']),
    ('matching:approve',        array['supply_ops']),
    ('offers:read',             array['delivery_lead','supply_ops','support_agent','practitioner_advocate']),
    ('offers:write',            array['delivery_lead','supply_ops']),
    ('placements:read',         array['delivery_lead','supply_ops','finance_preparer','finance_approver','qa_lead','support_agent',
                                      'practitioner_advocate']),
    ('placement_rates:approve', array['finance_approver']),
    ('endings:write',           array['delivery_lead']),
    ('endings:approve',         array['finance_approver','qa_lead']),
    ('referrals:decide',        array['supply_ops']),
    ('panel_specs:read',        array['lab_admin','lab_project_manager','lab_researcher','lab_guest']),
    ('panel_specs:write',       array['lab_admin','lab_project_manager']),
    ('staffing:read',           array['lab_admin','lab_project_manager','lab_researcher','lab_finance']),
    -- 15 §6.1 role x action matrix
    ('work:read',               array['delivery_lead','qa_lead','support_agent']),
    ('work:write',              array['delivery_lead']),
    ('work_log:read',           array['delivery_lead']),
    ('time_corrections:decide', array['delivery_lead']),
    ('problem_reports:read',    array['delivery_lead','qa_lead','welfare_lead','support_agent','security_admin']),
    ('problem_reports:write',   array['delivery_lead','welfare_lead','support_agent','security_admin']),
    ('brief_configs:write',     array['delivery_lead']),
    ('brief_types:configure',   array['qa_lead']),
    ('items:write',             array['lab_project_manager','lab_engineer']),
    ('content:read',            array['delivery_lead','qa_lead'])
  ) as m(permission_code, role_codes)
  join iam.permissions p on p.code = m.permission_code
  join iam.roles r on r.code = any (m.role_codes)
                  and r.actor_kind = case when p.code = 'content:read' then 'staff' else p.actor_kind end
on conflict (role_id, permission_id) do nothing;
