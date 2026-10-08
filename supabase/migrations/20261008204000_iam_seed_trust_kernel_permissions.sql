-- module: iam
-- class: reference
-- forward-fix: permissions and role mappings are insert-or-update by natural key and never deleted; a wrong mapping is removed by a later reference migration with a DR (staff permission change).
--
-- Staff permissions introduced by the M2 trust kernel and read by its RLS policies, mapped to the built-in staff
-- roles of 10 as the module documents set them (00 §5.5: modules list the permissions they introduce; 10's grant
-- templates map them):
--   18 §6.1  decision_records:read, evidence:read, chain:read (VerifyChainDay callers, 35 R-115(c))
--   17 §6.1  pay:read, pay:read_masked, pay_journal:read, pay_rates:write, pay_rates:approve ("Default roles")
--   25 §5.2  commitments:read (GetCommitmentRegister: all staff, read)
-- 23's staff `content:read` is not mapped here: the code is already the lab permission for tenant item content
-- (00 §5.4 "Tenant content"), and a staff grant of it would also open tenant content (recorded in the M2 report).

insert into iam.permissions (code, actor_kind, owner_module, description) values
  ('decision_records:read', 'staff', 'standing', 'Read Decision Records within the grant''s client and field scope.'),
  ('evidence:read',         'staff', 'standing', 'Read evidence items within the grant''s client scope.'),
  ('chain:read',            'staff', 'standing', 'Read Decision Record chain days, anchors and verifications.'),
  ('pay:read',              'staff', 'pay',      'Full read of practitioner pay rows.'),
  ('pay:read_masked',       'staff', 'pay',      'Read pay rows through masked views.'),
  ('pay_journal:read',      'staff', 'pay',      'Read the pay journal, balances, trial balance and reconciliation.'),
  ('pay_rates:write',       'staff', 'pay',      'Draft pay method versions.'),
  ('pay_rates:approve',     'staff', 'pay',      'Approve and publish pay method versions and set rails.'),
  ('commitments:read',      'staff', 'ops',      'Read the Commitment Register.')
on conflict (code) do update
  set actor_kind = excluded.actor_kind, owner_module = excluded.owner_module, description = excluded.description;

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from (values
    ('decision_records:read', array['ts_investigator','ts_lead','appeals_reviewer','appeals_lead','legal_approver','external_auditor']),
    ('evidence:read',         array['ts_investigator','ts_lead','appeals_reviewer','appeals_lead','legal_approver']),
    ('chain:read',            array['security_admin','legal_approver','external_auditor','appeals_lead']),
    ('pay:read',              array['finance_preparer','finance_approver']),
    ('pay:read_masked',       array['support_agent','ts_investigator','ts_lead','practitioner_advocate']),
    ('pay_journal:read',      array['finance_preparer','finance_approver','external_auditor']),
    ('pay_rates:write',       array['finance_preparer']),
    ('pay_rates:approve',     array['finance_approver','legal_approver'])
  ) as m(permission_code, role_codes)
  join iam.permissions p on p.code = m.permission_code
  join iam.roles r on r.code = any (m.role_codes) and r.actor_kind = 'staff'
on conflict (role_id, permission_id) do nothing;

-- commitments:read for every staff role (25 §5.2 GetCommitmentRegister: all staff, read).
insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from iam.roles r
  join iam.permissions p on p.code = 'commitments:read'
 where r.actor_kind = 'staff'
on conflict (role_id, permission_id) do nothing;
