-- module: platform
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted (33 §6.2); a wrong value is
-- corrected by a later reference migration.
--
-- Reference data Platform needs in every environment (33 §3.2: reference data lives in migrations):
--   1. Platform staff permissions and their role mapping (26 §6.1; mapped "by 10").
--   2. Private Supabase Storage buckets of the bucket catalogue (ADR-0007, 35 R-093). `public-assets` is R2.
--   3. Currencies: ISO 4217 List One as published by the maintenance agency (SIX) on 2026-09-17; fund codes
--      are kept inactive. Countries are NOT seeded: `region_group` is a Ledger grouping that changes only with a
--      published Ledger method version (35 R-004) and no mapping is defined yet.
--   4. Languages: `en`, the only UI locale at v1 (00 §13).
--   5. Business calendar GB-ENG (the contracting entity is an England and Wales company, ADR-0015) with the
--      England and Wales bank holidays 2026–2028 from https://www.gov.uk/bank-holidays.json.
--   6. Retention categories: one `draft` policy per canonical category code of 34 §4.2 (35 R-121), provisional
--      (D-08). Publishing needs legal_approver + data_owner (26 §3.5), so nothing is published by migration;
--      the period statement of 34 §4.2 is kept in `data_description` and `retain_days` is set only where 34 states a
--      number of days.
--   7. Operational parameters whose key and default value the architecture states (00 §12.3). Seeded versions
--      carry set_by_user_id = the nil UUID, which stands for "seeded by migration".

-- 1. Permissions introduced by 26 (§6.1) -----------------------------------------------------------------------
insert into iam.permissions (code, actor_kind, owner_module, description) values
  ('audit_log:read',      'staff', 'platform', 'Read the audit log.'),
  ('audit_log:export',    'staff', 'platform', 'Export the audit log.'),
  ('outbox:read',         'staff', 'platform', 'See outbox events, pending relays and consumer receipts.'),
  ('outbox:write',        'staff', 'platform', 'Replay dead-lettered events.'),
  ('jobs:read',           'staff', 'platform', 'See job runs and schedules.'),
  ('jobs:write',          'staff', 'platform', 'Trigger jobs by hand.'),
  ('jobs:configure',      'staff', 'platform', 'Enable, disable and re-time schedules.'),
  ('webhook_inbox:read',  'staff', 'platform', 'See inbound provider webhooks.'),
  ('retention:read',      'staff', 'platform', 'See retention policies, targets, receipts and deferrals.'),
  ('retention:configure', 'staff', 'platform', 'Draft and publish retention policies.'),
  ('legal_holds:write',   'staff', 'platform', 'Place and release legal holds.'),
  ('flags:configure',     'staff', 'platform', 'Change feature flags.'),
  ('config:read',         'staff', 'platform', 'See flags, parameters and change proposals.'),
  ('config:configure',    'staff', 'platform', 'Change operational parameters and propose changes.'),
  ('incidents:write',     'staff', 'platform', 'Declare and update incidents.'),
  ('security:configure',  'staff', 'platform', 'Manage security findings, signing keys and breach assessments.'),
  ('analytics:read',      'staff', 'platform', 'Read analytics consents.'),
  ('support:read',        'staff', 'platform', 'Look up error references.')
on conflict (code) do update
  set actor_kind = excluded.actor_kind, owner_module = excluded.owner_module, description = excluded.description;

-- security_admin: all except retention:configure and legal_holds:write; data_owner: retention:configure,
-- config:*, flags:configure, jobs:*, analytics:read; legal_approver: retention:configure, legal_holds:write,
-- audit_log:read, audit_log:export; support_agent: support:read, audit_log:read (26 §6.1).
insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
  from (values
    ('security_admin', array['audit_log:read','audit_log:export','outbox:read','outbox:write','jobs:read','jobs:write',
                             'jobs:configure','webhook_inbox:read','retention:read','flags:configure','config:read',
                             'config:configure','incidents:write','security:configure','analytics:read','support:read']),
    ('data_owner', array['retention:configure','config:read','config:configure','flags:configure','jobs:read',
                         'jobs:write','jobs:configure','analytics:read']),
    ('legal_approver', array['retention:configure','legal_holds:write','audit_log:read','audit_log:export']),
    ('support_agent', array['support:read','audit_log:read'])
  ) as m(role_code, permission_codes)
  join iam.roles r on r.code = m.role_code
  join iam.permissions p on p.code = any (m.permission_codes)
on conflict (role_id, permission_id) do nothing;

-- 2. Private storage buckets (all reads through signed URLs or the decrypting route; no storage.objects policy
--    admits anon or authenticated, 26 §6.2) ---------------------------------------------------------------
insert into storage.buckets (id, name, public) values
  ('cv-documents', 'cv-documents', false),
  ('screening', 'screening', false),
  ('evidence', 'evidence', false),
  ('item-content', 'item-content', false),
  ('deliveries', 'deliveries', false),
  ('statements', 'statements', false),
  ('tax-forms', 'tax-forms', false),
  ('record-documents', 'record-documents', false),
  ('data-exports', 'data-exports', false),
  ('ledger-exports', 'ledger-exports', false),
  ('audit-exports', 'audit-exports', false),
  ('certificates', 'certificates', false),
  ('diligence', 'diligence', false),
  ('support-attachments', 'support-attachments', false)
on conflict (id) do update set public = false;

