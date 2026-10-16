/**
 * The seeded world every journey starts from: `32` §12.3 "Each journey becomes one end-to-end suite in `33`
 * (seeded tenant, practitioner and staff; outbox drained synchronously in tests; providers faked through their
 * ports)".
 *
 * It is built by REAL commands on the composition root's registries, in the order `32` §4 gives for the lab
 * lifecycle, because that is also journey 2's first half and journey 1 cannot start without it: a listing needs
 * an opened engagement, an opened engagement needs a signed SOW and an effective Standard, a qualification needs
 * a published rate method, and nothing at all can be engaged until a jurisdiction is listed.
 *
 * It is built ONCE per run and shared, which is why it is a module-level promise and why `test:journeys` runs the
 * files in one worker (`--no-file-parallelism --poolOptions.threads.singleThread`): building it is the expensive
 * part of a journey, and the seven suites differ only in what they do to it afterwards. Each suite that mutates a
 * person's standing, pay or account creates its own practitioner, so no suite can change another's subject.
 *
 * Where a step here is itself a hand-off or an assertion of journey 2, `j2_lab_lifecycle.test.ts` asserts it; this
 * file only reports. Where a step cannot complete, it throws with the command's own error code, and the suite
 * that needed it reports where the journey stopped rather than skipping silently.
 */
import * as content from '@pantheons/content';
import * as iam from '@pantheons/iam';
import * as labs from '@pantheons/labs';
import * as profile from '@pantheons/profile';
import * as record from '@pantheons/record';
import * as staffing from '@pantheons/staffing';
import * as vetting from '@pantheons/vetting';
import * as work from '@pantheons/work';
import type { ActorContext, CommandDefinition, StaffRole } from '@pantheons/kernel';
import { createJourney, must, report, sha256Hex, stableId, type Journey } from './_harness';

/** Reference data from `20261009110000_profile_seed_parameters_and_taxonomy_v1`. */
export const FIELD_INTERNAL_MEDICINE = '0192f2b0-0000-7000-8000-000000000111';

export const PAIRWISE_CONFIG = {
  questions: [
    { key: 'choice', kind: 'preference_choice', label: 'Which response follows the Standard better?', options: ['A', 'B'], allow_tie: true },
    { key: 'reason', kind: 'free_text', label: 'Why?', min_words: 3, suggested_min_words: 30, suggested_max_words: 80 },
  ],
};

export const ANSWERS = { choice: 'A', reason: 'Sample reasoning that cites the sample clause and explains the sample preference.' };

export const itemContent = (n: number) => ({
  schema: 'item-content/1' as const,
  prompt: { kind: 'prose' as const, text: `Sample prompt ${n}: which response states the review rule more accurately?` },
  artefacts: [
    { key: 'A', kind: 'markdown' as const, text: `Sample response A for sample item ${n}.` },
    { key: 'B', kind: 'markdown' as const, text: `Sample response B for sample item ${n}.` },
  ],
});

// ---- Personas -------------------------------------------------------------------------------------------------

export interface Persona {
  readonly key: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly email: string;
  readonly displayName: string;
  readonly emailSha256: string;
  practitionerId?: string;
  actor: ActorContext;
}

export interface PersonaSpec {
  readonly key: string;
  readonly displayName: string;
  readonly host: 'app' | 'labs' | 'ops';
  readonly staffRoles?: readonly StaffRole[];
  readonly team?: string;
  /** Lab members: no MVP command creates a lab membership, so sign-in is skipped and the session written. */
  readonly skipSignIn?: boolean;
  readonly labOrgId?: string;
  /**
   * `true` leaves `iam.CompleteSignIn` to the caller, so an application intent can exist BEFORE the account does
   * — which is journey 1's order (`32` §3.2) and the only order in which the conversion hand-off can run. See
   * `signIn` below.
   */
  readonly deferSignIn?: boolean;
}

const EMPTY_UUID = '00000000-0000-0000-0000-000000000000';

/**
 * `auth.users` is GoTrue's table and no Pantheons command owns it, so it is inserted directly (the only raw write
 * in this file besides staff rows, lab memberships and lab API keys, which 10 §2 leaves to A-24 by hand). The
 * token columns are written as `''` rather than NULL because GoTrue scans them into Go strings.
 */
export async function createPersona(j: Journey, spec: PersonaSpec, tag: string): Promise<Persona> {
  const userId = stableId(j.seed, `user:${spec.key}:${tag}`);
  const sessionId = stableId(j.seed, `session:${spec.key}:${tag}`);
  const email = `canary-${spec.key}-${tag}@example.test`;
  const emailSha256 = await sha256Hex(email);

  await j.sql(`delete from auth.users where email = $1 and id <> $2 and email like 'canary-%@example.test'`, [email, userId]);
  await j.sql(
    `insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at,
        raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous,
        confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current,
        phone_change, phone_change_token, reauthentication_token)
       values ($1, $2, 'authenticated', 'authenticated', $3, now(), now(), now(),
        '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, false, false,
        '', '', '', '', '', '', '', '')
       on conflict (id) do update set email = excluded.email,
         email_confirmed_at = coalesce(auth.users.email_confirmed_at, excluded.email_confirmed_at)`,
    [userId, EMPTY_UUID, email],
  );

  if (spec.staffRoles?.length) {
    await j.sql(
      `insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held)
         values ($1, 'ops', now(), now(), array['staff']) on conflict (id) do nothing`,
      [userId],
    );
    await j.sql(
      `insert into iam.staff_members (user_id, display_name, team, status, started_on, is_external)
         values ($1, $2, $3, 'active', current_date, false)
         on conflict (user_id) do update set status = 'active', display_name = excluded.display_name`,
      [userId, `Sample ${spec.displayName}`, spec.team ?? 'delivery'],
    );
    for (const role of spec.staffRoles) {
      await j.sql(
        `insert into iam.access_grants (staff_member_id, role_id, client_scope, client_lab_org_ids, field_scope, field_ids,
             starts_at, expires_at, decision_record_id, recorded_by)
           select sm.id, r.id, 'all', array[]::uuid[], 'all', array[]::uuid[], now() - interval '1 minute',
                  now() + interval '365 days', gen_random_uuid(), sm.user_id
             from iam.staff_members sm, iam.roles r
            where sm.user_id = $1 and r.code = $2
              and not exists (select 1 from iam.access_grants g where g.staff_member_id = sm.id and g.role_id = r.id and g.expires_at > now())`,
        [userId, role],
      );
    }
  }

  const persona: Persona = {
    key: spec.key,
    userId,
    sessionId,
    email,
    displayName: `Sample ${spec.displayName}`,
    emailSha256,
    actor: { kind: 'anonymous', userId: null, correlationId: j.newId(), locale: 'en', timeZone: 'UTC' },
  };

  if (spec.skipSignIn) {
    await j.sql(
      `insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held)
         values ($1, $2, now(), now(), array['lab_member']) on conflict (id) do nothing`,
      [userId, spec.host],
    );
    await j.sql(
      `insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at, lab_org_id)
         values ($1, $2, 'lab_member', $3, 'email_code', 'aal2', now(), now() + interval '12 hours', now() + interval '30 days', $4)
         on conflict (session_id) do update set lab_org_id = excluded.lab_org_id`,
      [sessionId, userId, spec.host, spec.labOrgId ?? null],
    );
    persona.actor = { kind: 'lab_member', userId, labOrgId: spec.labOrgId ?? '', sessionId, aal: 'aal2', correlationId: j.newId(), locale: 'en', timeZone: 'UTC' } as ActorContext;
    return persona;
  }

  if (spec.deferSignIn !== true) await signIn(j, persona, spec);
  return persona;
}

/**
 * The real `iam.CompleteSignIn`, which is what emits `iam.user.created` — §3.12 row 1's producer. Held back for a
 * practitioner persona so the journey can run in `32` §3.2's order: intent first, account second, conversion by
 * the `profile.practitioner.created` hand-off.
 */
export async function signIn(j: Journey, persona: Persona, spec: PersonaSpec): Promise<void> {
  const existing = await j.sql<{ session_id: string }>(`select session_id from iam.session_contexts where session_id = $1`, [persona.sessionId]);
  if (existing.length === 0) {
    must(
      `iam.CompleteSignIn(${spec.key})`,
      await j.command(iam.CompleteSignIn, j.anonymous(), {
        host: spec.host,
        userId: persona.userId,
        sessionId: persona.sessionId,
        aal: spec.host === 'ops' ? 'aal2' : 'aal1',
        authMethod: 'email_code',
        emailNormalised: persona.email,
        emailSha256: persona.emailSha256,
        attemptId: null,
        deviceLabel: null,
        deviceSha256: null,
        locale: 'en',
        timeZone: 'UTC',
      }),
    );
  }
  persona.actor = spec.staffRoles?.length
    ? { kind: 'staff', userId: persona.userId, staffRoles: [...spec.staffRoles], sessionId: persona.sessionId, aal: 'aal2', correlationId: j.newId(), locale: 'en', timeZone: 'UTC' }
    : { kind: 'practitioner', userId: persona.userId, practitionerId: '', sessionId: persona.sessionId, aal: 'aal1', correlationId: j.newId(), locale: 'en', timeZone: 'UTC' };
}

