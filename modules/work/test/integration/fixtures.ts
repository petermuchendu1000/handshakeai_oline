/**
 * Fixtures for Work's integration tests (real Postgres, always rolled back). Users, sessions, practitioners and
 * staff grants are inserted as the connection's own role (`reset role` first) because no request or writer role may
 * create them; every value is synthetic ("Sample", canary addresses, no real personal data, 33 §3.5).
 */
import { formatTypedId, ok, type ActorContext, type QueryDefinition, type StaffRole } from '@pantheons/kernel';
import type { Harness } from '@pantheons/testing/db';
import { dbActors } from '@pantheons/testing/db';
import { GetEngagementTerms, GetStandardVersion, GetTrainingModule } from '@pantheons/contracts/labs';
import { GetExposureAllowance } from '@pantheons/contracts/ops';
import { GetRateCard } from '@pantheons/contracts/pay';
import { GetActiveRestrictions } from '@pantheons/contracts/standing';
import { GetPlacementTerms } from '@pantheons/contracts/staffing';
import { GetQualificationRunSpec } from '@pantheons/contracts/vetting';
import { SyncBriefTypeRegistry } from '../../src/registry';

const uuid = (): string => crypto.randomUUID();
const q = (v: string | null): string => (v === null ? 'null' : `'${v.replace(/'/g, "''")}'`);

export interface PractitionerFixture {
  readonly userId: string;
  readonly sessionId: string;
  readonly practitionerId: string;
  readonly actor: ActorContext;
}

export async function makePractitioner(h: Harness): Promise<PractitionerFixture> {
  const userId = uuid();
  const sessionId = uuid();
  const practitionerId = uuid();
  const tag = userId.slice(0, 8);
  await h.sql('app_system', `reset role;
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
      values ('${userId}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'canary-${tag}@example.test', now(), now(), now());
    insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held) values ('${userId}', 'app', now(), now(), array['practitioner']);
    insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at)
      values ('${sessionId}', '${userId}', 'practitioner', 'app', 'email_code', 'aal1', now(), now() + interval '12 hours', now() + interval '30 days');
    insert into profile.practitioners (id, user_id, professional_name) values ('${practitionerId}', '${userId}', 'Sample practitioner ${tag}');`);
  return { userId, sessionId, practitionerId, actor: dbActors.practitioner({ userId, sessionId, practitionerId, correlationId: uuid() }) };
}

export async function makeStaff(h: Harness, roles: readonly StaffRole[], clientScope: readonly string[] | null = null): Promise<ActorContext> {
  const userId = uuid();
  const sessionId = uuid();
  const tag = userId.slice(0, 8);
  const grants = roles
    .map(
      (r) => `insert into iam.access_grants (staff_member_id, role_id, client_scope, client_lab_org_ids, field_scope, field_ids, starts_at, expires_at, decision_record_id, recorded_by)
      select (select id from iam.staff_members where user_id = '${userId}'), r.id, ${clientScope ? "'listed'" : "'all'"}, ${clientScope ? `array[${clientScope.map((c) => `'${c}'::uuid`).join(',')}]` : "'{}'"}, 'all', '{}',
             now() - interval '1 minute', now() + interval '30 days', gen_random_uuid(), '${userId}' from iam.roles r where r.code = '${r}';`,
    )
    .join('\n');
  await h.sql('app_system', `reset role;
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
      values ('${userId}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'canary-staff-${tag}@example.test', now(), now(), now());
    insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held) values ('${userId}', 'ops', now(), now(), array['staff']);
    insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at)
      values ('${sessionId}', '${userId}', 'staff', 'ops', 'email_code', 'aal2', now(), now() + interval '12 hours', now() + interval '30 days');
    insert into iam.staff_members (user_id, display_name, team, status, started_on) values ('${userId}', 'Sample staff ${tag}', 'security', 'active', current_date);
    ${grants}`);
  return dbActors.staff({ userId, sessionId, correlationId: uuid() }, roles);
}