-- 3. Currencies ISO 4217 List One published 2026-09-17 165 currencies ----------------------------------------------------------
insert into platform.currencies (code, name, minor_units, is_active) values
('AED', 'UAE Dirham', 2, true),
  ('AFN', 'Afghani', 2, true),
  ('ALL', 'Lek', 2, true),
  ('AMD', 'Armenian Dram', 2, true),
  ('AOA', 'Kwanza', 2, true),
  ('ARS', 'Argentine Peso', 2, true),
  ('AUD', 'Australian Dollar', 2, true),
  ('AWG', 'Aruban Florin', 2, true),
  ('AZN', 'Azerbaijan Manat', 2, true),
  ('BAM', 'Convertible Mark', 2, true),
  ('BBD', 'Barbados Dollar', 2, true),
  ('BDT', 'Taka', 2, true),
  ('BHD', 'Bahraini Dinar', 3, true),
  ('BIF', 'Burundi Franc', 0, true),
  ('BMD', 'Bermudian Dollar', 2, true),
  ('BND', 'Brunei Dollar', 2, true),
  ('BOB', 'Boliviano', 2, true),
  ('BOV', 'Mvdol', 2, false),
  ('BRL', 'Brazilian Real', 2, true),
  ('BSD', 'Bahamian Dollar', 2, true),
  ('BTN', 'Ngultrum', 2, true),
  ('BWP', 'Pula', 2, true),
  ('BYN', 'Belarusian Ruble', 2, true),
  ('BZD', 'Belize Dollar', 2, true),
  ('CAD', 'Canadian Dollar', 2, true),
  ('CDF', 'Congolese Franc', 2, true),
  ('CHE', 'WIR Euro', 2, false),
  ('CHF', 'Swiss Franc', 2, true),
  ('CHW', 'WIR Franc', 2, false),
  ('CLF', 'Unidad de Fomento', 4, false),
  ('CLP', 'Chilean Peso', 0, true),
  ('CNY', 'Yuan Renminbi', 2, true),
  ('COP', 'Colombian Peso', 2, true),
  ('COU', 'Unidad de Valor Real', 2, false),
  ('CRC', 'Costa Rican Colon', 2, true),
  ('CUP', 'Cuban Peso', 2, true),
  ('CVE', 'Cabo Verde Escudo', 2, true),
  ('CZK', 'Czech Koruna', 2, true),
  ('DJF', 'Djibouti Franc', 0, true),
  ('DKK', 'Danish Krone', 2, true),
  ('DOP', 'Dominican Peso', 2, true),
  ('DZD', 'Algerian Dinar', 2, true),
  ('EGP', 'Egyptian Pound', 2, true),
  ('ERN', 'Nakfa', 2, true),
  ('ETB', 'Ethiopian Birr', 2, true),
  ('EUR', 'Euro', 2, true),
  ('FJD', 'Fiji Dollar', 2, true),
  ('FKP', 'Falkland Islands Pound', 2, true),
  ('GBP', 'Pound Sterling', 2, true),
  ('GEL', 'Lari', 2, true),
  ('GHS', 'Ghana Cedi', 2, true),
  ('GIP', 'Gibraltar Pound', 2, true),
  ('GMD', 'Dalasi', 2, true),
  ('GNF', 'Guinean Franc', 0, true),
  ('GTQ', 'Quetzal', 2, true),
  ('GYD', 'Guyana Dollar', 2, true),
  ('HKD', 'Hong Kong Dollar', 2, true),
  ('HNL', 'Lempira', 2, true),
  ('HTG', 'Gourde', 2, true),
  ('HUF', 'Forint', 2, true),
  ('IDR', 'Rupiah', 2, true),
  ('ILS', 'New Israeli Sheqel', 2, true),
  ('INR', 'Indian Rupee', 2, true),
  ('IQD', 'Iraqi Dinar', 3, true),
  ('IRR', 'Iranian Rial', 2, true),
  ('ISK', 'Iceland Krona', 0, true),
  ('JMD', 'Jamaican Dollar', 2, true),
  ('JOD', 'Jordanian Dinar', 3, true),
  ('JPY', 'Yen', 0, true),
  ('KES', 'Kenyan Shilling', 2, true),
  ('KGS', 'Som', 2, true),
  ('KHR', 'Riel', 2, true),
  ('KMF', 'Comorian Franc', 0, true),
  ('KPW', 'North Korean Won', 2, true),
  ('KRW', 'Won', 0, true),
  ('KWD', 'Kuwaiti Dinar', 3, true),
  ('KYD', 'Cayman Islands Dollar', 2, true),
  ('KZT', 'Tenge', 2, true),
  ('LAK', 'Lao Kip', 2, true),
  ('LBP', 'Lebanese Pound', 2, true),
  ('LKR', 'Sri Lanka Rupee', 2, true),
  ('LRD', 'Liberian Dollar', 2, true),
  ('LSL', 'Loti', 2, true),
  ('LYD', 'Libyan Dinar', 3, true),
  ('MAD', 'Moroccan Dirham', 2, true),
  ('MDL', 'Moldovan Leu', 2, true),
  ('MGA', 'Malagasy Ariary', 2, true),
  ('MKD', 'Denar', 2, true),
  ('MMK', 'Kyat', 2, true),
  ('MNT', 'Tugrik', 2, true),
  ('MOP', 'Pataca', 2, true),
  ('MRU', 'Ouguiya', 2, true),
  ('MUR', 'Mauritius Rupee', 2, true),
  ('MVR', 'Rufiyaa', 2, true),
  ('MWK', 'Malawi Kwacha', 2, true),
  ('MXN', 'Mexican Peso', 2, true),
  ('MXV', 'Mexican Unidad de Inversion (UDI)', 2, false),
  ('MYR', 'Malaysian Ringgit', 2, true),
  ('MZN', 'Mozambique Metical', 2, true),
  ('NAD', 'Namibia Dollar', 2, true),
  ('NGN', 'Naira', 2, true),
  ('NIO', 'Cordoba Oro', 2, true),
  ('NOK', 'Norwegian Krone', 2, true),
  ('NPR', 'Nepalese Rupee', 2, true),
  ('NZD', 'New Zealand Dollar', 2, true),
  ('OMR', 'Rial Omani', 3, true),
  ('PAB', 'Balboa', 2, true),
  ('PEN', 'Sol', 2, true),
  ('PGK', 'Kina', 2, true),
  ('PHP', 'Philippine Peso', 2, true),
  ('PKR', 'Pakistan Rupee', 2, true),
  ('PLN', 'Zloty', 2, true),
  ('PYG', 'Guarani', 0, true),
  ('QAR', 'Qatari Rial', 2, true),
  ('RON', 'Romanian Leu', 2, true),
  ('RSD', 'Serbian Dinar', 2, true),
  ('RUB', 'Russian Ruble', 2, true),
  ('RWF', 'Rwanda Franc', 0, true),
  ('SAR', 'Saudi Riyal', 2, true),
  ('SBD', 'Solomon Islands Dollar', 2, true),
  ('SCR', 'Seychelles Rupee', 2, true),
  ('SDG', 'Sudanese Pound', 2, true),
  ('SEK', 'Swedish Krona', 2, true),
  ('SGD', 'Singapore Dollar', 2, true),
  ('SHP', 'Saint Helena Pound', 2, true),
  ('SLE', 'Leone', 2, true),
  ('SOS', 'Somali Shilling', 2, true),
  ('SRD', 'Surinam Dollar', 2, true),
  ('SSP', 'South Sudanese Pound', 2, true),
  ('STN', 'Dobra', 2, true),
  ('SVC', 'El Salvador Colon', 2, true),
  ('SYP', 'Syrian Pound', 2, true),
  ('SZL', 'Lilangeni', 2, true),
  ('THB', 'Baht', 2, true),
  ('TJS', 'Somoni', 2, true),
  ('TMT', 'Turkmenistan New Manat', 2, true),
  ('TND', 'Tunisian Dinar', 3, true),
  ('TOP', 'Pa’anga', 2, true),
  ('TRY', 'Turkish Lira', 2, true),
  ('TTD', 'Trinidad and Tobago Dollar', 2, true),
  ('TWD', 'New Taiwan Dollar', 2, true),
  ('TZS', 'Tanzanian Shilling', 2, true),
  ('UAH', 'Hryvnia', 2, true),
  ('UGX', 'Uganda Shilling', 0, true),
  ('USD', 'US Dollar', 2, true),
  ('USN', 'US Dollar (Next day)', 2, false),
  ('UYI', 'Uruguay Peso en Unidades Indexadas (UI)', 0, false),
  ('UYU', 'Peso Uruguayo', 2, true),
  ('UYW', 'Unidad Previsional', 4, false),
  ('UZS', 'Uzbekistan Sum', 2, true),
  ('VED', 'Bolívar Soberano', 2, true),
  ('VES', 'Bolívar Soberano', 2, true),
  ('VND', 'Dong', 0, true),
  ('VUV', 'Vatu', 0, true),
  ('WST', 'Tala', 2, true),
  ('XAD', 'Arab Accounting Dinar', 2, false),
  ('XAF', 'CFA Franc BEAC', 0, true),
  ('XCD', 'East Caribbean Dollar', 2, true),
  ('XCG', 'Caribbean Guilder', 2, true),
  ('XOF', 'CFA Franc BCEAO', 0, true),
  ('XPF', 'CFP Franc', 0, true),
  ('YER', 'Yemeni Rial', 2, true),
  ('ZAR', 'Rand', 2, true),
  ('ZMW', 'Zambian Kwacha', 2, true),
  ('ZWG', 'Zimbabwe Gold', 2, true)