/** Binds the practitioner id the `iam.user.created` → `profile.CreatePractitioner` hand-off produced. */
export async function bindPractitioner(j: Journey, persona: Persona): Promise<string | null> {
  let rows = await j.sql<{ id: string }>(`select id from profile.practitioners where user_id = $1`, [persona.userId]);
  if (rows.length === 0) {
    const created = await j.command(profile.CreatePractitioner, j.systemActor('profile.create_practitioner'), { userId: persona.userId, locale: 'en', timeZone: 'UTC' });
    if (!created.ok) return null;
    rows = await j.sql<{ id: string }>(`select id from profile.practitioners where user_id = $1`, [persona.userId]);
  }
  const id = rows[0]?.id ?? null;
  if (id !== null) {
    persona.practitionerId = id;
    persona.actor = { ...persona.actor, kind: 'practitioner', practitionerId: id } as ActorContext;
  }
  return id;
}

/**
 * Staff permissions never apply below `aal2` (10 §4.1, I-10-05) and `iam.eligible_staff_rows` enforces it with
 * `mfa_enrolled_at is not null`, so without this every two-person control in the world is unsatisfiable:
 * `iam.ListEligibleStaff` returns nobody for every permission.
 */
export async function enrolStaffMfa(j: Journey, personas: readonly Persona[]): Promise<void> {
  for (const persona of personas) {
    if (persona.actor.kind !== 'staff') continue;
    const hashes = Array.from({ length: 10 }, (_, i) => stableId(j.seed, `recovery:${persona.userId}:${i}`).replace(/-/g, '').padEnd(64, '0').slice(0, 64));
    await j.command(iam.EnrollMfaFactor as unknown as CommandDefinition<string, never, unknown>, persona.actor, {
      factorId: j.newId(),
      sessionAal: 'aal2',
      recoveryCodeSha256s: hashes,
    } as never);
  }
}

// ---- The world ------------------------------------------------------------------------------------------------

export interface World {
  readonly j: Journey;
  readonly tag: string;
  /** Mutable on purpose: `buildReferees` adds its two personas after the engagement they apply to exists. */
  readonly personas: Record<string, Persona>;
  readonly labOrgId: string;
  readonly projectId: string;
  readonly standardId: string;
  readonly standardVersionId: string;
  readonly standardClauseId: string;
  readonly standardReleaseId: string;
  readonly sowVersionId: string;
  readonly engagementId: string;
  readonly listingSlug: string;
  readonly panelId: string;
  readonly rateMethodVersionId: string;
  readonly briefTypeVersionId: string;
  readonly qualificationId: string;
  readonly qualConfigVersionId: string;
  readonly prodConfigVersionId: string;
  readonly qualItemIds: readonly string[];
  readonly prodItemIds: readonly string[];
  readonly agreementVersionId: string;
  /**
   * Defects the world hit while building itself, by key, each holding the command's own refusal. A suite that
   * needs one of these reports it by name instead of failing on a symptom ten commands later.
   */
  readonly blockers: Record<string, string>;
}

let worldPromise: Promise<World> | undefined;

/** The shared world, built once per run. */
export function getWorld(): Promise<World> {
  worldPromise ??= buildWorld();
  return worldPromise;
}

const SOW_BODY = {
  clauses: [
    { clause_key: 'scope', section: 'scope' as const, heading: 'Scope', legal_text: 'Pantheons AI provides preference comparison work on the sample items of this sample project. The brief type is the pairwise comparison named in the project scope, judged against the Standard version in force for the project.', plain_summary: 'We compare two sample responses per item and say which one follows the Standard better.' },
    { clause_key: 'panel-requirements', section: 'panel_requirements' as const, heading: 'Panel requirements', legal_text: 'The panel is drawn from practitioners verified in the field recorded in the project scope, each holding a current practice declaration and the credential requirements recorded there. Verification is by document review against the issuing register.', plain_summary: 'Everyone on the panel is verified in the field the scope names, and still practising.' },
    { clause_key: 'quality', section: 'quality' as const, heading: 'Quality', legal_text: 'A delivery is accepted when it meets the agreement coefficient and the reference verdict accuracy recorded in this document. A batch that does not meet them is reworked at our cost and redelivered.', plain_summary: 'We state the bar, and we rework a batch that misses it at our own cost.' },
    { clause_key: 'standards-governance', section: 'standards_governance' as const, heading: 'Standards governance', legal_text: 'The lab may change the Standard by approving and releasing a new version. Practitioners receive the published reason and a grace period before a released version applies to new briefs, and work already open stays on the version it was pinned to.', plain_summary: 'Standard changes are announced with a reason and a grace period, and never applied backwards.' },
    { clause_key: 'security-data', section: 'security_data' as const, heading: 'Security and data', legal_text: 'Project content is held at the security tier and in the data region recorded for the project, segregated from every other tenant, and deleted after the content retention period stated in this document. A security incident affecting project content is reported to the lab within the breach notice window stated here.', plain_summary: 'Your content stays in its own tenant, in the stated region, and is deleted on the stated clock.' },
    { clause_key: 'practitioner-terms', section: 'practitioner_terms' as const, heading: 'Practitioner terms', legal_text: 'Practitioners receive at least the notice days stated in this document before an engagement ends, and wind-down pay for any shortfall. Their rate is locked for the engagement and is never reduced. Work time is counted from focused time on an open brief; no screen capture, camera or keystroke recording is used.', plain_summary: 'Notice, wind-down pay, a locked rate, and no surveillance of the person.' },
    { clause_key: 'commercials', section: 'commercials' as const, heading: 'Commercials', legal_text: 'The lab pays the unit prices recorded in this document, invoiced on the stated cadence and due within the stated payment terms in days. An invoice dispute never changes what a practitioner is paid.', plain_summary: 'Unit prices, monthly invoices, and practitioner pay that is independent of your invoice.' },
    { clause_key: 'ending-early', section: 'ending_early' as const, heading: 'Ending the project early', legal_text: 'If the lab ends the project with less notice than the practitioner notice period stated in this document, the wind-down pay estimated here becomes payable for the panel then in place, billed as stated in the wind-down billing term.', plain_summary: 'Ending early with short notice costs wind-down pay for the panel in place, as estimated here.' },
    { clause_key: 'provenance-ip', section: 'provenance_ip' as const, heading: 'Provenance and IP', legal_text: 'Each practitioner warrants that submitted work is their own and contains no material belonging to a former employer or client. Dataset documentation stating method, panel composition and Standard version is delivered with each batch.', plain_summary: 'Work is original, and each batch arrives with its documentation.' },
  ],
};

