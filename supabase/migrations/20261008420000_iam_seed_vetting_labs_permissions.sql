-- module: iam
-- class: reference
-- forward-fix: permissions and role mappings are insert-or-update by natural key and never deleted; a wrong mapping is removed by a later reference migration with a DR (staff permission change).
--
-- Permissions introduced by 12 (§6.1) and 13 (§6.1), mapped to 10's built-in roles as those tables state. Codes that
-- already exist (10's seed: projects:read, projects:write, standards:write, billing:read, org:configure, content:read,
-- sow:approve) keep their row; only role mappings are added (`on conflict do nothing`).
--
-- [decided in build] 00 §5.5 allows only the verbs read, read_masked, reveal_pii, write, decide, approve, export,
-- configure (also iam.ck_permissions__code). 12 and 13 name six permissions with other verbs; they are seeded as:
--   12 applications:assign  -> application_assignments:write     12 screening:conduct -> screening:write
--   13 projects:pause       -> project_pauses:write              13 sow:comment       -> sow_comments:write
--   13 sow:sign             -> sow:approve (10's existing "Sign SOWs" code)
--   13 standards:publish    -> standard_releases:write (actor) and standard_releases:approve (second approver)
-- [decided in build] Staff reads of Standard content use `standards:read` granted to delivery_lead and qa_lead, not
-- `content:read` as 13 §6.1 words it: 23 already uses staff `content:read` for its consents, legal acceptances and
-- requests, so a staff `content:read` grant would open those to QA and delivery leads. Permission rows are global
-- by code, and app.staff_can ignores the row's actor_kind.

insert into iam.permissions (code, actor_kind, owner_module, description) values
  -- 12 Vetting (staff)
  ('applications:read',             'staff', 'vetting', 'Read applications, steps, decisions and results in the grant''s field scope.'),
  ('application_assignments:write', 'staff', 'vetting', 'Assign applications to reviewers (12 applications:assign).'),
  ('applications:decide',           'staff', 'vetting', 'Decide applications (admit, waitlist, decline, request information).'),
  ('qualifications:configure',      'staff', 'vetting', 'Draft and publish qualification versions; link qualifications to engagements.'),
  ('qualifications:approve',        'staff', 'vetting', 'Approve qualification versions and score-band schemes (second person).'),
  ('qualification_results:decide',  'staff', 'vetting', 'Issue qualification results as a staff grader.'),
  ('score_bands:configure',         'staff', 'vetting', 'Draft and publish score-band schemes.'),
  ('screening:read',                'staff', 'vetting', 'Read screening conversations and transcripts.'),
  ('screening:write',               'staff', 'vetting', 'Conduct screening conversations as an interviewer (12 screening:conduct).'),
  ('screening:reveal_pii',          'staff', 'vetting', 'Reveal a screening recording with a recorded purpose.'),
  ('ai_assist:read',                'staff', 'vetting', 'Read labelled AI-assist summaries of applicants.'),
  ('eligibility:configure',         'staff', 'vetting', 'Set jurisdiction eligibility and read its history.'),
  -- 13 Labs (lab and staff)
  ('org:read',                  'lab_member', 'labs', 'See the organisation.'),
  ('leads:read',                'staff',      'labs', 'Read leads.'),
  ('leads:write',               'staff',      'labs', 'Work leads: contact, qualify, convert, disqualify.'),
  ('project_pauses:write',      'lab_member', 'labs', 'Pause and resume projects (13 projects:pause).'),
  ('projects:decide',           'staff',      'labs', 'Advance project phases.'),
  ('sow:read',                  'lab_member', 'labs', 'Read SOWs.'),
  ('sow_comments:write',        'lab_member', 'labs', 'Comment on SOW clauses and request changes (13 sow:comment).'),
  ('sow:write',                 'staff',      'labs', 'Draft, send and withdraw SOW versions.'),
  ('standards:read',            'lab_member', 'labs', 'Read Standard content (the recipe).'),
  ('standards:approve',         'lab_member', 'labs', 'Approve Standard versions (lab side; platform and legal side for staff).'),
  ('standard_releases:write',   'staff',      'labs', 'Publish and withdraw Standard releases (13 standards:publish, actor).'),
  ('standard_releases:approve', 'staff',      'labs', 'Second approver of Standard releases.'),
  ('training:write',            'staff',      'labs', 'Draft, publish and retire training modules.'),
  ('workflow:write',            'lab_member', 'labs', 'Edit workflow drafts.'),
  ('engagements:write',         'staff',      'labs', 'Define, open, revise and close engagements.'),
  ('engagements:approve',       'staff',      'labs', 'Approve engagement rate increases.'),
  ('billing:configure',         'lab_member', 'labs', 'Set the billing account and project billing references.'),
  ('invoices:write',            'staff',      'labs', 'Prepare and issue invoices.'),
  ('invoices:approve',          'staff',      'labs', 'Void invoices and issue credit notes.')
on conflict (code) do nothing;

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from (values
    -- 12 §6.1
    ('vetting_reviewer', array['applications:read','application_assignments:write','applications:decide','qualification_results:decide',
                               'screening:read','screening:write','screening:reveal_pii','ai_assist:read']),
    ('ts_lead',          array['applications:read','application_assignments:write','screening:read','screening:reveal_pii']),
    ('qa_lead',          array['applications:read','qualifications:configure','qualifications:approve','qualification_results:decide',
                               -- 13 §6.1
                               'projects:read','standards:read','standards:write','standards:approve','standard_releases:approve',
                               'training:write']),
    ('supply_ops',       array['qualifications:configure','projects:read']),
    ('data_owner',       array['score_bands:configure']),
    ('legal_approver',   array['eligibility:configure','projects:read','sow:read','sow_comments:write','sow:approve',
                               'standards:approve','standard_releases:approve']),
    -- 13 §6.1 staff
    ('delivery_lead',    array['org:configure','leads:read','leads:write','projects:read','projects:write','project_pauses:write',
                               'projects:decide','sow:read','sow_comments:write','sow:write','standards:read','standards:write',
                               'standard_releases:write','training:write','workflow:write','engagements:write','billing:read']),
    ('finance_preparer', array['projects:read','sow:read','sow_comments:write','billing:read','billing:configure','invoices:write']),
    ('finance_approver', array['org:configure','projects:read','sow:read','sow_comments:write','engagements:approve','billing:read',
                               'invoices:approve']),
    ('support_agent',    array['projects:read']),
    -- 13 §6.1 lab roles
    ('lab_admin',             array['org:read','project_pauses:write','sow:read','sow_comments:write','standards:read',
                                    'standards:approve','billing:configure']),
    ('lab_project_manager',   array['org:read','project_pauses:write','sow:read','sow_comments:write','standards:read',
                                    'workflow:write','billing:read']),
    ('lab_researcher',        array['org:read','standards:read','standards:approve','workflow:write']),
    ('lab_engineer',          array['org:read','standards:read']),
    ('lab_security_reviewer', array['org:read','sow:read','sow_comments:write']),
    ('lab_finance',           array['org:read','sow:read','sow_comments:write','billing:configure']),
    ('lab_signer',            array['org:read','sow:read','sow_comments:write']),
    ('lab_guest',             array['org:read','standards:read']),
    ('lab_auditor',           array['org:read'])
  ) as m(role_code, permission_codes)
  join iam.roles r on r.code = m.role_code
  join iam.permissions p on p.code = any (m.permission_codes)
on conflict (role_id, permission_id) do nothing;