on conflict (code) do update
  set name = excluded.name, minor_units = excluded.minor_units, is_active = excluded.is_active;

-- 4. Languages --------------------------------------------------------------------------------------------------
insert into platform.languages (code, name, native_name, is_ui_locale) values
  ('en', 'English', 'English', true)
on conflict (code) do update set name = excluded.name, native_name = excluded.native_name, is_ui_locale = excluded.is_ui_locale;

-- 5. Business calendar of the contracting entity -----------------------------------------------------------------
insert into platform.business_calendars (code, name, time_zone, weekend_isodows, status)
values ('GB-ENG', 'England and Wales', 'Europe/London', '{6,7}', 'active')
on conflict (code) do update set name = excluded.name, time_zone = excluded.time_zone;

insert into platform.business_calendar_holidays (calendar_id, holiday_on, name, source)
select c.id, h.holiday_on, h.name, 'GOV.UK bank holidays (https://www.gov.uk/bank-holidays.json), England and Wales'
  from platform.business_calendars c
  cross join (values
(date '2026-01-01', 'New Year''s Day'),
  (date '2026-04-03', 'Good Friday'),
  (date '2026-04-06', 'Easter Monday'),
  (date '2026-05-04', 'Early May bank holiday'),
  (date '2026-05-25', 'Spring bank holiday'),
  (date '2026-08-31', 'Summer bank holiday'),
  (date '2026-12-25', 'Christmas Day'),
  (date '2026-12-28', 'Boxing Day'),
  (date '2027-01-01', 'New Year''s Day'),
  (date '2027-03-26', 'Good Friday'),
  (date '2027-03-29', 'Easter Monday'),
  (date '2027-05-03', 'Early May bank holiday'),
  (date '2027-05-31', 'Spring bank holiday'),
  (date '2027-08-30', 'Summer bank holiday'),
  (date '2027-12-27', 'Christmas Day'),
  (date '2027-12-28', 'Boxing Day'),
  (date '2028-01-03', 'New Year''s Day'),
  (date '2028-04-14', 'Good Friday'),
  (date '2028-04-17', 'Easter Monday'),
  (date '2028-05-01', 'Early May bank holiday'),
  (date '2028-05-29', 'Spring bank holiday'),
  (date '2028-08-28', 'Summer bank holiday'),
  (date '2028-12-25', 'Christmas Day'),
  (date '2028-12-26', 'Boxing Day')
  ) as h(holiday_on, name)
 where c.code = 'GB-ENG'