async function buildWorld(): Promise<World> {
  const seed = process.env['PANTHEONS_JOURNEY_SEED'] ?? 'pantheons-journeys-v1';
  // A run tag keeps the natural keys (addresses, slugs) of one run apart from another's on a shared database.
  const tag = (process.env['PANTHEONS_JOURNEY_TAG'] ?? Date.now().toString(36)).slice(-8);
  const j = await createJourney({ seed: `${seed}:${tag}` });
  report(`  world: seed ${seed}, tag ${tag}`);

  const specs: readonly PersonaSpec[] = [
    { key: 'vetting-reviewer', displayName: 'Vetting Reviewer', host: 'ops', staffRoles: ['vetting_reviewer'], team: 'vetting' },
    { key: 'supply-ops', displayName: 'Supply Ops', host: 'ops', staffRoles: ['supply_ops', 'delivery_lead', 'qa_lead', 'data_owner'], team: 'delivery' },
    { key: 'finance-preparer', displayName: 'Finance Preparer', host: 'ops', staffRoles: ['finance_preparer'], team: 'finance' },
    { key: 'finance-one', displayName: 'Finance Approver One', host: 'ops', staffRoles: ['finance_approver'], team: 'finance' },
    { key: 'finance-two', displayName: 'Finance Approver Two', host: 'ops', staffRoles: ['finance_approver'], team: 'finance' },
    { key: 'content-designer', displayName: 'Content Designer', host: 'ops', staffRoles: ['content_designer', 'legal_approver'], team: 'content' },
    { key: 'trust-lead', displayName: 'Trust and Safety Lead', host: 'ops', staffRoles: ['ts_lead', 'delivery_lead', 'appeals_reviewer'], team: 'trust_safety' },
    { key: 'appeals-reviewer', displayName: 'Appeals Reviewer', host: 'ops', staffRoles: ['appeals_reviewer'], team: 'appeals' },
  ];
  const personas: Record<string, Persona> = {};
  for (const spec of specs) personas[spec.key] = await createPersona(j, spec, tag);
  await enrolStaffMfa(j, Object.values(personas));
  await j.drainOutbox();
  const p = (key: string): Persona => {
    const persona = personas[key];
    if (!persona) throw new Error(`no persona ${key}`);
    return persona;
  };

  // ---- Commitment parameters (25 §3.9): every command that reads one fails PARAMETER_MISSING until two people
  //      from different sign-off functions approve the value the migration proposed.
  const ownerFor: Readonly<Record<string, string>> = { ops: 'supply-ops', legal: 'content-designer', finance: 'finance-one' };
  const approverFor: Readonly<Record<string, string>> = { ops: 'content-designer', legal: 'finance-one', finance: 'content-designer' };
  // The owner is re-set when it is not one of THIS run's personas: a database that already holds another run's
  // approvals names an owner whose staff row is gone, and `ApproveCommitmentParameter` then refuses every row
  // with OPS.SECOND_APPROVER_REQUIRED (which is how a re-run on a used database looks).
  const commitments = await j.sql<{ code: string; owner_function: string; owner_user_id: string | null }>(
    `select c.code, c.owner_function, sm.user_id as owner_user_id from ops.commitments c
       left join iam.staff_members sm on sm.id = c.owner_staff_id
       where exists (select 1 from ops.commitment_parameters p where p.commitment_id = c.id and p.status = 'proposed')
       order by c.code`,
  );
  for (const c of commitments) {
    const ownerKey = ownerFor[c.owner_function];
    if (ownerKey === undefined || c.owner_user_id === p(ownerKey).userId) continue;
    await j.call('ops.SetCommitmentOwner', p('supply-ops').actor, {
      code: c.code,
      ownerUserId: p(ownerKey).userId,
      reasoning: `Sample seeded owner for ${c.code}: the journey's staff persona for the ${c.owner_function} function, so its parameters have a named owner.`,
      secondApproverUserId: p('content-designer').userId,
      idempotencyKey: stableId(j.seed, `owner:${c.code}`),
    });
  }
  const proposed = await j.sql<{ param_key: string; value: unknown; value_type: string; unit_key: string | null; allowed_values: unknown; owner_function: string }>(
    `select p.param_key, p.value, p.value_type, p.unit_key, p.allowed_values, c.owner_function
       from ops.commitment_parameters p join ops.commitments c on c.id = p.commitment_id
      where p.status = 'proposed' order by p.param_key`,
  );
  let approved = 0;
  const paramFailures: string[] = [];
  for (const row of proposed) {
    const ownerKey = ownerFor[row.owner_function];
    const approverKey = approverFor[row.owner_function];
    if (ownerKey === undefined || approverKey === undefined) continue;
    const set = await j.call('ops.SetCommitmentParameter', p(ownerKey).actor, {
      paramKey: row.param_key,
      value: row.value,
      valueType: row.value_type,
      ...(row.unit_key !== null ? { unitKey: row.unit_key } : {}),
      ...(Array.isArray(row.allowed_values) && row.allowed_values.length > 0 ? { allowedValues: row.allowed_values } : {}),
      effectiveFrom: new Date(Date.parse(j.clock.peek()) + 30_000).toISOString(),
      rationale: `Sample journey proposal of the value already proposed for ${row.param_key}, so the world has an effective value for it.`,
    });
    if (!set.ok) {
      paramFailures.push(`SetCommitmentParameter(${row.param_key}) → ${set.error.code}${set.error.details ? ` ${JSON.stringify(set.error.details)}` : ''}`);
      continue;
    }
    const ok = await j.call('ops.ApproveCommitmentParameter', p(approverKey).actor, {
      parameterId: (set.value as { parameterId: string }).parameterId,
      reasoning: `Sample second-person approval of ${row.param_key} by a persona from a different sign-off function, exercising the two-person control.`,
    });
    if (ok.ok) approved += 1;
    else paramFailures.push(`ApproveCommitmentParameter(${row.param_key}) → ${ok.error.code}${ok.error.details ? ` ${JSON.stringify(ok.error.details)}` : ''}`);
  }
  // The approved values are effective a little ahead, so the injected clock moves past the latest one — read back
  // out of the DATABASE, never computed from the Node clock (working agreement, hazard 1).
  const latest = await j.sql<{ epoch: string | null }>(`select extract(epoch from max(effective_from))::text as epoch from ops.commitment_parameters where status = 'approved'`);
  if (latest[0]?.epoch != null) {
    const gap = Number(latest[0].epoch) * 1000 + 1_000 - Date.parse(j.clock.peek());
    if (gap > 0) j.clock.advance(gap);
  }
  await j.drainOutbox();
  report(`  world: ${approved}/${proposed.length} commitment parameters approved by two people`);
  for (const f of paramFailures.slice(0, 6)) report(`  world: [commitment parameter] ${f}`);
  if (approved === 0) {
    throw new Error(
      'no commitment parameter could be approved, so every command that reads one fails PLATFORM.PARAMETER_MISSING. ' +
        'OPS.SECOND_APPROVER_REQUIRED on every row usually means this database already holds another run\'s ' +
        'approvals, whose owner personas are gone: the journey suites want a database with the migrations and ' +
        `nothing else. First failures: ${paramFailures.slice(0, 3).join('; ') || 'none attempted'}`,
    );
  }

  // ---- The practitioner agreement (C19: the apply form cites the version in force).
  const [staffRow] = await j.sql<{ id: string }>(`select id from iam.staff_members where user_id = $1`, [p('content-designer').userId]);
  if (!staffRow) throw new Error('the content designer has no iam.staff_members row');
  await j.sql(
    `insert into content.legal_documents (key, page_id, route, audience, hub_group, owner_staff_id)
       values ('practitioner_agreement', 'S-15', '/legal/practitioner-agreement', 'practitioners', 'practitioners', $1)
       on conflict (key) do update set owner_staff_id = excluded.owner_staff_id`,
    [staffRow.id],
  );
  let [agreement] = await j.sql<{ id: string }>(
    `select v.id from content.legal_document_versions v join content.legal_documents d on d.id = v.legal_document_id
       where d.key = 'practitioner_agreement' order by v.effective_on desc limit 1`,
  );
  if (!agreement) {
    must(
      'content.PublishLegalDocumentVersion(practitioner_agreement)',
      await j.command(content.PublishLegalDocumentVersion, p('content-designer').actor, {
        legalDocumentKey: 'practitioner_agreement',
        versionLabel: 'v1.0',
        effectiveOn: new Date(Date.parse(j.clock.peek()) - 86_400_000).toISOString().slice(0, 10),
        isMaterial: true,
        nonMaterialReason: null,
        plainSummary: ['Sample summary line one.', 'Sample summary line two.'],
        changeSummary: 'Sample initial version for the journey world.',
        sourceSha256: j.prngHex(64),
        gitCommitSha: j.prngHex(40),
        approvedByStaffId: staffRow.id,
        reasonCode: 'material_change',
        reasoning: 'Sample journey practitioner agreement version, so the apply form can cite the version in force as C19 requires.',
      }),
    );
    await j.command(content.ApplyEffectiveLegalVersions, j.systemActor('content.apply_effective_legal_versions'), { batchSize: 50 });
    await j.drainOutbox();
    [agreement] = await j.sql<{ id: string }>(
      `select v.id from content.legal_document_versions v join content.legal_documents d on d.id = v.legal_document_id
         where d.key = 'practitioner_agreement' order by v.effective_on desc limit 1`,
    );
  }
  if (!agreement) throw new Error('no content.legal_document_versions row for practitioner_agreement');

  // ---- A listed jurisdiction. `labs.DefineEngagement` refuses LABS.COUNTRY_NOT_ELIGIBLE for every country
  //      until one is published, and no migration seeds one (90 §M4).
  const [listed] = await j.sql<{ eligibility: string }>(
    `select eligibility from vetting.jurisdiction_eligibility where country_code = 'GB' and region_code is null and status = 'current'`,
  );
  if (!listed) {
    must(
      'vetting.SetJurisdictionEligibility(GB)',
      await j.command(vetting.SetJurisdictionEligibility, p('content-designer').actor, {
        countryCode: 'GB',
        regionCode: null,
        eligibility: 'eligible',
        reasonCategory: null,
        expectedOn: null,
        publicNoteKey: null,
        waitlistAllowed: true,
        contractingEntityRef: null,
        reasonCode: 'ELIGIBILITY/jurisdiction_set',
        reasoning:
          'Sample journey listing of the United Kingdom as eligible on a local database, so the world can define an engagement at all. The contracting entity is a UK company (D-02, ADR-0015); a real listing needs the C20 classification opinion for the jurisdiction.',
      }),
    );
    await j.drainOutbox();
  }

  // ---- Lab org, project, Standard (journey 2 §4.2–§4.4).
  const project = must(
    'labs.CreateProject',
    await j.command(labs.CreateProject, p('supply-ops').actor, {
      newTenant: { name: `Sample Lab ${tag}`, sectorLabel: 'frontier_lab', dataRegion: 'eu' },
      name: 'Sample preference project',
      codeName: `SAMPLE-${tag.toUpperCase()}`,
      securityTier: 'standard',
      timeZone: 'UTC',
      withScope: true,
    }),
  ) as unknown as { projectId: string; labOrgId: string };
  await j.drainOutbox();

  const drafted = must(
    'labs.DraftStandardVersion',
    await j.command(labs.DraftStandardVersion, p('supply-ops').actor, {
      newStandard: { projectId: project.projectId, title: 'Sample Standard', slug: `sample-standard-${tag}`, fieldId: FIELD_INTERNAL_MEDICINE },
    }),
  ) as unknown as { standardId: string; standardVersionId: string };
  const clause = must(
    'labs.SaveStandardClause',
    await j.command(labs.SaveStandardClause, p('supply-ops').actor, {
      standardVersionId: drafted.standardVersionId,
      clauseKey: 'c-1',
      number: '§1',
      kind: 'criterion',
      title: 'Sample criterion',
      body: {
        normative: [{ level: 'must' as const, text: 'Prefer the response that states the sample rule accurately.' }],
        scoreOptions: [
          { score: 0, descriptor: 'Sample: neither sample response states the sample rule accurately.' },
          { score: 1, descriptor: 'Sample: one sample response states the sample rule accurately.' },
        ],
      },
      sortOrder: 1,
    }),
  ) as unknown as { clauseKey: string };
  const [clauseRow] = await j.sql<{ id: string }>(`select id from labs.standard_clauses where standard_version_id = $1 and clause_key = $2`, [drafted.standardVersionId, clause.clauseKey]);
  if (!clauseRow) throw new Error('labs.SaveStandardClause wrote no labs.standard_clauses row');
  must('labs.SubmitStandardVersionForApproval', await j.command(labs.SubmitStandardVersionForApproval, p('supply-ops').actor, { standardVersionId: drafted.standardVersionId, proposedChangeType: 'initial', changeSummary: 'Sample initial Standard.' }));
  const [hash] = await j.sql<{ content_sha256: string | null }>(`select content_sha256 from labs.standard_versions where id = $1`, [drafted.standardVersionId]);
  const sha = hash?.content_sha256;
  if (sha == null) throw new Error('labs.SubmitStandardVersionForApproval left content_sha256 null, so no approval can bind to it');

  personas['lab-admin'] = await createPersona(j, { key: 'lab-admin', displayName: 'Lab Admin', host: 'labs', skipSignIn: true, labOrgId: project.labOrgId }, tag);
  await j.sql(
    `insert into iam.lab_memberships (lab_org_id, user_id, role_id, project_scope, status, joined_at)
       select $1, $2, r.id, 'all', 'active', now() from iam.roles r where r.code = 'lab_admin' on conflict do nothing`,
    [project.labOrgId, p('lab-admin').userId],
  );
  const labActor = { ...p('lab-admin').actor, kind: 'lab_member' as const, labOrgId: project.labOrgId } as ActorContext;
  must('labs.ApproveStandardVersion(lab)', await j.command(labs.ApproveStandardVersion, labActor, { standardVersionId: drafted.standardVersionId, decision: 'approved', contentSha256: sha }));
  must('labs.ApproveStandardVersion(platform)', await j.command(labs.ApproveStandardVersion, p('supply-ops').actor, { standardVersionId: drafted.standardVersionId, decision: 'approved', contentSha256: sha }));
  const release = must(
    'labs.PublishStandardRelease',
    await j.command(labs.PublishStandardRelease, p('supply-ops').actor, {
      standardVersionId: drafted.standardVersionId,
      changeType: 'initial',
      reasonForPractitioners: 'Sample initial release of the sample Standard.',
      reasoning: 'Sample journey initial release of the sample Standard, so the world has an effective Standard version.',
      secondApproverUserId: p('vetting-reviewer').userId,
    }),
  ) as unknown as { standardReleaseId: string };
  await j.command(labs.MakeReleaseEffective, j.systemActor('labs.make_release_effective'), { standardReleaseId: release.standardReleaseId });
  await j.drainOutbox();

  // ---- Scope, SOW and both signatures (§4.3): the only path from `scoping` to `panel_forming`.
  const sowVersionId = await contractProject(j, {
    projectId: project.projectId,
    labActor,
    deliveryLeadActor: p('supply-ops').actor,
    companySignatoryActor: p('content-designer').actor,
    plannedStartOn: new Date(Date.parse(j.clock.peek()) + 86_400_000).toISOString().slice(0, 10),
    plannedEndOn: new Date(Date.parse(j.clock.peek()) + 90 * 86_400_000).toISOString().slice(0, 10),
  });
  await j.drainOutbox();

  // ---- The rate method (C17/C18: the published pay method), with cards for every paid activity the journey uses.
  const card = (paySubject: string, level: string | null = null) => ({ paySubject, level, payLocationGroup: 'global', rateMinor: '9500', rateUnit: 'hour', currency: 'GBP', estimateMinSeconds: 600, estimateMaxSeconds: 1080, capSeconds: 3600 });
  const method = must(
    'pay.DraftRateMethodVersion',
    await j.call('pay.DraftRateMethodVersion', p('finance-preparer').actor, {
      // `methodKey` is `/^[a-z_]{3,40}$/`, so it cannot carry the run tag; one rate method per database is enough.
      methodKey: 'journey_method',
      methodName: 'Sample rate method',
      locationPolicy: 'parity',
      overrunCapKind: 'multiple_of_estimate_max',
      overrunCapMultipleBps: 20_000,
      // The three paid activities the journey uses, plus one card per LEVEL above `practitioner`:
      // `record.PublishLevelCriteria` refuses `RECORD.PAY_STEP_MISSING` unless 17's published pay sheet carries a
      // card for the level being priced (`modules/record/src/commands/publish-level-criteria.ts:44`), and only
      // `practitioner` is exempt. Without them the 19 ladder cannot be published at all, so there is no Referee.
      cards: [card('qualification'), card('pairwise'), card('referee_review'), card('pairwise', 'senior_practitioner'), card('pairwise', 'referee')],
    }),
  ) as { rateMethodVersionId: string };
  must('pay.SubmitRateMethodForApproval', await j.call('pay.SubmitRateMethodForApproval', p('finance-preparer').actor, { rateMethodVersionId: method.rateMethodVersionId }));
  must(
    'pay.PublishRateMethodVersion',
    await j.call('pay.PublishRateMethodVersion', p('finance-one').actor, {
      rateMethodVersionId: method.rateMethodVersionId,
      secondApproverUserId: p('finance-two').userId,
      reasoning: 'Sample journey rate method version, with cards for qualification, pairwise and referee review time.',
    }),
  );
  await j.drainOutbox();

  // ---- Brief types.
  must('work.SyncBriefTypeRegistry', await j.command(work.SyncBriefTypeRegistry, j.systemActor('work.sync_brief_type_registry'), { release: 'journeys', dryRun: false }));
  const [btv] = await j.sql<{ id: string; status: string }>(
    `select v.id, v.status from work.brief_type_versions v join work.brief_types t on t.id = v.brief_type_id where t.code = 'pairwise' and v.release = 'journeys'`,
  );
  if (!btv) throw new Error('work.SyncBriefTypeRegistry registered no pairwise version');
  if (btv.status !== 'active') must('work.ActivateBriefTypeVersion', await j.command(work.ActivateBriefTypeVersion, p('supply-ops').actor, { versionId: btv.id }));
  await j.drainOutbox();

  // ---- Engagement, public listing, panel with open intake (§4.5).
  const engagement = must(
    'labs.DefineEngagement',
    await j.command(labs.DefineEngagement, p('supply-ops').actor, {
      projectId: project.projectId,
      title: 'Sample preference review engagement',
      summary: 'Sample engagement: compare two sample responses against a sample Standard.',
      briefTypeCodes: ['pairwise'],
      requirements: { fieldIds: [FIELD_INTERNAL_MEDICINE] },
      standardId: drafted.standardId,
      level: 'practitioner',
      payLocationGroup: 'global',
      rateMinor: '9500',
      rateUnit: 'hour',
      currency: 'GBP',
      hoursPerWeekMin: 5,
      hoursPerWeekMax: 20,
      expectedStartOn: new Date(Date.parse(j.clock.peek()) + 86_400_000).toISOString().slice(0, 10),
      expectedEndOn: new Date(Date.parse(j.clock.peek()) + 90 * 86_400_000).toISOString().slice(0, 10),
      timeZone: 'UTC',
      noticeDays: 14,
      monitoringPolicy: 'output_only',
      sectorLabel: 'frontier_lab',
      eligibleCountryCodes: ['GB'],
      placesCount: 4,
      listing: {
        slug: `sample-preference-review-${tag}`,
        description: {
          what_youll_do: 'Compare two sample responses and say which follows the sample Standard better, with a short reason.',
          good_verdict: 'A good verdict names the clause it relies on and explains the difference in one short paragraph.',
          who_for: 'Sample practitioners in sample internal medicine.',
          how_reviewed: 'A Referee reviews a sample of submissions against the same Standard.',
          timeline: 'Sample engagement, about 90 days.',
          when_it_ends: 'Fourteen days of notice, and paid for work already done.',
        },
        isIndexable: true,
        showPlacesCount: true,
      },
    }),
  ) as unknown as { engagementId: string };
  must('labs.OpenEngagement', await j.command(labs.OpenEngagement, p('supply-ops').actor, { engagementId: engagement.engagementId }));
  await j.drainOutbox();

  // One panel per field (14 §2.2), so a database that already holds one is adopted rather than collided with.
  const [existingPanel] = await j.sql<{ id: string }>(`select id from staffing.panels where field_id = $1 limit 1`, [FIELD_INTERNAL_MEDICINE]);
  const panel = existingPanel
    ? { panelId: existingPanel.id }
    : (must(
        'staffing.CreatePanel',
        await j.command(staffing.CreatePanel, p('supply-ops').actor, { fieldId: FIELD_INTERNAL_MEDICINE, slug: `sample-internal-medicine-${tag}`, displayNameKey: 'panel.sample_internal_medicine', isListed: true }),
      ) as unknown as { panelId: string });
  // Intake cannot simply be set: `waitlist_only → open` needs `forecast_status = 'current'`, and only the job
  // `staffing.compute_demand_forecasts` reaches it (14 §3.3); a new panel has no `h_med`, so the forecast
  // recommends 0 places and any `places_set > 0` needs a second approver holding `intake:approve` (14 §4.2).
  must('staffing.ComputeDemandForecasts', await j.command(staffing.ComputeDemandForecasts as unknown as CommandDefinition<string, never, unknown>, j.systemActor('staffing.compute_demand_forecasts'), { runId: j.newId() } as never));
  const [panelRow] = await j.sql<{ forecast_status: string }>(`select forecast_status from staffing.panels where id = $1`, [panel.panelId]);
  if (panelRow?.forecast_status !== 'current') throw new Error(`panel forecast_status is ${panelRow?.forecast_status ?? 'missing'} after the forecast run, so intake cannot open (14 §3.1)`);
  must(
    'staffing.SetPanelIntake(open)',
    await j.command(staffing.SetPanelIntake as unknown as CommandDefinition<string, never, unknown>, p('supply-ops').actor, {
      panelId: panel.panelId,
      intakeStatus: 'open',
      placesSet: 8,
      waitlistOrderRule: 'first_come',
      reasoning: 'Sample journey panel intake so an applicant can be admitted rather than only waitlisted, per C7. The panel has no members yet, so the forecast recommends no places and a second approver opens them.',
      secondApproverId: p('trust-lead').userId,
    } as never),
  );
  await j.drainOutbox();

  // ---- The qualification and its six items (§3.4), and the production configuration and items (§3.8).
  const [scheme] = await j.sql<{ id: string; status: string }>(`select id, status from vetting.score_band_schemes order by version_no desc limit 1`);
  if (!scheme) throw new Error('no vetting.score_band_schemes row (D-61 v1 bands are reference data)');
  if (scheme.status !== 'published') {
    must(
      'vetting.PublishScoreBandScheme',
      await j.command(vetting.PublishScoreBandScheme, p('supply-ops').actor, { schemeId: scheme.id, approvedBy: p('vetting-reviewer').userId, reasonCode: 'QUAL-DEF/band_scheme_published', reasoning: 'Sample journey A to E score bands, taking the seeded default scheme unchanged.' }),
    );
  }
  const [qualCard] = await j.sql<{ id: string }>(`select id from pay.rate_cards where rate_method_version_id = $1 and pay_subject = 'qualification' limit 1`, [method.rateMethodVersionId]);
  if (!qualCard) throw new Error('no pay.rate_cards row for pay_subject = qualification');
  const qual = must(
    'vetting.DraftQualificationVersion',
    await j.command(vetting.DraftQualificationVersion, p('supply-ops').actor, {
      create: { slug: `sample-preference-qualification-${tag}`, name: 'Sample preference qualification', fieldId: FIELD_INTERNAL_MEDICINE },
      format: 'written',
      description: 'Sample qualification: six sample pairwise briefs graded against the sample Standard.',
      standardVersionId: drafted.standardVersionId,
      labOrgId: project.labOrgId,
      briefCount: 6,
      briefTypeIds: [],
      rateCardId: qualCard.id,
      estimateMinSeconds: 600,
      estimateMaxSeconds: 1080,
      bandSchemeId: scheme.id,
      thresholdBandCode: 'meets',
      criteria: [
        { key: 'accuracy', label: 'Sample accuracy', clause_ids: [clauseRow.id], weight_bps: 5_000 },
        { key: 'reasoning', label: 'Sample reasoning', clause_ids: [clauseRow.id], weight_bps: 5_000 },
      ],
      aggregationMethod: 'median_per_criterion_min_overall',
      maxAttempts: 2,
      cooloffDays: 14,
      aiToolsPolicy: 'not_allowed',
    }),
  ) as unknown as { versionId: string; qualificationId: string };
  const qualConfig = must(
    'work.DraftBriefConfigVersion(qualification)',
    await j.command(work.DraftBriefConfigVersion, p('supply-ops').actor, {
      scopeType: 'qualification',
      scopeId: qual.qualificationId,
      labOrgId: null,
      briefTypeVersionId: btv.id,
      config: PAIRWISE_CONFIG,
      estimateMinSeconds: 600,
      estimateMaxSeconds: 1080,
    }),
  ) as unknown as { configVersionId: string };
  must('work.PublishBriefConfigVersion(qualification)', await j.command(work.PublishBriefConfigVersion, p('supply-ops').actor, { configVersionId: qualConfig.configVersionId, changeClass: 'initial' }));
  await j.drainOutbox();
  must(
    'vetting.PublishQualificationVersion',
    await j.command(vetting.PublishQualificationVersion, p('supply-ops').actor, { versionId: qual.versionId, approvedBy: p('vetting-reviewer').userId, reasonCode: 'QUAL-DEF/version_published', reasoning: 'Sample journey qualification version, with six sample pairwise briefs and two criteria.' }),
  );
  must(
    'vetting.LinkQualificationToEngagement',
    await j.command(vetting.LinkQualificationToEngagement, p('supply-ops').actor, { qualificationId: qual.qualificationId, labOrgId: project.labOrgId, engagementId: engagement.engagementId, acceptedBandCode: 'meets' }),
  );
  await j.drainOutbox();
  const qualItems = must(
    'work.AddQualificationItems',
    await j.command(work.AddQualificationItems, p('supply-ops').actor, {
      qualificationId: qual.qualificationId,
      briefConfigVersionId: qualConfig.configVersionId,
      rows: Array.from({ length: 6 }, (_, i) => ({ content: itemContent(i + 1), priority: 6 - i })),
      idempotencyKey: `journey-qual-items-${qualConfig.configVersionId}`,
    }),
  ) as unknown as { itemIds: string[] };

  const prodConfig = must(
    'work.DraftBriefConfigVersion(engagement)',
    await j.command(work.DraftBriefConfigVersion, p('supply-ops').actor, {
      scopeType: 'engagement',
      scopeId: engagement.engagementId,
      labOrgId: project.labOrgId,
      briefTypeVersionId: btv.id,
      config: PAIRWISE_CONFIG,
      estimateMinSeconds: 600,
      estimateMaxSeconds: 1080,
      validatedStandardVersionId: drafted.standardVersionId,
    }),
  ) as unknown as { configVersionId: string };
  must('work.PublishBriefConfigVersion(engagement)', await j.command(work.PublishBriefConfigVersion, p('supply-ops').actor, { configVersionId: prodConfig.configVersionId, changeClass: 'initial' }));
  await j.drainOutbox();
  const prodItemIds = await importItems(j, {
    labOrgId: project.labOrgId,
    projectId: project.projectId,
    engagementId: engagement.engagementId,
    briefConfigVersionId: prodConfig.configVersionId,
    labAdminUserId: p('lab-admin').userId,
    count: 3,
    tag,
  });

  report(`  world: engagement ${engagement.engagementId}, panel ${panel.panelId}, ${qualItems.itemIds.length} qualification items, ${prodItemIds.length} production items`);

  const world: World = {
    j,
    tag,
    personas,
    labOrgId: project.labOrgId,
    projectId: project.projectId,
    standardId: drafted.standardId,
    standardVersionId: drafted.standardVersionId,
    standardClauseId: clauseRow.id,
    standardReleaseId: release.standardReleaseId,
    sowVersionId,
    engagementId: engagement.engagementId,
    listingSlug: `sample-preference-review-${tag}`,
    panelId: panel.panelId,
    rateMethodVersionId: method.rateMethodVersionId,
    briefTypeVersionId: btv.id,
    qualificationId: qual.qualificationId,
    qualConfigVersionId: qualConfig.configVersionId,
    prodConfigVersionId: prodConfig.configVersionId,
    qualItemIds: qualItems.itemIds,
    prodItemIds,
    agreementVersionId: agreement.id,
    blockers: {},
  };

  // ---- Two Referees, through the whole §3.11 ladder, because nothing can be reviewed without one.
  await buildReferees(world);
  return world;
}