export const system = (job: `work.${string}` = 'work.int_test'): ActorContext => dbActors.system(job);

/** Registers and activates every shipped plugin version (registry sync + qa_lead activation stand-in). */
export async function registerPlugins(h: Harness): Promise<void> {
  const r = await h.command(SyncBriefTypeRegistry, system('work.sync_brief_type_registry'), { release: 'int-test', dryRun: false });
  if (!r.ok) throw new Error(`registry sync: ${r.error.code}`);
  await h.sql('writer_work', `update work.brief_type_versions set status = 'active' where status = 'registered' and release = 'int-test';
    update work.brief_types t set current_version_id = v.id from work.brief_type_versions v where v.brief_type_id = t.id and v.release = 'int-test';`);
}

export const PAIRWISE_CONFIG = {
  questions: [
    { key: 'choice', kind: 'preference_choice', label: 'Overall preference', options: ['A', 'B'], allow_tie: true },
    { key: 'reason', kind: 'free_text', label: 'Reason', min_words: 3, suggested_min_words: 30, suggested_max_words: 80 },
  ],
};

export const PAIRWISE_CONTENT = {
  schema: 'item-content/1',
  prompt: { kind: 'prose', text: 'Sample prompt: which response explains the dosage rule more accurately?' },
  artefacts: [
    { key: 'A', kind: 'markdown', text: 'Sample response A.' },
    { key: 'B', kind: 'markdown', text: 'Sample response B.' },
  ],
};

export interface EngagementFixture {
  readonly labOrgId: string;
  readonly engagementId: string;
  readonly projectId: string;
  readonly configId: string;
  readonly briefTypeId: string;
  readonly itemIds: readonly string[];
}

/** An engagement with a published pairwise configuration and `items` queued items. */
export async function makeEngagement(h: Harness, items = 2, opts: { protectedCategory?: string; requiresAttestation?: boolean; authorings?: number } = {}): Promise<EngagementFixture> {
  const labOrgId = uuid();
  const engagementId = uuid();
  const projectId = uuid();
  const rows = await h.sql<{ id: string; brief_type_id: string }>('writer_work', `
    insert into work.brief_config_versions (lab_org_id, scope_type, scope_id, brief_type_id, brief_type_version_id, version_no, config, config_schema_version,
      config_sha256, estimate_min_seconds, estimate_max_seconds, requires_attestation, authorings_per_item)
    select '${labOrgId}', 'engagement', '${engagementId}', t.id, t.current_version_id, 1, ${q(JSON.stringify(PAIRWISE_CONFIG))}::jsonb, 1, repeat('c', 64), 600, 1080,
           ${opts.requiresAttestation ? 'true' : 'false'}, ${opts.authorings ?? 1}
      from work.brief_types t where t.code = 'pairwise'
    returning id, brief_type_id`);
  const config = rows[0];
  if (!config) throw new Error('config insert');
  await h.sql('writer_work', `update work.brief_config_versions set status = 'published', change_class = 'initial', published_at = now(), published_by = gen_random_uuid(), effective_at = now() where id = '${config.id}'`);
  const itemIds: string[] = [];
  for (let i = 0; i < items; i += 1) {
    const r = await h.sql<{ id: string }>('writer_work', `
      insert into work.items (lab_org_id, pool_type, pool_id, project_id, engagement_id, brief_type_id, brief_config_version_id, content_manifest,
        content_schema_version, content_sha256, authorings_required, protected_category, content_note_key, priority)
      values ('${labOrgId}', 'engagement', '${engagementId}', '${projectId}', '${engagementId}', '${config.brief_type_id}', '${config.id}', ${q(JSON.stringify(PAIRWISE_CONTENT))}::jsonb,
        1, repeat('f', 64), ${opts.authorings ?? 1}, ${q(opts.protectedCategory ?? null)}, ${opts.protectedCategory ? q('content_note.graphic_injury') : 'null'}, ${items - i})
      returning id`);
    itemIds.push(r[0]?.id as string);
  }
  return { labOrgId, engagementId, projectId, configId: config.id, briefTypeId: config.brief_type_id, itemIds };
}

