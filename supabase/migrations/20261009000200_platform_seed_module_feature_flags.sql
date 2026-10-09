-- module: platform
-- class: reference
-- forward-fix: flags are insert-or-ignore by key; rules change only through SetFeatureFlag (a new feature_flag_versions
-- row, 26 §4.8 item 4), never by editing a version.
--
-- The flag catalogue the module documents name (ADR-0029: platform.feature_flags is the only flag store), each with
-- version 1 holding its documented default. Unseeded keys already evaluated to the declared default (off), so this
-- changes no behaviour except where a document states the default is on.
--   10 §4 / §6   iam.lab_sso (off until the first lab asks, OI-2), iam.lab_api (off, L-17 is v1),
--                iam.phone_verification (off until an SMS provider is contracted)
--   11 §2.2      profile.background_checks (no default stated: off)
--   12 §10.3     vetting.ai_assist, vetting.ai_screening (D-76), vetting.screening_conversations (v1): off, off, off
--   13 §10       labs.workflow_designer (v1), labs.proctored_engagements (D-72 default no), labs.scope_price_band (MVP off)
--   14 §4        staffing.auto_offers (v1: off)
--   15 §10       work.paste_event_logging (off), work.outage_auto_credit (ON), work.code_critic (off), work.code_runner (v1: off)
--   17 §5 R-119  pay.payouts_enabled (kill switch; no default stated: off, so no money moves until a person turns it on
--                with SetFeatureFlag at launch) [decided in build]
--   24 §3.7      support.ai_answers (kill switch; no default stated: off until the founder's eval) [decided in build]
-- set_by_user_id is the nil UUID, as for every build-default config parameter version (20261008900100).

do $seed$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('iam.lab_sso',                     'iam',       'release',     false, 'Lab SAML SSO (10 §4.5; Supabase Pro, paid trigger 02 row 6).'),
      ('iam.lab_api',                     'iam',       'release',     false, 'Lab API keys (L-17, v1).'),
      ('iam.phone_verification',          'iam',       'release',     false, 'Phone contact-point verification; off until an SMS provider is contracted (10 §6, 02 row 34).'),
      ('profile.background_checks',       'profile',   'release',     false, 'Client-required background checks (11 §2.2, E-10).'),
      ('vetting.ai_assist',               'vetting',   'release',     false, 'Labelled AI-assist summaries for vetting reviewers (12 §3.6).'),
      ('vetting.ai_screening',            'vetting',   'release',     false, 'AI-assisted screening format (12 §3.7, D-76).'),
      ('vetting.screening_conversations', 'vetting',   'release',     false, 'Screening conversations (12 §3.7, v1).'),
      ('labs.workflow_designer',          'labs',      'release',     false, 'Workflow designer editing (L-06, v1).'),
      ('labs.proctored_engagements',      'labs',      'release',     false, 'Client-required proctoring disclosed on engagements (C9, D-72).'),
      ('labs.scope_price_band',           'labs',      'release',     false, 'Indicative price band in L-02 and SOW copy (13 Q-17, D-79).'),
      ('staffing.auto_offers',            'staffing',  'release',     false, 'Instant offers in matching order (E-17, v1).'),
      ('work.paste_event_logging',        'work',      'release',     false, 'Paste-event count logging, only if D-06 keeps it and M-11 discloses it first (C9).'),
      ('work.outage_auto_credit',         'work',      'kill_switch', true,  'Automatic outage time credit (15 §4, D-35); off disables the handler.'),
      ('work.code_critic',                'work',      'release',     false, 'AI critic in the workspace (W-04, v1; off per practitioner by default).'),
      ('work.code_runner',                'work',      'release',     false, 'Code runner in the workspace (v1).'),
      ('pay.payouts_enabled',             'pay',       'kill_switch', false, 'Payout kill switch (35 R-119): off, runs wait with PAY.PAYOUTS_PAUSED and late-pay compensation still applies.'),
      ('support.ai_answers',              'support',   'kill_switch', false, 'AI-drafted support answers (24 §3.7); switched off by support.ai_spend_check at the hard cap.')
    ) as t(key, owner_module, kind, default_on, description)
  loop
    v_id := null;
    insert into platform.feature_flags (key, owner_module, kind, description)
    values (r.key, r.owner_module, r.kind, r.description)
    on conflict (key) do nothing
    returning id into v_id;
    if v_id is not null then
      insert into platform.feature_flag_versions (flag_id, version_no, rules, reason, set_by_user_id)
      values (v_id, 1, jsonb_build_object('default', r.default_on), 'Build default from the module document',
              '00000000-0000-0000-0000-000000000000');
    end if;
  end loop;
end
$seed$;