/**
 * The 19 level ladder (`32` §3.11): a Referee must hold the `referee` level in the field before 16 will qualify
 * them, and the only route there is panel membership → initial level → promotion to Senior Practitioner →
 * an application for Referee decided by a `qa_lead`. Each Referee therefore walks journey 1 as far as admission
 * first — which is also the only reason the suites have a reviewer at all.
 *
 * Reported, never asserted here: `j1_practitioner_lifecycle.test.ts` owns the assertions on rows 23 and 24.
 */
async function buildReferees(world: World): Promise<void> {
  const { j } = world;
  const p = (key: string): Persona => world.personas[key] as Persona;

  // ---- The level criteria the ladder needs. Published FIRST, because without them nothing can be promoted, and
  //      the failure is recorded rather than thrown so the personas below still exist for the suites.
  const criterion = { key: 'accepted_briefs', label_key: 'levels.criteria.accepted_briefs', source: 'quality.accepted_briefs_in_field', comparator: 'gte', threshold: 0, window: 'all', min_n: 0 };
  const criteriaVersions: Record<string, string> = {};
  for (const [levelCode, decisionMode, deciderRule] of [
    ['senior_practitioner', 'automatic', null],
    ['referee', 'application', 'qa_lead_in_field'],
  ] as const) {
    const draftedCriteria = must(
      `record.DraftLevelCriteria(${levelCode})`,
      await j.command(record.DraftLevelCriteria, p('supply-ops').actor, {
        levelCode,
        criteria: [criterion],
        decisionMode,
        requiresCalibration: false,
        deciderRule,
        payRateMethodVersionId: world.rateMethodVersionId,
        payStepKey: `sample.${levelCode}`,
      }),
    ) as unknown as { criteriaVersionId: string };
    const published = await j.command(record.PublishLevelCriteria, p('supply-ops').actor, {
      criteriaVersionId: draftedCriteria.criteriaVersionId,
      effectiveFrom: new Date(Date.parse(j.clock.peek()) + 30_000).toISOString(),
      secondApproverUserId: p('vetting-reviewer').userId,
      reasoning: 'Sample journey level criteria so the world can climb to the Referee level, as 19 section 3.9 describes.',
    });
    if (published.ok) {
      criteriaVersions[levelCode] = draftedCriteria.criteriaVersionId;
      continue;
    }
    /**
     * DEFECT, recorded rather than thrown. `record.PublishLevelCriteria` writes the Decision Record id the kernel
     * handed it into `record.level_criteria_versions.published_dr_id`, which is `uuid` — but the kernel returns a
     * TYPED id (`formatTypedId('dcr', …)`, `modules/standing/src/infra/decision-recorder.ts:105`), so the update
     * is `22P02 invalid input syntax for type uuid` and the command answers `RECORD.INTERNAL`.
     *
     * It cannot succeed for ANY level, so `record.level_criteria_versions` never holds a published row, so
     * `record.PromoteLevel` and `record.DecidePromotion` have no criteria version to promote against, so nobody
     * can hold a level above the one `AssignInitialLevel` gives — and 16 then refuses every referee qualification
     * `QUALITY.LEVEL_TOO_LOW`. Nothing in the system can be reviewed by anybody. OWED by 19.
     */
    world.blockers['levelLadder'] = `record.PublishLevelCriteria(${levelCode}) → ${published.error.code}${published.error.details ? ` ${JSON.stringify(published.error.details)}` : ''}`;
    report(`  world: [BLOCKED] ${world.blockers['levelLadder']}`);
    break;
  }
  // The published criteria are effective a little ahead; the injected clock moves past the latest one.
  const [effective] = await j.sql<{ epoch: string | null }>(`select extract(epoch from max(effective_from))::text as epoch from record.level_criteria_versions where status = 'published'`);
  if (effective?.epoch != null) {
    const gap = Number(effective.epoch) * 1000 + 1_000 - Date.parse(j.clock.peek());
    if (gap > 0) j.clock.advance(gap);
  }
  await j.drainOutbox();

  // ---- The two Referee personas. They walk journey 1 as far as admission whatever the ladder does, because the
  //      suites need two admitted practitioners who are not the subject (double review, conflict exclusions).
  const membershipOf: Record<string, string> = {};
  for (const key of ['referee-a', 'referee-b']) {
    const applied = await applyFromListing(j, world, { key, displayName: `Referee ${key.slice(-1).toUpperCase()}`, host: 'app' });
    world.personas[key] = applied.persona;
    if (applied.applicationId === null) {
      world.blockers['application'] = applied.refusal;
      report(`  world: [BLOCKED] ${applied.refusal}`);
      break;
    }
    membershipOf[key] = await admitToPanel(j, world, applied.persona, applied.applicationId);
  }

  if (world.blockers['application'] !== undefined) {
    report('  world: no application can be created, so nobody can be admitted to a panel and no Referee can exist');
    return;
  }
  if (world.blockers['levelLadder'] !== undefined) {
    report('  world: no Referee can be qualified while the level ladder is blocked; every review step is unreachable');
    return;
  }

  for (const key of ['referee-a', 'referee-b']) {
    const persona = p(key);
    const practitionerId = persona.practitionerId as string;
    must(`record.AssignInitialLevel(${key})`, await j.command(record.AssignInitialLevel, j.systemActor('record.assign_initial_level'), { practitionerId, fieldId: FIELD_INTERNAL_MEDICINE, membershipId: membershipOf[key] as string }));
    must(
      `record.PromoteLevel(${key} → senior_practitioner)`,
      await j.command(record.PromoteLevel, j.systemActor('record.evaluate_level_criteria'), { practitionerId, fieldId: FIELD_INTERNAL_MEDICINE, criteriaVersionId: criteriaVersions['senior_practitioner'] as string }),
    );
    const application = must(`record.ApplyForLevel(${key} → referee)`, await j.command(record.ApplyForLevel, persona.actor, { fieldId: FIELD_INTERNAL_MEDICINE, targetLevelCode: 'referee' })) as unknown as { applicationId: string };
    await j.drainOutbox();
    await j.command(record.AssignPromotionDecider, p('supply-ops').actor, { applicationId: application.applicationId, deciderUserId: p('supply-ops').userId });
    const [lock] = await j.sql<{ lock_version: number }>(`select lock_version from record.promotion_applications where id = $1`, [application.applicationId]);
    must(
      `record.DecidePromotion(${key})`,
      await j.command(record.DecidePromotion, p('supply-ops').actor, {
        applicationId: application.applicationId,
        outcome: 'promoted',
        reasoning: 'Sample journey promotion to the Referee level, so the world has a Referee who can review submissions.',
        declineReasons: [],
        lockVersion: lock?.lock_version ?? 1,
      }),
    );
    await j.drainOutbox();
    const proposed = must(
      `quality.ProposeRefereeQualification(${key})`,
      await j.call('quality.ProposeRefereeQualification', p('supply-ops').actor, { practitionerId, fieldId: FIELD_INTERNAL_MEDICINE }),
    ) as { qualificationId: string };
    must(`quality.QualifyReferee(${key})`, await j.call('quality.QualifyReferee', p('supply-ops').actor, { qualificationId: proposed.qualificationId, reasoning: 'Sample journey Referee qualification, so a Referee can review the sample submissions.' }));
    must(
      `quality.AssignRefereeToProject(${key})`,
      await j.call('quality.AssignRefereeToProject', p('supply-ops').actor, {
        qualificationId: proposed.qualificationId,
        labOrgId: world.labOrgId,
        projectId: world.projectId,
        projectFieldId: FIELD_INTERNAL_MEDICINE,
        engagementId: world.engagementId,
        reasoning: 'Sample journey assignment of this Referee to the sample project, so sampled submissions have a reviewer.',
      }),
    );
  }
  must(
    'quality.ActivateReviewPolicy',
    await j.call('quality.ActivateReviewPolicy', p('supply-ops').actor, { labOrgId: world.labOrgId, projectId: world.projectId, engagementId: world.engagementId, briefType: 'pairwise', purpose: 'production' }),
  );
  await j.drainOutbox();
  const levels = await j.sql<{ practitioner_id: string; level_code: string }>(
    `select practitioner_id, level_code from record.level_assignments where ended_at is null and field_id = $1`,
    [FIELD_INTERNAL_MEDICINE],
  );
  report(`  world: levels held — ${levels.map((l) => `${l.practitioner_id.slice(0, 8)}:${l.level_code}`).join(', ') || 'none'}`);
}

