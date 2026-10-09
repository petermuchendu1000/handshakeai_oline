-- module: iam
-- class: reference
-- forward-fix: permissions and role mappings are insert-or-update by natural key and never deleted; a wrong mapping is removed by a later reference migration with a DR (staff permission change).
--
-- Staff permissions introduced by 16 Quality (16 §6, §6.1) and 21 Delivery (21 §6.1) and read by their RLS policies,
-- mapped to the built-in roles as the module documents set them (10 §2.2: "other modules may add permissions to
-- these roles in their own migrations, listed in their docs").
--
-- Not seeded:
--   * `quality:read_practitioner` (16 §6, L-12, v1): the code does not match iam.permissions' verb check
--     (`read|read_masked|reveal_pii|write|decide|approve|export|configure`), so the L-12 branch of
--     agreement_snapshots__select__lab fails closed until 10 adds the verb or 16 renames the permission.
--   * lab-side permissions of 16 and 21 (`pilots:decide`, `lab_issues:write`, `deliveries:export`,
--     `deliveries:configure`, `deliveries:decide`, and `deliveries:read` for lab_security_reviewer, lab_finance
--     and lab_auditor per 21 §6.1): 10's tests pin the lab catalogue at its 14 permissions and the lab_finance
--     matrix, so they are left to 10's lab matrix migration. No RLS policy of 16 or 21 reads them (they guard
--     commands); they are listed in the build report for 10.
--   * staff `content:read` (item_verdicts__select__staff): the code is the lab permission for tenant content;
--     the M2 seed left it unmapped for staff on purpose, so staff reads of item verdicts fail closed.

insert into iam.permissions (code, actor_kind, owner_module, description) values
  -- 16 Quality
  ('quality:decide',           'staff',      'quality',  'Assign second Referees, set Referee status and project assignments.'),
  ('gold_sets:write',          'staff',      'quality',  'Create gold sets and versions, add candidates, read references.'),
  ('gold_sets:approve',        'staff',      'quality',  'Publish gold set versions and retire gold items.'),
  ('authenticity:read',        'staff',      'quality',  'Read authenticity signals and investigations.'),
  ('authenticity:decide',      'staff',      'quality',  'Triage signals, run investigations and record findings.'),
  ('quality_methods:approve',  'staff',      'quality',  'Publish agreement method versions and register ceiling references.'),
  -- 21 Delivery
  ('deliveries:write',         'staff',      'delivery', 'Prepare, release, cancel and supersede delivery batches.'),
  ('export_schemas:approve',   'staff',      'delivery', 'Publish and deprecate export schemas (two-person).')
on conflict (code) do update
  set actor_kind = excluded.actor_kind, owner_module = excluded.owner_module, description = excluded.description;

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from (values
    -- 16 §6.1 matrix (staff side)
    ('quality:read',            array['qa_lead','delivery_lead','data_owner']),
    ('quality:decide',          array['qa_lead']),
    ('gold_sets:write',         array['qa_lead']),
    ('gold_sets:approve',       array['qa_lead']),
    ('authenticity:read',       array['qa_lead','ts_investigator','ts_lead']),
    ('authenticity:decide',     array['qa_lead','ts_investigator','ts_lead']),
    ('quality_methods:approve', array['data_owner']),
    -- 21 §6.1 matrix
    ('deliveries:read',         array['delivery_lead','qa_lead','security_admin','support_agent']),
    ('deliveries:write',        array['delivery_lead']),
    ('export_schemas:approve',  array['delivery_lead','security_admin'])
  ) as m(permission_code, role_codes)
  join iam.permissions p on p.code = m.permission_code
  join iam.roles r on r.code = any (m.role_codes)
on conflict (role_id, permission_id) do nothing;