on conflict (calendar_id, holiday_on) do update set name = excluded.name, source = excluded.source;

-- 6. Retention categories (34 §4.2) -------------------------------------------------------------------------------
insert into platform.retention_policies (category_code, version_no, status, data_description, retain_days,
                                         trigger_basis, legal_basis, is_provisional, is_practitioner_visible,
                                         is_lab_visible)
select v.code, 1, 'draft', v.description, v.retain_days, v.trigger_basis, 'Pending legal review (D-08)', true,
       v.practitioner_visible, v.lab_visible
  from (values
('account_core', 'Account and access. Erase mode: redact. Period (34 §4.2): Life of account; at deletion PII columns nulled, pseudonymous row kept for the life of the platform. Declared by: 10, 11 (00 §8.3).', null, 'account_deleted', true, false),
  ('account_pii', 'Account and access. Erase mode: delete / redact. Period (34 §4.2): Erased at account deletion or when the practitioner removes the item. Declared by: 10, 11, 22, 19.', null, 'account_deleted', true, false),
  ('session_context', 'Account and access. Erase mode: delete. Period (34 §4.2): iam.session_context_retention_days (90). Declared by: 10; 26 example code.', 90, 'created', true, false),
  ('ephemeral', 'Account and access. Erase mode: delete. Period (34 §4.2): Per-table TTL parameter, never more than 90 days (codes 24 h, idempotency 24 h, drafts 7–30 days, share links 90 days); the period is set per target, so 19''s former 90-day ephemeral is this code (35 R-121). Declared by: every module.', null, 'created', false, false),
  ('invitation', 'Account and access. Erase mode: redact. Period (34 §4.2): 90 days, then email erased. Declared by: 10.', 90, 'decision', false, false),
  ('access_history', 'Account and access. Erase mode: delete. Period (34 §4.2): iam.access_history_retention_years (7, SOC 2 evidence, D-14). Declared by: 10.', null, 'decision', false, true),
  ('staff_record', 'Account and access. Erase mode: redact. Period (34 §4.2): iam.staff_record_retention_years. Declared by: 10.', null, 'decision', false, false),
  ('api_credential', 'Account and access. Erase mode: delete. Period (34 §4.2): 2 years. Declared by: 10.', null, 'decision', false, true),
  ('closure_record', 'Account and access. Erase mode: delete. Period (34 §4.2): iam.closure_record_retention_years; no PII after completion. Declared by: 10.', null, 'decision', false, false),
  ('data_export', 'Account and access. Erase mode: object_delete / delete. Period (34 §4.2): File: 7-day link (iam.data_export_link_days); request row 90 days after link expiry. Declared by: 10; 26 example code.', null, 'created', true, false),
  ('cv_document', 'Supply and vetting. Erase mode: object_delete + redact. Period (34 §4.2): On request (E-49) or account deletion; superseded CVs after profile.cv_superseded_retention_days. Declared by: 11; 26 example code.', null, 'account_deleted', true, false),
  ('credential_evidence', 'Supply and vetting. Erase mode: redact. Period (34 §4.2): Life of account + D-08 evidence period; non-accepted applicants per D-08. Declared by: 11.', null, 'account_deleted', true, false),
  ('biometric_result', 'Supply and vetting. Erase mode: redact + vendor delete. Period (34 §4.2): Result: life of account; vendor copy deleted on vendor_data_delete_on (no images ever stored, C15). Declared by: 11; 26 example code.', null, 'decision', true, false),
  ('applicant_evidence', 'Supply and vetting. Erase mode: redact. Period (34 §4.2): vetting.application_retention_days after decision (provisional 365 days for reasoning on non-admitted applicants, 35 R-132), then reasoning texts erased; counts and hashes kept. Declared by: 12.', null, 'decision', true, false),
  ('screening_recording', 'Supply and vetting. Erase mode: object_delete. Period (34 §4.2): Provisional 30 days (35 R-132; D-08 pending Legal); deletion date shown to the owner. Declared by: 12; 26 example code.', 30, 'decision', true, false),
  ('qualification_answer', 'Supply and vetting. Erase mode: redact. Period (34 §4.2): D-08 (pending Legal); results that became Record facts move to record_core. Declared by: 12, 15; 26 example code.', null, 'decision', true, false),
  ('lead_data', 'Tenant and contract. Erase mode: delete. Period (34 §4.2): labs.lead_retention_days for unconverted leads. Declared by: 13.', null, 'last_activity', false, false),
  ('tenant_content', 'Tenant and contract. Erase mode: redact + object_delete. Period (34 §4.2): SOW retention (C16, L-20): content redacted, metadata kept, deletion certificate issued. Declared by: 13, 14, 15, 20, 25.', null, 'sow_retention_end', false, true),
  ('item_content', 'Tenant and contract. Erase mode: redact + object_delete. Period (34 §4.2): As tenant_content; items marked content_deleted. Declared by: 15; 26 example code.', null, 'sow_retention_end', false, true),
  ('brief_submission', 'Tenant and contract. Erase mode: delete. Period (34 §4.2): Tenant items: SOW retention; qualification payloads: D-08. Declared by: 15; 26 example code.', null, 'sow_retention_end', true, true),
  ('delivery_content', 'Tenant and contract. Erase mode: object_delete. Period (34 §4.2): Delivered objects until delivery_files.retention_until; manifest rows kept. Declared by: 21 (renamed from tenant_delivery_content, 35 R-121); 26 example code.', null, 'sow_retention_end', false, true),
  ('contract_records', 'Tenant and contract. Erase mode: redact. Period (34 §4.2): One parameter proposed: labs.contract_retention_years (modules state 6 y, 7 y and "legal period", see §11). Declared by: 11, 13, 23.', null, 'statutory_period_end', true, true),
  ('finance_records', 'Tenant and contract. Erase mode: redact. Period (34 §4.2): labs.finance_retention_years (tax law). Declared by: 13.', null, 'statutory_period_end', false, true),
  ('operational', 'Tenant and contract. Erase mode: delete. Period (34 §4.2): Life of the tenant (+ stated grace: destinations 400 days, webhook endpoints 1 year, account teams 2 years). Declared by: 10, 13, 21, 22, 24, 26.', null, 'decision', false, true),
  ('placement_record', 'Staffing and work. Erase mode: redact. Period (34 §4.2): 7 years after the placement ends (offers never accepted: 2 years). Declared by: 14, 15.', null, 'placement_ended', true, false),
  ('staffing_forecast', 'Staffing and work. Erase mode: delete. Period (34 §4.2): 3 years. Declared by: 14.', null, 'created', false, false),
  ('subscriber_contact', 'Staffing and work. Erase mode: delete. Period (34 §4.2): Waitlist: staffing.waitlist_retention_months; unconfirmed staffing.waitlist_unconfirmed_ttl_hours; content subscriptions 30 days after unsubscribe. Declared by: 14, 23.', null, 'last_activity', false, false),
  ('match_run', 'Staffing and work. Erase mode: delete. Period (34 §4.2): 2 years, then summarised. Declared by: 14.', null, 'created', false, false),
  ('work_log', 'Staffing and work. Erase mode: redact (notes, reasons). Period (34 §4.2): Same period as pay_tax_records (the Work log is pay evidence). Declared by: 15; 26 example code.', null, 'statutory_period_end', true, false),
  ('provenance_metadata', 'Staffing and work. Erase mode: —. Period (34 §4.2): Life of the platform, pseudonymous IDs only, no content. Declared by: 15.', null, 'created', false, false),
  ('quality_tenant', 'Quality. Erase mode: redact. Period (34 §4.2): Follows the tenant content; metadata kept. Declared by: 16.', null, 'sow_retention_end', false, true),
  ('quality_practitioner', 'Quality. Erase mode: redact. Period (34 §4.2): Life of account + legal period; texts erased at deletion. Declared by: 16.', null, 'account_deleted', true, false),
  ('quality_method', 'Quality. Erase mode: —. Period (34 §4.2): Permanent (public method record). Declared by: 16.', null, 'created', false, false),
  ('pay_tax_records', 'Pay. Erase mode: redact. Period (34 §4.2): Statutory period of the contracting entity; assumed 7 years after the tax year. Declared by: 17, 25.', null, 'statutory_period_end', true, false),
  ('pay_operational', 'Pay. Erase mode: delete. Period (34 §4.2): As pay_tax_records. Declared by: 17.', null, 'statutory_period_end', false, false),
  ('pay_dispute_text', 'Pay. Erase mode: delete. Period (34 §4.2): Erasable on account deletion once the statutory period for related records allows; hash stays. Declared by: 17.', null, 'account_deleted', true, false),
  ('pay_reference', 'Pay. Erase mode: —. Period (34 §4.2): Permanent, public. Declared by: 17.', null, 'created', false, false),
  ('standing_ledger', 'Standing and Record. Erase mode: —. Period (34 §4.2): Life of the platform; pseudonymous by construction. Declared by: 18.', null, 'created', false, false),
  ('standing_text', 'Standing and Record. Erase mode: delete. Period (34 §4.2): Legal-defence period after account deletion (D-08), then erased; chain stays verifiable (00 §8.4). Declared by: 18.', null, 'account_deleted', true, false),
  ('standing_evidence', 'Standing and Record. Erase mode: object_delete. Period (34 §4.2): D-08 (pending). Declared by: 18.', null, 'decision', false, false),
  ('standing_case', 'Standing and Record. Erase mode: redact. Period (34 §4.2): D-08 (pending). Declared by: 18.', null, 'decision', false, false),
  ('ephemeral_draft', 'Standing and Record. Erase mode: delete. Period (34 §4.2): standing.appeal_draft_retention_days (30). Declared by: 18.', 30, 'created', false, false),
  ('record_core', 'Standing and Record. Erase mode: redact. Period (34 §4.2): Life of account; pseudonymous rows kept after deletion (§4.9 of 19). Declared by: 12, 19.', null, 'account_deleted', true, false),
  ('record_text', 'Standing and Record. Erase mode: delete. Period (34 §4.2): Erased at account deletion. Declared by: 19.', null, 'account_deleted', true, false),
  ('record_documents', 'Standing and Record. Erase mode: object_delete. Period (34 §4.2): Erased at account deletion; letters after deletion verify as "valid at issue" with the signer role only (provisional, 35 R-132; D-08). Declared by: 19.', null, 'account_deleted', true, false),
  ('ledger_permanent', 'Publication and service. Erase mode: —. Period (34 §4.2): Permanent (public method record, freezes, publications). Declared by: 20.', null, 'created', false, false),
  ('ledger_live', 'Publication and service. Erase mode: delete. Period (34 §4.2): live and project computations: ledger.live_value_retention_days (35); freeze, checkpoint and restatement computations permanent. Declared by: 20.', null, 'created', false, false),
  ('delivery_metadata', 'Publication and service. Erase mode: —. Period (34 §4.2): Accepted and superseded batches permanent; schedules project lifetime + delivery.metadata_retention_years. Declared by: 21.', null, 'created', false, true),
  ('message_evidence', 'Publication and service. Erase mode: delete. Period (34 §4.2): Metadata 7 years for categories pay, standing, engagements (evidence of notice, D-08). Declared by: 22.', null, 'created', false, false),
  ('message', 'Publication and service. Erase mode: delete. Period (34 §4.2): 13 months (bodies; in-app items after resolution); erased at account deletion. Declared by: 22; 26 example code.', null, 'created', false, false),
  ('suppression', 'Publication and service. Erase mode: delete. Period (34 §4.2): 3 years after lift; address hash kept after account deletion. Declared by: 22.', null, 'decision', false, false),
  ('webhook_delivery_log', 'Publication and service. Erase mode: delete. Period (34 §4.2): 90 days. Declared by: 22.', 90, 'created', false, true),
  ('consent_record', 'Publication and service. Erase mode: redact. Period (34 §4.2): Life of consent + 3 years; external contacts erased at revocation. Declared by: 23.', null, 'decision', true, false),
  ('content_feedback', 'Publication and service. Erase mode: delete. Period (34 §4.2): 13 months. Declared by: 23.', null, 'created', false, false),
  ('contact_request', 'Publication and service. Erase mode: redact. Period (34 §4.2): Document requests 3 years, press requests 2 years; prospect contacts erased after 12 months. Declared by: 23.', null, 'decision', false, false),
  ('support_ticket_metadata', 'Publication and service. Erase mode: redact. Period (34 §4.2): Provisional 36 months after resolution (35 R-132; D-08). Declared by: 24.', null, 'decision', false, false),
  ('support_ticket_body', 'Publication and service. Erase mode: redact. Period (34 §4.2): Provisional 13 months after resolution (R-132); earlier on account deletion. Declared by: 24.', null, 'decision', true, false),
  ('support_ai_answer', 'Publication and service. Erase mode: delete. Period (34 §4.2): Provisional 90 days if not attached to a ticket (R-132); else as the ticket body. Declared by: 24.', 90, 'created', false, false),
  ('privacy_request_record', 'Publication and service. Erase mode: redact. Period (34 §4.2): Provisional 3 years after closure (evidence of compliance, R-132). Declared by: 24.', null, 'decision', true, false),
  ('ts_signal', 'Trust and safety. Erase mode: delete. Period (34 §4.2): Proposed 2 years after closure of the linked case; 180 days if dismissed. Declared by: 25.', null, 'decision', false, false),
  ('ts_case', 'Trust and safety. Erase mode: redact. Period (34 §4.2): Cases with a fraud finding follow pay_tax_records (35 R-129); otherwise proposed 2 years after closure. Declared by: 25.', null, 'decision', false, false),
  ('welfare', 'Trust and safety. Erase mode: delete. Period (34 §4.2): D-08 (pending); individual rows readable only by the Welfare lead. Declared by: 25.', null, 'decision', true, false),
  ('security_event', 'Trust and safety. Erase mode: delete. Period (34 §4.2): D-08 (pending). Declared by: 25.', null, 'decision', false, false),
  ('outbox_event', 'Kernel. Erase mode: drop_partition / delete. Period (34 §4.2): 400 days (00 §9.2.5), then archived to R2 as JSON lines with a receipt. Declared by: 26; 26 example code.', null, 'created', false, false),
  ('operational_log_400d', 'Kernel. Erase mode: delete. Period (34 §4.2): 400 days (Ledger audit window). Target noop_short_cadence: runs of jobs with a cadence under one hour that did no work (skipped, or succeeded with output_summary.items = 0) are kept 7 days, then rolled into platform.job_run_daily_counts; failed, timed-out and non-empty runs keep 400 days (35 R-139). Declared by: 12, 15, 21, 22, 25, 26.', null, 'created', false, false),
  ('webhook_payload_stripe', 'Kernel. Erase mode: delete. Period (34 §4.2): Per provider; Didit follows the IDV evidence rule (D-08). Declared by: 26; 26 example code.', null, 'created', false, false),
  ('webhook_payload_wise', 'Kernel. Erase mode: delete. Period (34 §4.2): Per provider; Didit follows the IDV evidence rule (D-08). Declared by: 26; 26 example code.', null, 'created', false, false),
  ('webhook_payload_didit', 'Kernel. Erase mode: delete. Period (34 §4.2): Per provider; Didit follows the IDV evidence rule (D-08). Declared by: 26; 26 example code.', null, 'created', false, false),
  ('webhook_payload_resend', 'Kernel. Erase mode: delete. Period (34 §4.2): Per provider; Didit follows the IDV evidence rule (D-08). Declared by: 26; 26 example code.', null, 'created', false, false),
  ('webhook_payload_better_stack', 'Kernel. Erase mode: delete. Period (34 §4.2): Per provider; Didit follows the IDV evidence rule (D-08). Declared by: 26; 26 example code.', null, 'created', false, false),
  ('webhook_payload_documenso', 'Kernel. Erase mode: delete. Period (34 §4.2): Per provider; Didit follows the IDV evidence rule (D-08). Declared by: 26; 26 example code.', null, 'created', false, false),
  ('webhook_payload_cal_com', 'Kernel. Erase mode: delete. Period (34 §4.2): Per provider; Didit follows the IDV evidence rule (D-08). Declared by: 26; 26 example code.', null, 'created', false, false),
  ('audit_log', 'Kernel. Erase mode: drop_partition. Period (34 §4.2): platform.audit_retention_years (provisional 7 years, 35 R-132), regardless of content deletion (L-19). Declared by: 26; 26 example code.', null, 'created', false, true),
  ('analytics_event', 'Kernel. Erase mode: delete. Period (34 §4.2): Buffer 7 days after forwarding (platform.analytics_buffer_days); PostHog keeps 1 year. Declared by: 26; 26 example code.', null, 'created', false, false),
  ('analytics_consent', 'Kernel. Erase mode: delete. Period (34 §4.2): 3 years after the last row; on account deletion the rows are kept only until that evidence period ends. One store, platform.analytics_consents (keyed hash, surfaces marketing, app, labs, ops, with gpc_signal and expires_at, re-prompt after content.cookie_consent_months = 12); content.cookie_consents is dropped (35 R-127). Declared by: 26 (23 calls platform.RecordAnalyticsConsent).', null, 'created', false, false),
  ('sla_history', 'Kernel. Erase mode: delete. Period (34 §4.2): 7 years (appeals history, Ledger audit). Declared by: 26.', null, 'decision', false, false),
  ('security_record', 'Kernel. Erase mode: delete. Period (34 §4.2): 7 years. Declared by: 26.', null, 'created', false, true),
  ('incident_record', 'Kernel. Erase mode: delete. Period (34 §4.2): 3 years. Declared by: 26.', null, 'created', false, false),
  ('legal_hold_record', 'Kernel. Erase mode: delete. Period (34 §4.2): 7 years after release (holds and retention_deferrals). Declared by: 26.', null, 'decision', false, false),
  ('per_owner_policy', 'Kernel. Erase mode: object_delete. Period (34 §4.2): platform.files rows follow the owning row''s category through retention_policy_id. Declared by: 26.', null, 'created', false, false),
  ('reference', 'Structural. Erase mode: —. Period (34 §4.2): Life of the system; no personal data. Declared by: all.', null, 'created', false, false),
  ('permanent', 'Structural. Erase mode: —. Period (34 §4.2): Life of the system (business, method and governance records). Declared by: all.', null, 'created', false, false),
  ('projection', 'Structural. Erase mode: rebuild. Period (34 §4.2): Rebuilt from its sources; erased whenever the source is erased. Declared by: all.', null, 'created', false, false),
  ('deletion_replay', 'Backup. Erase mode: object_delete. Period (34 §4.2): 400 days: one JSON line per deletion receipt under pantheons-backups/deletion-replay/YYYY/MM/DD/ (35 R-130). Declared by: 26.', null, 'created', false, false)
  ) as v(code, description, retain_days, trigger_basis, practitioner_visible, lab_visible)