/** Scope → SOW → both signatures. Returns the SOW version id. */
async function contractProject(
  j: Journey,
  input: { projectId: string; labActor: ActorContext; deliveryLeadActor: ActorContext; companySignatoryActor: ActorContext; plannedStartOn: string; plannedEndOn: string },
): Promise<string> {
  const [scope] = await j.sql<{ id: string }>(`select id from labs.project_scopes where project_id = $1`, [input.projectId]);
  if (!scope) throw new Error('the project has no labs.project_scopes row (create it with labs.CreateProject { withScope: true })');
  const answers: Readonly<Record<string, Record<string, unknown>>> = {
    objective: { dataPurpose: 'preference', targetBehaviour: 'Prefer the sample response that follows the sample Standard more accurately.', recurrence: 'recurring', sectorDisclosure: 'frontier_lab' },
    brief_types: { briefTypeCodes: ['pairwise'] },
    fields_credentials: { fieldIds: [FIELD_INTERNAL_MEDICINE], minYearsInPractice: 3, currentPracticeRequired: true },
    volume_timeline: { itemsTotal: 600, itemsPerWeek: 50, startOn: input.plannedStartOn, deadlineOn: input.plannedEndOn, rampPreference: 'steady', recruitNewPanel: true },
    quality_targets: { agreementTargetBps: 7000, referenceVerdicts: 'build_in_pilot', reviewDepthBps: 2000, authenticityLevel: 'standard' },
    security_tier: { tier: 'standard', retentionDays: 90 },
  };
  for (const [stepKey, stepAnswers] of Object.entries(answers)) {
    const [row] = await j.sql<{ lock_version: number }>(`select lock_version from labs.project_scope_steps where scope_id = $1 and step_key = $2`, [scope.id, stepKey]);
    const saved = must(`labs.SaveScopeStep(${stepKey})`, await j.command(labs.SaveScopeStep, input.labActor, { scopeId: scope.id, stepKey: stepKey as never, answers: stepAnswers, lockVersion: row?.lock_version ?? 0 }));
    if (!saved.isComplete) throw new Error(`labs.SaveScopeStep(${stepKey}) left the step incomplete: ${saved.missing.join(', ')}`);
  }
  must('labs.SubmitScopeForReview', await j.command(labs.SubmitScopeForReview, input.labActor, { scopeId: scope.id }));
  must('labs.StartScopeReview', await j.command(labs.StartScopeReview, input.deliveryLeadActor, { scopeId: scope.id }));
  const drafted = must(
    'labs.DraftSowVersion',
    await j.command(labs.DraftSowVersion, input.deliveryLeadActor, {
      projectId: input.projectId,
      kind: 'initial',
      title: 'Sample statement of work',
      body: SOW_BODY,
      terms: {
        currency: 'GBP',
        priceModel: 'per_item',
        unitPrices: { pairwise_item: { unit: 'item', unit_price_minor: '400' } },
        priceTotalMinor: '240000',
        billingCadence: 'monthly',
        paymentTermsDays: 30,
        plannedItemsCount: 600,
        plannedStartOn: input.plannedStartOn,
        plannedEndOn: input.plannedEndOn,
        agreementTargetBps: 7000,
        reviewDepthBps: 2000,
        acceptanceCriteria: { agreement_target_bps: 7000, reference_verdict_accuracy_bps: 8000 },
        autoAcceptDays: 10,
        securityTier: 'standard',
        contentRetentionDays: 90,
        breachNoticeHours: 72,
        practitionerNoticeDays: 14,
        monitoringPolicy: 'output_only',
        labEndingNoticeDays: 14,
        windDownBilling: 'absorbed',
        payShareDisclosure: 'ledger_only',
        reworkAtOurCost: true,
        requiredLabSignatures: 1,
      },
      windDown: { plannedPanelSize: 8, expectedHoursPerWeek: 20, plannedRateMinor: '9500' },
    }),
  );
  if (drafted.windDownEstimateMinor === null) throw new Error('labs.DraftSowVersion could not compute the C2 wind-down estimate from pay.CalculateWindDown(projection), and SendSow is blocked without it (13 §4.3 item 1)');
  const sent = must('labs.SendSow', await j.command(labs.SendSow, input.deliveryLeadActor, { sowVersionId: drafted.sowVersionId }));
  must('labs.SignSow(lab)', await j.command(labs.SignSow, input.labActor, { sowVersionId: drafted.sowVersionId, typedName: 'Sample Lab Admin', signerTitle: 'Sample authorised signatory', displayedContentSha256: sent.contentSha256, reauthAt: j.clock.peek() }));
  const executed = must('labs.SignSow(company)', await j.command(labs.SignSow, input.companySignatoryActor, { sowVersionId: drafted.sowVersionId, typedName: 'Sample Company Signatory', signerTitle: 'Sample director', displayedContentSha256: sent.contentSha256, reauthAt: j.clock.peek() }));
  if (!executed.executed) throw new Error('labs.SignSow left the SOW unexecuted after both signatures (13 §4.3 item 5, L11)');
  const [phase] = await j.sql<{ phase: string }>(`select phase from labs.projects where id = $1`, [input.projectId]);
  if (phase?.phase !== 'panel_forming') throw new Error(`a fully executed initial SOW must leave the project in panel_forming (13 §3.4), not ${phase?.phase ?? 'missing'}`);
  return drafted.sowVersionId;
}