/** An active, onboarded placement in the eligibility projection, with a locked rate. */
export async function placePractitioner(h: Harness, p: PractitionerFixture, e: EngagementFixture, opts: { ready?: boolean; rateMinor?: string } = {}): Promise<string> {
  const placementId = uuid();
  await h.sql('writer_work', `
    insert into work.work_eligibility (practitioner_id, engagement_id, lab_org_id, placement_id, placement_status, ready_at, locked_rate_minor, rate_unit, currency, source_event_id)
    values ('${p.practitionerId}', '${e.engagementId}', '${e.labOrgId}', '${placementId}', 'active', ${opts.ready === false ? 'null' : 'now()'}, ${opts.rateMinor ?? '9500'}, 'hour', 'GBP', gen_random_uuid())`);
  return placementId;
}

export const STANDARD_VERSION_ID = '0192f2a0-0000-7000-8000-00000000c0e0';
export const CLAUSE_ID = '0192f2a0-0000-7000-8000-00000000c1a0';

const STANDARD_ID = '0192f2a0-0000-7000-8000-00000000d0e0';

export interface UpstreamFakes {
  restrictions: { restrictionId: string; scope: 'engagement' | 'new_briefs' | 'referee' | 'account'; engagementId: string | null; fieldId?: string | null; kind?: 'interim' | 'final' | 'protective'; inFlightPolicy: 'finish_and_pay' | 'return_and_pay' }[];
  /** null = 25's query unavailable; a value drives `GetExposureAllowance`. */
  protected: { optedIn: boolean; categories: string[] | null; capReached: boolean; capResetAt: string | null } | null;
  capSeconds: number;
  failStandard?: boolean;
}

const money = (minor: string | number) => ({ amountMinor: String(minor), currency: 'GBP' });

