-- module: iam
-- class: reference
-- forward-fix: permissions and role mappings are insert-or-update by natural key and never deleted; a policy that reads the
-- wrong code is corrected with `alter policy` in a later migration.
--
-- Lab-side permissions of 16 Quality (§6, §6.1) and 21 Delivery (§6.1) that 20261008609000 left out, mapped exactly to
-- the role columns of those matrices (10 §2.2: "other modules may add permissions to these roles in their own
-- migrations, listed in their docs"):
--   16  pilots:decide          DecidePilot, ActOnReferenceDisagreement: lab_researcher (lab PM "grantable": not mapped)
--   16  lab_issues:write       RaiseLabIssue: lab_researcher, lab_project_manager
--   16  quality:read           GetQualityDashboard / GetPilot "aggregates only": + lab_security_reviewer
--   16  practitioner_quality:read  (renamed from `quality:read_practitioner`, which fails 00 §5.5's verb list and
--                              iam.ck_permissions__code; L-12 is v1): seeded, mapped to NO role at MVP, so the
--                              agreement_snapshots person-scope branch works as soon as a v1 migration maps it.
--   21  deliveries:export      RequestBatchDownload: lab_admin, lab_project_manager, lab_engineer, lab_researcher
--   21  deliveries:configure   ConfigureDestination, DisableDestination: lab_admin, lab_engineer
--   21  deliveries:decide      AcceptBatch, RequestBatchRework: lab_admin, lab_project_manager, lab_engineer
--   21  deliveries:read        ListDeliveries, GetBatch, GetDatasheet: + lab_security_reviewer, lab_finance (metadata),
--                              lab_auditor (v1 role, mapped as 21 states)
-- Not mapped: lab_guest cells ("project-scoped if granted") are grants, not role mappings; 21's ApproveDestination
-- (lab_security_reviewer) names no permission code; API-key scopes are 10's (L-17).

insert into iam.permissions (code, actor_kind, owner_module, description) values
  ('pilots:decide',             'lab_member', 'quality',  'Decide pilots and act on reference disagreements (16 §6).'),
  ('lab_issues:write',          'lab_member', 'quality',  'Raise lab issues on items and batches (16 §6).'),
  ('practitioner_quality:read', 'lab_member', 'quality',  'Read pseudonymous per-practitioner quality figures (16 §6 quality:read_practitioner, L-12, v1).'),
  ('deliveries:export',         'lab_member', 'delivery', 'Download delivered batch content (21 §6.1).'),
  ('deliveries:configure',      'lab_member', 'delivery', 'Configure and disable delivery destinations (21 §6.1).'),
  ('deliveries:decide',         'lab_member', 'delivery', 'Accept a batch or request rework (21 §6.1).')
on conflict (code) do update
  set actor_kind = excluded.actor_kind, owner_module = excluded.owner_module, description = excluded.description;

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from (values
    ('pilots:decide',        array['lab_researcher']),
    ('lab_issues:write',     array['lab_researcher','lab_project_manager']),
    ('quality:read',         array['lab_security_reviewer']),
    ('deliveries:export',    array['lab_admin','lab_project_manager','lab_engineer','lab_researcher']),
    ('deliveries:configure', array['lab_admin','lab_engineer']),
    ('deliveries:decide',    array['lab_admin','lab_project_manager','lab_engineer']),
    ('deliveries:read',      array['lab_security_reviewer','lab_finance','lab_auditor'])
  ) as m(permission_code, role_codes)
  join iam.permissions p on p.code = m.permission_code
  join iam.roles r on r.code = any (m.role_codes) and r.actor_kind = 'lab_member'
on conflict (role_id, permission_id) do nothing;

-- The L-12 branch of 16 §6.2's agreement_snapshots__select__lab reads the renamed code.
alter policy agreement_snapshots__select__lab on quality.agreement_snapshots
  using ((select app.has_lab_permission(lab_org_id, 'quality:read'))
         and (scope_kind not in ('referee','practitioner','cohort')
              or (scope_kind = 'practitioner' and (select app.has_lab_permission(lab_org_id, 'practitioner_quality:read')))));