/**
 * Items through the lab's own L-17 API channel (`work.ImportItems`, `source: 'api'`), which is the only path that
 * exists: a staff actor has no key and is refused `WORK.FORBIDDEN`. The key is written directly because
 * `iam.CreateApiKey` is behind the v1 flag `iam.lab_api` (10 §3.10).
 */
export async function importItems(
  j: Journey,
  input: { labOrgId: string; projectId: string; engagementId: string; briefConfigVersionId: string; labAdminUserId: string; count: number; tag: string },
): Promise<string[]> {
  const prefix = `pak_${(await sha256Hex(`${j.seed}:api-key:${input.tag}`)).slice(0, 8)}`;
  const [key] = await j.sql<{ id: string }>(
    `insert into iam.api_keys (lab_org_id, name, key_prefix, secret_sha256, scopes, project_scope, status, expires_at, created_by_user_id)
       values ($1, $2, $3, $4, array['items:write'], 'all', 'active', now() + interval '30 days', $5)
       on conflict (key_prefix) do update set status = 'active', expires_at = now() + interval '30 days'
       returning id`,
    [input.labOrgId, `Sample import key (${input.tag})`, prefix, await sha256Hex(`${j.seed}:api-key-secret:${input.tag}`), input.labAdminUserId],
  );
  if (!key) throw new Error('no lab API key could be written for the item import');
  const apiActor: ActorContext = { kind: 'api_key', userId: null, apiKeyId: key.id, labOrgId: input.labOrgId, correlationId: j.newId(), locale: 'en', timeZone: 'UTC' };
  must(
    'work.ImportItems',
    await j.command(work.ImportItems, apiActor, {
      engagementId: input.engagementId,
      projectId: input.projectId,
      labOrgId: input.labOrgId,
      briefConfigVersionId: input.briefConfigVersionId,
      source: 'api',
      rows: Array.from({ length: input.count }, (_, i) => ({ external_ref: `sample-${input.tag}-${i + 1}`, content: itemContent(i + 1), priority: input.count - i })),
      idempotencyKey: `journey-items-${input.tag}-${input.briefConfigVersionId}`,
    }),
  );
  await j.drainOutbox();
  const ids = await j.sql<{ id: string }>(`select id from work.items where brief_config_version_id = $1 order by priority desc`, [input.briefConfigVersionId]);
  if (ids.length === 0) throw new Error('work.ImportItems created no work.items rows');
  return ids.map((r) => r.id);
}