/** Owner query descriptors (13, 14, 17, 18, 25, 12) stubbed with valid outputs, registered in the harness only. */
export function upstreamFakes(state: UpstreamFakes): QueryDefinition[] {
  const def = (d: unknown, handler: (input: Record<string, unknown>) => unknown): QueryDefinition => ({ descriptor: d, handler: async (_ctx: unknown, input: Record<string, unknown>) => handler(input) }) as unknown as QueryDefinition;
  const dependency = (module: string) => ({ ok: false as const, error: { code: `${module}.DEPENDENCY_UNAVAILABLE`, category: 'dependency', messageKey: 'x', refCode: 'ERR-000000' } });
  const standardHeader = {
    standardId: STANDARD_ID, standardVersionId: STANDARD_VERSION_ID, title: 'Sample Standard', versionLabel: 'v3.2', status: 'live', projectId: STANDARD_ID,
    contentSha256: null, scoringScheme: null, proposedChangeType: null, changeSummary: null, basedOnVersionId: null, release: null, contentDeleted: false, comments: [],
  };
  const clause = {
    clauseId: CLAUSE_ID, clauseKey: 'c-4-2', number: '§4.2', parentClauseKey: null, kind: 'rule', title: 'Sample clause', body: 'Sample clause text.',
    appliesToBriefTypes: [], sortOrder: 1, changeMarker: 'unchanged', draftRevision: 0,
  };
  return [
    def(GetStandardVersion, (input) =>
      state.failStandard
        ? dependency('LABS')
        : ok({ ...standardHeader, clauses: input['headerOnly'] === true ? [] : [clause] }),
    ),
    def(GetEngagementTerms, (input) =>
      ok({
        engagementId: input['engagementId'], labOrgId: STANDARD_ID, projectId: STANDARD_ID, title: 'Sample engagement', summary: 'Sample engagement summary.', status: 'active', briefTypeCodes: ['pairwise'],
        requirements: { fieldIds: [STANDARD_ID], credentials: [], minYearsInPractice: null, currentPracticeRequired: false, languages: [] }, requirementsSchemaVersion: 1,
        fieldId: STANDARD_ID, subFieldIds: [], securityTier: 'standard', engagementLeadStaffId: null, standardVersionId: STANDARD_ID, rateMethodVersionId: STANDARD_ID,
        rateMinor: '9500', rateUnit: 'hour', currency: 'GBP', rateCardId: STANDARD_ID, hoursPerWeekMin: 5, hoursPerWeekMax: 20, expectedLengthDays: 60, expectedStartOn: '2026-10-01', expectedEndOn: '2026-12-15',
        timeZone: 'UTC', noticeDays: 14, monitoringPolicy: 'output_only', proctoringScope: null, sectorLabel: 'Frontier lab', clientName: null, clientNameDisclosure: 'withheld', eligibleCountryCodes: [],
        workAuthorisationRequired: false, visaSponsorshipOffered: false, isProtected: false, protectedCategories: [], protectedPremiumBps: null, paysLessThanPredecessor: false, predecessorEngagementId: null, windDownBilling: 'offer_hours',
        standard: { standardId: STANDARD_ID, title: 'Sample Standard', liveVersionLabel: 'v3.2' }, reviewSampleRateBps: 2000, placesCount: null, placesCountWithheldFromListing: false, closesOn: null, openedAt: null, closedAt: null, lockVersion: 1, listing: null,
      }),
    ),
    def(GetActiveRestrictions, () => ok(state.restrictions.map((r) => ({
      restrictionId: r.restrictionId, scope: r.scope, engagementId: r.engagementId, fieldId: r.fieldId ?? null, kind: r.kind ?? 'interim', inFlightPolicy: r.inFlightPolicy, effectiveFrom: '2026-10-01T00:00:00.000Z', reviewOn: '2026-10-20',
    })))),
    def(GetExposureAllowance, () => {
      if (state.protected === null) return dependency('OPS');
      const s = state.protected;
      const reason = !s.optedIn ? 'not_opted_in' : s.capReached ? 'daily_cap' : 'ok';
      return ok({ allowed: reason === 'ok', reason, remainingDailySeconds: s.capReached ? 0 : 3600, remainingWeeklySeconds: s.capReached ? 0 : 36000, warnBeforeEach: false, resetAt: s.capResetAt?.slice(0, 10) ?? '2026-10-11' });
    }),
    def(GetRateCard, (input) =>
      ok({
        rateCardId: STANDARD_ID, rateMethodId: STANDARD_ID, rateMethodVersionId: STANDARD_ID, versionNo: 1, paySubject: input['paySubject'], fieldId: null, level: null, payLocationGroup: 'global',
        rateMinor: '9500', rateUnit: 'hour', currency: 'GBP', estimateMinSeconds: 600, estimateMaxSeconds: 1080, capSeconds: state.capSeconds, overrunCapKind: 'multiple_of_estimate_max', overrunCapMultipleBps: 20000, protectedPremiumBps: 0,
      }),
    ),
    def(GetPlacementTerms, (input) =>
      ok({
        placementId: input['placementId'], practitionerId: STANDARD_ID, engagementId: STANDARD_ID, status: 'active', lockedRate: money('9500'), rateUnit: 'hour', rateCardId: STANDARD_ID, rateMethodVersionId: STANDARD_ID,
        expectedWeeklySeconds: 72000, maxWeeklySeconds: 144000, noticeDays: 14, startOn: '2026-10-01', plannedEndOn: null, timeZone: 'UTC', readyAt: '2026-10-01T00:00:00.000Z', rateHistory: [],
      }),
    ),
    def(GetTrainingModule, () => dependency('LABS')),
    def(GetQualificationRunSpec, () => dependency('VETTING')),
  ];
}

export const typedBrief = (id: string) => formatTypedId('brf', id);
