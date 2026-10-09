-- module: iam
-- class: reference
-- forward-fix: permissions and role mappings are insert-or-update by natural key and never deleted; a wrong mapping is removed by a later reference migration with a DR (staff permission change).
--
-- Permissions introduced by 22 Communications (§6) and 24 Support (§2.2, §6.1), mapped to the built-in roles of 10 as
-- the module documents set them (00 §5.5). iam's tests iam.permissions.lab_catalogue_seeded and
-- iam.role_permissions.lab_admin_holds_all_lab_permissions fix the lab catalogue at 10's 14 permissions; other modules'
-- lab permissions (23, 20) already exceed it, and these 7 add to it: 10's owner updates those counts.

insert into iam.permissions (code, actor_kind, owner_module, description) values
  ('templates:read',            'staff',      'comms',   'Read notification templates, versions and previews (A-30).'),
  ('templates:write',           'staff',      'comms',   'Draft and submit template versions (A-30).'),
  ('templates:approve',         'staff',      'comms',   'Publish a template version someone else wrote (A-30).'),
  ('rights_templates:approve',  'staff',      'comms',   'Publish rights templates (C2, C3, C4, C5) as Legal (A-30).'),
  ('comms:read',                'staff',      'comms',   'Read message metadata, bodies, delivery timelines and send capacity.'),
  ('comms:configure',           'staff',      'comms',   'Lift suppressions and manage send budgets.'),
  ('support:read_masked',       'staff',      'support', 'See support queues and tickets with requester data masked.'),
  ('support:write',             'staff',      'support', 'Reply to, route, assign and resolve support tickets.'),
  ('support:reveal_pii',        'staff',      'support', 'Reveal a ticket requester''s contact details with a recorded purpose.'),
  ('support:configure',         'staff',      'support', 'Broadcast incident updates and support rule settings.'),
  ('advocacy:read',             'staff',      'support', 'Read and reply on the tickets of practitioners one advocates for.'),
  ('advocacy:write',            'staff',      'support', 'Manage Practitioner Advocate rules and reassignment.'),
  ('privacy_requests:read',     'staff',      'support', 'See privacy requests (A-32).'),
  ('privacy_requests:write',    'staff',      'support', 'Log, verify, start and fulfil privacy requests (A-32).'),
  ('privacy_requests:decide',   'staff',      'support', 'Extend, partially fulfil or refuse privacy requests (A-32).'),
  ('account_teams:configure',   'staff',      'support', 'Set lab account teams, members, hours and deputies.'),
  ('webhooks:read',             'lab_member', 'comms',   'See webhook endpoints and recent deliveries (L-17).'),
  ('webhooks:configure',        'lab_member', 'comms',   'Register, verify, rotate, disable and replay webhooks (L-17).'),
  ('support_tickets:read',      'lab_member', 'support', 'See the organisation''s support threads (L-25).'),
  ('support_tickets:write',     'lab_member', 'support', 'Open and reply to support threads (L-25).'),
  ('support_security:read',     'lab_member', 'support', 'See security-category support threads (L-25).'),
  ('support_billing:read',      'lab_member', 'support', 'See billing-category support threads (L-25).'),
  ('account_team:configure',    'lab_member', 'support', 'Opt the organisation into a shared Slack or Teams channel (L-25).')
on conflict (code) do update
  set actor_kind = excluded.actor_kind, owner_module = excluded.owner_module, description = excluded.description;

insert into iam.permissions (code, actor_kind, owner_module, description)
values ('support:read', 'staff', 'platform', 'Look up error references.')
on conflict (code) do nothing;

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from (values
    ('templates:read',           array['comms_editor','content_designer','legal_approver','support_agent']),
    ('templates:write',          array['comms_editor','content_designer']),
    ('templates:approve',        array['comms_editor','legal_approver']),
    ('rights_templates:approve', array['legal_approver']),
    ('comms:read',               array['comms_editor','legal_approver','support_agent','security_admin']),
    ('comms:configure',          array['comms_editor','support_agent']),
    ('support:read',             array['support_agent','delivery_lead','finance_preparer','finance_approver','security_admin','content_designer']),
    ('support:write',            array['support_agent','delivery_lead','finance_preparer','finance_approver','security_admin','content_designer']),
    ('support:reveal_pii',       array['support_agent','security_admin']),
    ('support:configure',        array['support_agent']),
    ('advocacy:read',            array['practitioner_advocate']),
    ('advocacy:write',           array['practitioner_advocate']),
    ('privacy_requests:read',    array['data_owner','support_agent','legal_approver']),
    ('privacy_requests:write',   array['data_owner','support_agent']),
    ('privacy_requests:decide',  array['data_owner','legal_approver']),
    ('account_teams:configure',  array['delivery_lead','supply_ops']),
    ('webhooks:read',            array['lab_admin','lab_engineer','lab_security_reviewer','security_admin','support_agent']),
    ('webhooks:configure',       array['lab_admin','lab_engineer']),
    ('support_tickets:read',     array['lab_admin','lab_project_manager','lab_researcher','lab_engineer','lab_security_reviewer',
                                       'lab_finance','lab_signer','lab_guest','lab_auditor']),
    ('support_tickets:write',    array['lab_admin','lab_project_manager','lab_researcher','lab_engineer','lab_security_reviewer',
                                       'lab_finance','lab_signer','lab_guest']),
    ('support_security:read',    array['lab_admin','lab_security_reviewer']),
    ('support_billing:read',     array['lab_admin','lab_finance']),
    ('account_team:configure',   array['lab_admin'])
  ) as m(permission_code, role_codes)
  join iam.permissions p on p.code = m.permission_code
  join iam.roles r on r.code = any (m.role_codes)
on conflict (role_id, permission_id) do nothing;

-- support:read_masked for every staff role (24 §6.1: queue counts and routing), external_auditor included.
insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from iam.roles r
  join iam.permissions p on p.code = 'support:read_masked'
 where r.actor_kind = 'staff'
on conflict (role_id, permission_id) do nothing;