// ---- Journey-step helpers shared by more than one suite -------------------------------------------------------

/**
 * `32` §3.2 in its own order: the application intent is started by the VISITOR, before any account exists, and the
 * conversion is the `profile.practitioner.created` hand-off (§3.12 row 2) rather than a direct call.
 *
 * That order is load-bearing, and finding it was the main discovery of this suite. `vetting.ConvertApplicationIntent`
 * resolves the engagement's panel through `staffing.GetPanelFacts`, whose gate is
 * `either(isSystemActor, staff(...))` — no `isPractitioner` — so calling it AS THE PRACTITIONER is refused
 * `VETTING.DEPENDENCY_UNAVAILABLE {query: staffing.GetPanelFacts, code: STAFFING.FORBIDDEN}`. The subscriber
 * `vetting.on_practitioner_created` runs as a SYSTEM actor and passes the same gate, so the journey only works
 * when the intent is already there to convert.
 */
export async function applyFromListing(
  j: Journey,
  world: World,
  spec: PersonaSpec,
): Promise<{ persona: Persona; intentId: string; applicationId: string | null; refusal: string }> {
  const persona = await createPersona(j, { ...spec, deferSignIn: true }, world.tag);
  const intent = must(
    `vetting.StartApplicationIntent(${spec.key})`,
    await j.command(vetting.StartApplicationIntent, j.anonymous(), {
      targetType: 'engagement',
      engagementId: world.engagementId,
      displayName: `CANARY-NAME-7Q2K ${persona.displayName}`,
      emailSha256: persona.emailSha256,
      ipSha256: j.prngHex(64),
      panelId: null,
      linkedinUrl: null,
      registryUrl: null,
      declaresNoLinkedin: true,
      agreementVersionId: world.agreementVersionId,
      eligibilityAck: true,
      source: 'listing',
      botCheck: 'passed',
    }),
  ) as unknown as { intentId: string };
  // Sign-in emits `iam.user.created`; the relay then runs rows 1 and 2 of §3.12.
  await signIn(j, persona, spec);
  const drain = await j.drainOutbox();
  const practitionerId = await bindPractitioner(j, persona);
  if (practitionerId === null) throw new Error(`no profile.practitioners row for ${spec.key} after iam.user.created (§3.12 row 1)`);
  const [application] = await j.sql<{ id: string }>(`select id from vetting.applications where practitioner_id = $1 order by created_at desc limit 1`, [practitionerId]);
  if (application) return { persona, intentId: intent.intentId, applicationId: application.id, refusal: '' };
  /**
   * The hand-off failed. The relay records only the error CODE on the receipt, so the same conversion is called
   * again as the same system actor the subscriber used, purely to read the error's `details` — which is where the
   * module says what is wrong (`violations`, `query`, `cause`). Reported, not swallowed: a journey that cannot
   * create an application has to say why in the command's own words.
   */
  const again = await j.command(vetting.ConvertApplicationIntent, j.systemActor('vetting.on_practitioner_created'), {
    practitionerId,
    emailSha256: persona.emailSha256,
  });
  const detail = again.ok
    ? 'the retry SUCCEEDED, so the failure is not deterministic'
    : `${again.error.code}${again.error.details ? ` ${JSON.stringify(again.error.details)}` : ''}`;
  const relay = drain.failures.map((f) => `${f.consumer} on ${f.eventType} → ${f.errorCode}`).join('; ');
  const [retried] = await j.sql<{ id: string }>(`select id from vetting.applications where practitioner_id = $1 order by created_at desc limit 1`, [practitionerId]);
  if (retried) return { persona, intentId: intent.intentId, applicationId: retried.id, refusal: '' };
  return {
    persona,
    intentId: intent.intentId,
    applicationId: null,
    refusal: `vetting.ConvertApplicationIntent → ${detail}${relay === '' ? '' : ` (relay: ${relay})`}`,
  };
}