on conflict (category_code, version_no) do nothing;

-- 7. Operational parameters with stated defaults ------------------------------------------------------------------
create or replace function platform._seed_parameter(p_key text, p_value_type text, p_unit text, p_value jsonb,
                                                    p_description text, p_source text, p_is_public boolean default false)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into platform.config_parameters (key, owner_module, value_type, unit, description, is_public)
  values (p_key, pg_catalog.split_part(p_key, '.', 1), p_value_type, p_unit, p_description, p_is_public)
  on conflict (key) do update set description = excluded.description, unit = excluded.unit
  returning id into v_id;
  insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
  values (v_id, 1, p_value, pg_catalog.now(), 'Build default from ' || p_source, '00000000-0000-0000-0000-000000000000')
  on conflict (parameter_id, version_no) do nothing;
end;
$$;

select platform._seed_parameter('platform.consumer_max_attempts', 'int', null, '10', 'Maximum delivery attempts per consumer before it is dead-lettered.', '35 R-134');
select platform._seed_parameter('platform.dispatch_max_concurrency', 'int', null, '4', 'Jobs the minute dispatcher runs at once.', '35 R-141');
select platform._seed_parameter('platform.breach_authority_notice_hours', 'int', 'hours', '72', 'Statutory default for notifying the supervisory authority of a personal-data breach.', '35 R-131');
select platform._seed_parameter('platform.backup_daily_copies', 'int', null, '30', 'Daily backup copies kept.', '35 R-130', true);
select platform._seed_parameter('platform.backup_monthly_copies', 'int', null, '12', 'Monthly backup copies kept.', '35 R-130', true);
select platform._seed_parameter('platform.deploy_freeze_before_pay_hours', 'int', 'hours', '12', 'Deploy freeze before a scheduled pay run.', '26 §2.2');
select platform._seed_parameter('platform.idempotency_ttl_hours', 'int', 'hours', '24', 'Lifetime of idempotency keys.', '26 §2.2');
select platform._seed_parameter('platform.audit_retention_years', 'int', 'years', '7', 'Audit log retention (provisional until D-08).', '35 R-132', true);
select platform._seed_parameter('platform.retention_max_lag_days', 'int', 'days', '7', 'Due data is deleted within this many days.', '26 §1.3', true);
select platform._seed_parameter('platform.retention_shortening_notice_days', 'int', 'days', '30', 'Notice before a practitioner-visible retention period is shortened.', '26 §3.5', true);
select platform._seed_parameter('platform.upload_url_ttl_seconds', 'seconds', 'seconds', '600', 'Lifetime of a signed upload URL.', '26 §3.4');
select platform._seed_parameter('platform.signed_url_ttl_seconds', 'seconds', 'seconds', '60', 'Lifetime of a signed download URL (300 s for delivery files, 120 s on Restricted tier).', '35 R-071');
select platform._seed_parameter('platform.quarantine_hold_hours', 'int', 'hours', '72', 'A quarantined file is rejected after this long without a decision.', '26 §3.4');
select platform._seed_parameter('platform.change_proposal_ttl_hours', 'int', 'hours', '72', 'A pending two-person change proposal expires after this long.', '26 §2.2');
select platform._seed_parameter('platform.maintenance_notice_hours', 'int', 'hours', '72', 'Minimum notice before a maintenance window.', '26 §3.10', true);
select platform._seed_parameter('platform.job_max_attempts', 'int', null, '5', 'Retries of a failed job run before an alert.', '26 §3.2');
select platform._seed_parameter('platform.relay_attempts_alert', 'int', null, '5', 'Relay hand-off attempts before an alert.', '26 §4.1');
select platform._seed_parameter('platform.relay_lag_alert_seconds', 'seconds', 'seconds', '300', 'Oldest pending outbox row age that raises the lag alarm.', '26 §4.1');
select platform._seed_parameter('platform.ordering_retry_seconds', 'seconds', 'seconds', '30', 'Retry delay when the ordering guard defers an event.', '26 §4.1');
select platform._seed_parameter('platform.ordering_max_wait_seconds', 'seconds', 'seconds', '900', 'Longest wait of the ordering guard before proceeding.', '26 §4.1');
select platform._seed_parameter('platform.audit_export_max_days', 'int', 'days', '366', 'Longest range of one audit export.', '26 §5.1');
select platform._seed_parameter('platform.analytics_buffer_days', 'int', 'days', '7', 'Analytics events are kept this long after forwarding.', '26 §2.2');
select platform._seed_parameter('platform.postmortem_days', 'int', 'days', '5', 'Post-incident summary due after an incident longer than 30 minutes.', '26 §3.9');
select platform._seed_parameter('platform.contract_min_days', 'int', 'days', '7', 'Days a release must be in production before a contract migration.', '33 §6.2');
select platform._seed_parameter('platform.scan_max_minutes', 'int', 'minutes', '30', 'A file scanning longer than this raises an alert.', '26 §4.3');
select platform._seed_parameter('platform.archive_max_ratio', 'int', null, '100', 'Largest archive expansion ratio the structural scan accepts.', '26 §4.3');
select platform._seed_parameter('iam.step_up_max_age_seconds', 'seconds', 'seconds', '600', 'Recent-MFA window for step-up actions; modules may only be shorter.', '35 R-081');
select platform._seed_parameter('iam.otp_ttl_seconds', 'seconds', 'seconds', '900', 'Lifetime of a sign-in link and code (D-12 owns the value).', '35 R-084');
select platform._seed_parameter('iam.otp_max_attempts', 'int', null, '5', 'Wrong codes before a sign-in code is invalidated.', '10 §4.1');
select platform._seed_parameter('iam.mfa_max_attempts', 'int', null, '10', 'Wrong MFA codes before the lock.', '10 §4.2');
select platform._seed_parameter('iam.mfa_lock_minutes', 'int', 'minutes', '15', 'MFA lock after too many wrong codes.', '10 §4.2');
select platform._seed_parameter('iam.jwt_ttl_seconds', 'seconds', 'seconds', '600', 'Access-token lifetime bounding Realtime subscriptions.', '10 §4.3');
select platform._seed_parameter('iam.session_context_retention_days', 'int', 'days', '90', 'Ended session contexts are kept this long.', '10 §2.2');
select platform._seed_parameter('iam.lab_session_max_hours', 'int', 'hours', '12', 'Default lab session length when the org policy sets none (D-12 owns the value).', '35 R-084');
select platform._seed_parameter('iam.data_export_due_hours', 'int', 'hours', '48', 'A data export is ready within this many hours (E-49).', '10 §2.2', true);
select platform._seed_parameter('iam.data_export_link_days', 'int', 'days', '7', 'A ready data export can be downloaded for this many days.', '10 §2.2', true);
select platform._seed_parameter('iam.deletion_cooling_off_days', 'int', 'days', '7', 'Cooling-off before an account deletion runs (placeholder, D-23).', '10 Q-10-7', true);
select platform._seed_parameter('iam.erasure_confirmation_alert_hours', 'int', 'hours', '24', 'Missing eraser receipts after this long alert data_owner.', '35 R-123');

drop function platform._seed_parameter(text, text, text, jsonb, text, text, boolean);

select platform.apply_schema_ownership('platform');