/** One brief worked the way the workspace does it: a real session, real drafts, a real pause, a real submission. */
export async function workOneBrief(j: Journey, persona: Persona, briefId: string): Promise<{ submissionId: string; sessionId: string }> {
  const tabId = j.newId();
  must(`work.OpenBrief(${briefId.slice(0, 8)})`, await j.command(work.OpenBrief, persona.actor, { briefId, tabId }));
  const [session] = await j.sql<{ id: string }>(`select id from work.work_sessions where subject_id = $1 and practitioner_id = $2 order by started_at desc limit 1`, [briefId, persona.practitionerId]);
  if (!session) throw new Error(`work.OpenBrief opened no work.work_sessions row for brief ${briefId}`);
  let rev = 0;
  for (const [questionKey, value] of Object.entries(ANSWERS)) {
    const saved = must(`work.SaveDraftAnswer(${questionKey})`, await j.command(work.SaveDraftAnswer, persona.actor, { opId: j.newId(), questionKey, baseRev: rev, value, briefId, tabId })) as unknown as { rev?: number };
    rev = saved.rev ?? rev + 1;
  }
  // Twelve minutes of focused time with a real pause and resume in the middle (C9: the Work log is the only
  // measure, and it counts only focused time on an open brief).
  j.clock.advance(6 * 60_000);
  await j.command(work.PauseWorkLog, persona.actor, { sessionId: session.id, tabId, clientEventId: j.newId() });
  j.clock.advance(60_000);
  await j.command(work.ResumeWorkLog, persona.actor, { sessionId: session.id, tabId, clientEventId: j.newId() });
  j.clock.advance(6 * 60_000);
  const submitted = must(
    `work.SubmitBrief(${briefId.slice(0, 8)})`,
    await j.command(work.SubmitBrief, persona.actor, { briefId, idempotencyKey: stableId(j.seed, `submit:${briefId}`), answersSha256: await sha256Hex(JSON.stringify(ANSWERS)), attested: true, tabId }),
  ) as unknown as { submissionId: string };
  return { submissionId: submitted.submissionId, sessionId: session.id };
}

/** A full Referee pass over one submission: sampled, review started, own verdict, approved. */
export async function refereeReview(
  j: Journey,
  world: World,
  referee: Persona,
  input: { submissionId: string; authorPractitionerId: string; purpose: 'qualification' | 'production' },
): Promise<string> {
  const [s] = await j.sql<{ brief_id: string; item_id: string; revision_no: number; submitted_at: string }>(
    `select brief_id, item_id, revision_no, submitted_at from work.submissions where id = $1`,
    [input.submissionId],
  );
  if (!s) throw new Error(`no work.submissions row ${input.submissionId}`);
  const sampled = must(
    `quality.SampleSubmission(${input.purpose})`,
    await j.call('quality.SampleSubmission', j.systemActor('quality.sample_submission'), {
      submissionId: input.submissionId,
      briefId: s.brief_id,
      itemId: s.item_id,
      labOrgId: world.labOrgId,
      projectId: world.projectId,
      engagementId: input.purpose === 'production' ? world.engagementId : undefined,
      authorPractitionerId: input.authorPractitionerId,
      fieldId: FIELD_INTERNAL_MEDICINE,
      briefType: 'pairwise',
      purpose: input.purpose,
      standardVersionId: world.standardVersionId,
      revisionNo: s.revision_no,
      submittedAt: new Date(s.submitted_at).toISOString(),
    }),
  ) as { assessmentId?: string };
  if (sampled.assessmentId === undefined) throw new Error(`quality.SampleSubmission returned no assessmentId (${JSON.stringify(sampled)})`);
  await j.drainOutbox();
  const started = must(
    `quality.StartReview(${input.purpose})`,
    await j.call('quality.StartReview', referee.actor, { assessmentId: sampled.assessmentId, kind: 'standard', engagementId: input.purpose === 'production' ? world.engagementId : undefined }),
  ) as { reviewId: string };
  await j.drainOutbox();
  j.clock.advance(5 * 60_000);
  must(`quality.RecordOwnVerdict(${input.purpose})`, await j.call('quality.RecordOwnVerdict', referee.actor, { reviewId: started.reviewId, answers: ANSWERS }));
  must(`quality.ApproveSubmission(${input.purpose})`, await j.call('quality.ApproveSubmission', referee.actor, { reviewId: started.reviewId, band: 'meets' }));
  return started.reviewId;
}

/** Admits a persona to the panel the way ops does, through the real decision and the real hand-off. */
export async function admitToPanel(j: Journey, world: World, applicant: Persona, applicationId: string): Promise<string> {
  const p = (key: string): Persona => world.personas[key] as Persona;
  const [app] = await j.sql<{ checklist_version: number }>(`select checklist_version from vetting.applications where id = $1`, [applicationId]);
  must('vetting.MarkApplicationComplete', await j.command(vetting.MarkApplicationComplete, applicant.actor, { applicationId, checklistVersion: app?.checklist_version ?? 1 }));
  await j.drainOutbox();
  const draft = must(
    'vetting.DraftVettingDecision',
    await j.command(vetting.DraftVettingDecision, p('vetting-reviewer').actor, { applicationId, outcome: 'admit', reasonCode: 'APP/meets_panel_requirements', reasoning: 'Sample journey admission to the sample panel, so the practitioner can hold a level in the field.' }),
  ) as unknown as { draftId: string };
  const [meta] = await j.sql<{ sha: string | null; lock_version: number }>(`select preview_snapshot_sha256 as sha, lock_version from vetting.vetting_decisions where id = $1`, [draft.draftId]);
  must('vetting.DecideApplication', await j.command(vetting.DecideApplication, p('vetting-reviewer').actor, { draftId: draft.draftId, previewSnapshotSha256: meta?.sha ?? j.prngHex(64), lockVersion: meta?.lock_version ?? 1 }));
  await j.drainOutbox();
  const [membership] = await j.sql<{ id: string }>(`select id from staffing.panel_memberships where practitioner_id = $1 order by admitted_at desc limit 1`, [applicant.practitionerId ?? '']);
  if (!membership) throw new Error('staffing.AdmitToPanel produced no membership on vetting.application.decided (§3.12 row 8, R-036)');
  return membership.id;
}
