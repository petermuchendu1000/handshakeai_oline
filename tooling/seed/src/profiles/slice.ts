/**
 * Profile `slice`: the first runnable vertical slice (90 §7). It walks the whole journey of 32 §3 through REAL
 * module commands on the seeder's composition root, so every Decision Record, outbox event, work-log second and
 * pay line in the seeded world is produced by the code production runs:
 *
 *   listing (M-05) → apply (E-01, E-05) → paid qualification brief (E-12 in W-01/W-02) → Referee grades it (W-05)
 *   → ops admits (A-02, A-03) → placement → production pairwise brief (W-02, W-06) → Referee review (W-05)
 *   → cycle close and two-person pay run (A-16, A-17) → pay statement (E-30) → chain sealed.
 *
 * Upstream (lab org, project, Standard version, engagement, listing, panel, rate cards, qualification) is seeded
 * through the labs / staffing / pay / vetting commands that own it, as 90 §7.2 requires.
 *
 * Raw SQL appears ONLY for rows no Pantheons command owns (`auth.users`, `iam.staff_members` and access grants,
 * see personas.ts) and for read-back assertions. Every other row is a command's output.
 */
import * as content from '@pantheons/content';
import * as labs from '@pantheons/labs';
import * as record from '@pantheons/record';
import * as staffing from '@pantheons/staffing';
import * as standing from '@pantheons/standing';
import * as vetting from '@pantheons/vetting';
import * as work from '@pantheons/work';
import type { ActorContext, StaffRole } from '@pantheons/kernel';
import type { SeedRuntime } from '../composition';
import { contractProject } from '../contracting';
import { stableId } from '../determinism';
import { enrolStaffMfa, openPanelIntake } from '../intake';
import { bindPractitioner, createPersona, sha256Hex, type Persona } from '../personas';
import { StepFailure, type Step, type StepContext } from '../steps';

/** The one field the slice uses (reference data from `20261009110000_profile_seed_parameters_and_taxonomy_v1`). */
const FIELD_INTERNAL_MEDICINE = '0192f2b0-0000-7000-8000-000000000111';

const PAIRWISE_CONFIG = {
  questions: [
    { key: 'choice', kind: 'preference_choice', label: 'Which response follows the Standard better?', options: ['A', 'B'], allow_tie: true },
    { key: 'reason', kind: 'free_text', label: 'Why?', min_words: 3, suggested_min_words: 30, suggested_max_words: 80 },
  ],
};

const itemContent = (n: number) => ({
  schema: 'item-content/1' as const,
  prompt: { kind: 'prose' as const, text: `Sample prompt ${n}: which response states the review rule more accurately?` },
  artefacts: [
    { key: 'A', kind: 'markdown' as const, text: `Sample response A for sample item ${n}.` },
    { key: 'B', kind: 'markdown' as const, text: `Sample response B for sample item ${n}.` },
  ],
});

const ANSWERS = { choice: 'A', reason: 'Sample reasoning that cites the sample clause and explains the sample preference.' };

export interface SliceWorld {
  personas: Record<string, Persona>;
  labOrgId?: string;
  projectId?: string;
  standardId?: string;
  standardVersionId?: string;
  standardClauseId?: string;
  standardReleaseId?: string;
  engagementId?: string;
  listingSlug?: string;
  panelId?: string;
  briefTypeVersionId?: string;
  qualConfigVersionId?: string;
  prodConfigVersionId?: string;
  qualItemIds: string[];
  prodItemIds: string[];
  rateMethodVersionId?: string;
  qualificationId?: string;
  qualificationVersionId?: string;
  bandSchemeId?: string;
  intentId?: string;
  applicationId?: string;
  attemptId?: string;
  qualBriefIds: string[];
  qualSubmissionIds: string[];
  vettingDecisionId?: string;
  placementId?: string;
  prodBriefId?: string;
  prodSubmissionId?: string;
  cycleId?: string;
  payRunId?: string;
  statementId?: string | undefined;
}

export function sliceSteps(rt: SeedRuntime): { steps: readonly Step[]; world: SliceWorld } {
  const world: SliceWorld = { personas: {}, qualItemIds: [], prodItemIds: [], qualBriefIds: [], qualSubmissionIds: [] };
  const corr = () => rt.newId();
  const p = (key: string): Persona => {
    const persona = world.personas[key];
    if (!persona) throw new StepFailure(`persona ${key} was not created (an earlier step failed)`);
    return persona;
  };
  /**
   * A fact an earlier step was supposed to put in the world.
   *
   * The message does NOT claim an earlier step failed, because that is not the only way to get here and the
   * wrong guess costs real time: `standardClauseId` was absent while every earlier step had PASSED, because
   * `labs.SaveStandardClause` answers `{ clauseKey, result }` and the seed read `clauseId` through an `as` cast,
   * so the assignment stored `undefined`. A step that passes while writing nothing is the likelier cause of the
   * two, since `ctx.expect` already fails a step whose command refused — so the message names both and says
   * which to check first.
   */
  const need = <K extends keyof SliceWorld>(k: K): NonNullable<SliceWorld[K]> => {
    const v = world[k];
    if (v === undefined || v === null) {
      throw new StepFailure(`${String(k)} is not in the world: either the step that sets it did not run, or it ran and stored nothing (check the summary above for a FAIL, and if there is none, the setter is reading a field its command does not return)`);
    }
    return v as NonNullable<SliceWorld[K]>;
  };

  /** Runs the relay and fails the step if any consumer failed, naming the consumer and its error code. */
  const relay = async (ctx: StepContext, allowFailures = false): Promise<void> => {
    const summary = await rt.drainOutbox();
    ctx.note(`relay: ${summary.delivered} consumer deliveries${summary.failures.length ? `, ${summary.failures.length} failed` : ''}`);
    for (const f of summary.failures) ctx.note(`relay failure: ${f.consumer} on ${f.eventType} → ${f.errorCode}`);
    if (summary.failures.length && !allowFailures) {
      throw new StepFailure(`outbox relay: ${summary.failures.map((f) => `${f.consumer} on ${f.eventType} → ${f.errorCode}`).join('; ')}`);
    }
  };

  const steps: Step[] = [
    // ── 0. Personas ────────────────────────────────────────────────────────────────────────────────────────────
    {
      id: '00-personas',
      title: 'personas: applicant, two Referees, vetting reviewer, supply ops, two finance approvers, lab member',
      run: async (ctx) => {
        const specs: { key: string; displayName: string; host: 'app' | 'labs' | 'ops'; staffRoles?: readonly StaffRole[]; team?: string; skipSignIn?: boolean }[] = [
          { key: 'applicant', displayName: 'Practitioner', host: 'app' },
          { key: 'referee-a', displayName: 'Referee A', host: 'app' },
          { key: 'referee-b', displayName: 'Referee B', host: 'app' },
          { key: 'vetting-reviewer', displayName: 'Vetting Reviewer', host: 'ops', staffRoles: ['vetting_reviewer'], team: 'vetting' },
          { key: 'supply-ops', displayName: 'Supply Ops', host: 'ops', staffRoles: ['supply_ops', 'delivery_lead', 'qa_lead', 'data_owner'], team: 'delivery' },
          { key: 'finance-preparer', displayName: 'Finance Preparer', host: 'ops', staffRoles: ['finance_preparer'], team: 'finance' },
          { key: 'finance-one', displayName: 'Finance Approver One', host: 'ops', staffRoles: ['finance_approver'], team: 'finance' },
          { key: 'finance-two', displayName: 'Finance Approver Two', host: 'ops', staffRoles: ['finance_approver'], team: 'finance' },
          { key: 'content-designer', displayName: 'Content Designer', host: 'ops', staffRoles: ['content_designer', 'legal_approver'], team: 'content' },
          // `delivery_lead` as well as `ts_lead`, so a second approver for panel intake exists at all:
          // `intake:approve` maps only to `supply_ops` and `delivery_lead`, and `supply-ops` is the actor, so
          // without a second holder `SetPanelIntake` above the recommendation has nobody to approve it.
          { key: 'trust-lead', displayName: 'Trust and Safety Lead', host: 'ops', staffRoles: ['ts_lead', 'delivery_lead'], team: 'trust_safety' },
        ];
        for (const spec of specs) world.personas[spec.key] = await createPersona(rt, spec, corr());
        /**
         * Staff permissions never apply below `aal2` (10 §4.1, I-10-05), and `iam.eligible_staff_rows` enforces
         * it with `u.mfa_enrolled_at is not null` (`20261010100400_iam_system_read_helpers.sql:61`). `personas.ts`
         * writes staff rows and access grants as SQL and enrols no factor, so `mfa_enrolled_at` was null for
         * every staff persona and `iam.ListEligibleStaff` returned an empty list **for every permission** — which
         * breaks `approverHolds` for everyone and so blocks every two-person control in the seeded world.
         *
         * `enrolStaffMfa` runs the real `iam.EnrollMfaFactor`. The TOTP secret itself is Supabase Auth's (10 §1)
         * and is not seeded; what the command owns is the `aal2` session, the ten recovery codes and the
         * `mfa_enrolled_at` marker, which is the half that gates staff permissions.
         */
        await enrolStaffMfa(rt, ctx, Object.values(world.personas));
        await relay(ctx, true);
        for (const key of ['applicant', 'referee-a', 'referee-b']) {
          const id = await bindPractitioner(rt, p(key));
          if (!id) throw new StepFailure(`profile.practitioner.created never produced a practitioner for ${key} (iam.user.created → 11 hand-off, R-069)`);
          ctx.note(`${key}: practitioner ${id}`);
        }
      },
    },

    // ── 0c. The reason-code taxonomy. Every consequential command records a Decision Record, and the kernel
    //        refuses a reason code whose version is not published. `20261010590000_standing_publish_reason_code_
    //        taxonomy_v1.sql` now completes and publishes version 1 (including the six RESTRICT codes that used
    //        to lack `allowed_scopes`), so this step is normally a no-op; it stays as a guard and as the path for
    //        a database whose taxonomy is somehow still a draft.
    {
      id: '01-reason-codes',
      title: 'standing: version 1 of the reason-code taxonomy is published (a migration now does this)',
      run: async (ctx) => {
        const already = await rt.sql<{ n: string }>(`select count(*)::text as n from standing.reason_code_versions where status = 'published'`);
        if (already[0]?.n !== '0') {
          ctx.note('a published reason-code version already exists; nothing to do');
          return;
        }
        const drafted = ctx.expect(
          'standing.DraftReasonCodeVersion',
          await rt.command(standing.DraftReasonCodeVersion, p('trust-lead').actor, {
            changeSummary: 'Sample seeded reason-code taxonomy version for the slice world, published so Decision Records can be recorded.',
            edits: [],
          }) as never,
        ) as { versionNo: number; codes: number };
        ctx.note(`draft version ${drafted.versionNo} with ${drafted.codes} codes`);
        ctx.expect(
          'standing.PublishReasonCodeVersion',
          await rt.command(standing.PublishReasonCodeVersion, p('trust-lead').actor, {
            versionNo: drafted.versionNo,
            secondApproverUserId: p('content-designer').userId,
            reasoning: 'Sample seeded publication of version one of the reason-code taxonomy, so consequential commands can record Decision Records at all.',
            commandExecutionId: rt.newId(),
          }),
        );
        await relay(ctx, true);
        const published = await rt.sql<{ n: string }>(`select count(*)::text as n from standing.reason_codes r join standing.reason_code_versions v on v.id = r.reason_code_version_id where v.status = 'published'`);
        ctx.note(`published reason codes: ${published[0]?.n}`);
      },
    },

    // ── 0d. Commitment parameters. 25 holds the operational parameters commitments depend on; the migrations
    //        seed them as PROPOSED with their values, and nothing approves them, so on a fresh database every
    //        command that reads one fails `PLATFORM.PARAMETER_MISSING … source: commitment` (labs.DefineEngagement
    //        on `C2.min_notice_days.long` is the one that blocks this slice). Approval is a genuine two-person,
    //        cross-function control (25 §3.9), so the seeder drives it with real staff personas through the real
    //        commands rather than writing the row: the commitment's owner proposes the value ALREADY IN
    //        `ops.commitment_parameters` (the seeder never invents a number) and a second persona from a
    //        different sign-off function approves it.
    //        [these are PROPOSED values approved by SYNTHETIC staff on a local database — not a real sign-off]
    {
      id: '01b-commitment-parameters',
      title: 'ops: commitment owners set, then every proposed parameter approved by two people from different functions',
      run: async (ctx) => {
        // data_owner → the `ops` sign-off function, legal_approver → `legal`, finance_approver → `finance`.
        const ownerFor: Record<string, string> = { ops: 'supply-ops', legal: 'content-designer', finance: 'finance-one' };
        const approverFor: Record<string, string> = { ops: 'content-designer', legal: 'finance-one', finance: 'content-designer' };

        const commitments = await rt.sql<{ code: string; owner_function: string; owner_staff_id: string | null }>(
          `select c.code, c.owner_function, c.owner_staff_id from ops.commitments c
             where exists (select 1 from ops.commitment_parameters p where p.commitment_id = c.id and p.status = 'proposed')
             order by c.code`,
        );
        let owned = 0;
        for (const c of commitments) {
          const ownerKey = ownerFor[c.owner_function];
          if (!ownerKey) {
            ctx.note(`[skip] ${c.code}: owner function ${c.owner_function} has no seeded persona`);
            continue;
          }
          if (c.owner_staff_id) {
            owned += 1;
            continue;
          }
          const set = await rt.command(rt.lookup('ops.SetCommitmentOwner'), p('supply-ops').actor, {
            code: c.code,
            ownerUserId: p(ownerKey).userId,
            reasoning: `Sample seeded owner for ${c.code}: the seeded staff persona for the ${c.owner_function} function, so its parameters have a named owner.`,
            secondApproverUserId: p('content-designer').userId,
            idempotencyKey: stableId(rt.seed, `owner:${c.code}`),
          });
          if (set.ok) owned += 1;
          else ctx.note(`[soft] ops.SetCommitmentOwner(${c.code}) → ${set.error.code}${set.error.details ? ` ${JSON.stringify(set.error.details)}` : ''}`);
        }
        ctx.note(`commitments with an owner: ${owned}/${commitments.length}`);

        const proposed = await rt.sql<{ param_key: string; value: unknown; value_type: string; unit_key: string | null; allowed_values: unknown; owner_function: string }>(
          `select p.param_key, p.value, p.value_type, p.unit_key, p.allowed_values, c.owner_function
             from ops.commitment_parameters p join ops.commitments c on c.id = p.commitment_id
            where p.status = 'proposed' order by p.param_key`,
        );
        let approved = 0;
        const failures: string[] = [];
        /** Every parameter the step did NOT attempt, by reason: a count with no reason hides rows (see below). */
        const skipped: string[] = [];
        for (const row of proposed) {
          const ownerKey = ownerFor[row.owner_function];
          const approverKey = approverFor[row.owner_function];
          if (!ownerKey || !approverKey) {
            // Reported, never silent: this guard used to `continue` quietly, so the step printed
            // "approved 34/39" with no failure line and the five rows it never tried were invisible — which
            // is exactly the shape of a seeder hiding its own gaps. They are all C6's (`research`).
            skipped.push(`${row.param_key} (owner function ${row.owner_function} has no seeded ${!ownerKey ? 'owner' : 'approver'} persona)`);
            continue;
          }
          // The value, type, unit and allowed values all come from the row the migration proposed; only the
          // effective date is the seeder's, so the world is usable from the moment it is seeded.
          const set = await rt.command(rt.lookup('ops.SetCommitmentParameter'), p(ownerKey).actor, {
            paramKey: row.param_key,
            value: row.value,
            valueType: row.value_type,
            ...(row.unit_key ? { unitKey: row.unit_key } : {}),
            ...(Array.isArray(row.allowed_values) && row.allowed_values.length > 0 ? { allowedValues: row.allowed_values } : {}),
            effectiveFrom: new Date(Date.parse(rt.clock.peek()) + 30_000).toISOString(),
            rationale: `Sample seeded proposal of the value already proposed for ${row.param_key}, so the slice world has an effective value for it.`,
          });
          if (!set.ok) {
            failures.push(`SetCommitmentParameter(${row.param_key}) → ${set.error.code}${set.error.details ? ` ${JSON.stringify(set.error.details)}` : ''}`);
            continue;
          }
          const parameterId = (set.value as { parameterId: string }).parameterId;
          const ok = await rt.command(rt.lookup('ops.ApproveCommitmentParameter'), p(approverKey).actor, {
            parameterId,
            reasoning: `Sample seeded second-person approval of ${row.param_key} by a persona from a different sign-off function, exercising the two-person control.`,
          });
          if (ok.ok) approved += 1;
          else failures.push(`ApproveCommitmentParameter(${row.param_key}) → ${ok.error.code}${ok.error.details ? ` ${JSON.stringify(ok.error.details)}` : ''}`);
        }
        // `checkEffectiveFrom` refuses a date at or before `ctx.now`, so every value is proposed effective a
        // little ahead and the injected clock then has to move past it, or every later step reads the
        // parameter as missing — which is exactly what `PLATFORM.PARAMETER_MISSING` meant here before.
        //
        // The instant to move past is READ BACK OUT OF THE DATABASE, not computed from the Node clock. A blind
        // `advance(10 * 60_000)` happened to be enough, but it was arithmetic on one clock about a row written
        // under another: `SeedClock` ticks a second per read, so the injected clock runs minutes ahead of real
        // time inside a loop this size, and the overshoot future-dates every later row in the world for no
        // reason. Advancing to one second past the latest `effective_from` the database actually holds is both
        // sufficient and minimal, whatever the two clocks think of each other.
        // Epoch seconds, not a rendered timestamp: `::text` on a timestamptz is a Postgres-shaped string that
        // `Date.parse` reads only by accident, and the point of this read is to stop guessing about time.
        const latest = await rt.sql<{ epoch: string | null }>(
          `select extract(epoch from max(effective_from))::text as epoch from ops.commitment_parameters where status = 'approved'`,
        );
        if (latest[0]?.epoch) {
          const latestMs = Number(latest[0].epoch) * 1000;
          const gap = latestMs + 1_000 - Date.parse(rt.clock.peek());
          if (gap > 0) rt.clock.advance(gap);
          ctx.note(`latest approved effective_from ${new Date(latestMs).toISOString()}; injected clock advanced ${Math.max(gap, 0)}ms to ${rt.clock.peek()}`);
        }
        await relay(ctx, true);
        ctx.note(`commitment parameters approved by two people: ${approved}/${proposed.length} (attempted ${proposed.length - skipped.length}, not attempted ${skipped.length})`);
        for (const f of failures) ctx.note(`[failed] ${f}`);
        for (const s of skipped) ctx.note(`[skip] ${s}`);
        if (approved + failures.length + skipped.length !== proposed.length) {
          ctx.note(`[defect] ${proposed.length - approved - failures.length - skipped.length} proposed parameters are unaccounted for`);
        }
        const effective = await rt.sql<{ n: string }>(`select count(*)::text as n from ops.commitment_parameters where status = 'approved'`);
        ctx.note(`ops.commitment_parameters approved rows: ${effective[0]?.n}`);
        // Keys the architecture documents state no value for are never proposed by the migration, so they are
        // not in `proposed` at all and no count above would show them. They are named here because each one
        // fails a command closed until the founder sets it (`docs/founder_decisions_needed.md` §4).
        const unseeded = await rt.sql<{ param_key: string }>(
          `select k.param_key from (values ('C2.min_notice_days.short'), ('C2.min_change_notice_days'),
                                          ('C3.min_grace_days.criterion_change'), ('C3.min_grace_days.scope_change'),
                                          ('C5.hold_review_sla_business_days')) as k(param_key)
             where not exists (select 1 from ops.commitment_parameters p where p.param_key = k.param_key)
             order by k.param_key`,
        );
        for (const u of unseeded) ctx.note(`[awaiting founder] ${u.param_key}: no value in any document, so nothing proposes it`);
        if (approved === 0) throw new StepFailure(`no commitment parameter could be approved by seeded staff: ${failures[0] ?? 'no attempts'}`);
      },
    },

    // ── 0b. Practitioner agreement (C19: the apply form needs the version in force) ─────────────────────────────
    {
      id: '02-legal',
      title: 'content: publish and make effective the practitioner agreement version',
      run: async (ctx) => {
        const staffRows = await rt.sql<{ id: string }>(`select id from iam.staff_members where user_id = $1`, [p('content-designer').userId]);
        const staffId = staffRows[0]?.id;
        if (!staffId) throw new StepFailure('content designer has no iam.staff_members row');
        // `20261010230000_content_seed_parameters_and_legal_hub.sql` seeds content.legal_documents only when a
        // legal_approver staff member already exists, which is never true on a fresh reset, so the row the
        // migration owns is inserted here. [reported as a defect]
        await rt.sql(`insert into content.legal_documents (key, page_id, route, audience, hub_group, owner_staff_id)
             values ('practitioner_agreement', 'S-15', '/legal/practitioner-agreement', 'practitioners', 'practitioners', $1)
             on conflict (key) do update set owner_staff_id = excluded.owner_staff_id`,
          [staffId],
        );
        const existing = await rt.sql<{ id: string }>(
          `select v.id from content.legal_document_versions v join content.legal_documents d on d.id = v.legal_document_id
             where d.key = 'practitioner_agreement' order by v.effective_on desc limit 1`,
        );
        if (existing[0]) {
          ctx.note(`a practitioner_agreement version already exists (${existing[0].id}); nothing to do`);
          return;
        }
        const published = ctx.expect(
          'content.PublishLegalDocumentVersion(practitioner_agreement)',
          await rt.command(content.PublishLegalDocumentVersion, p('content-designer').actor, {
            legalDocumentKey: 'practitioner_agreement',
            versionLabel: 'v1.0',
            effectiveOn: new Date(Date.parse(rt.clock.peek()) - 86_400_000).toISOString().slice(0, 10),
            isMaterial: true,
            nonMaterialReason: null,
            plainSummary: ['Sample summary line one.', 'Sample summary line two.'],
            changeSummary: 'Sample initial version for the slice world.',
            sourceSha256: rt.prng.hex(64),
            gitCommitSha: rt.prng.hex(40),
            approvedByStaffId: staffId,
            reasonCode: 'material_change',
            reasoning: 'Sample seeded practitioner agreement version, so the apply form can cite the version in force as C19 requires.',
          }),
        );
        ctx.note(`agreement version ${JSON.stringify(published)}`);
        ctx.soft('content.ApplyEffectiveLegalVersions', await rt.command(content.ApplyEffectiveLegalVersions, rt.systemActor('content.apply_effective_legal_versions', corr()), { batchSize: 50 }));
        await relay(ctx, true);
      },
    },

    // ── 0e. Jurisdiction eligibility (12 §3.7, §4.9). `vetting.jurisdiction_eligibility` is empty on a fresh
    //        database and `resolveEligibility` reports an unlisted country `not_yet` — correctly, since nothing
    //        has been published about it. The consequence is absolute: `labs.DefineEngagement` refuses
    //        `LABS.COUNTRY_NOT_ELIGIBLE` for EVERY country, so no engagement, listing, application, placement,
    //        brief or pay line can exist at all until a legal approver lists one country. No migration seeds a
    //        country (90 §M4: "never hard-coded countries"), so the seeder sets the single jurisdiction the
    //        founder has decided on — the United Kingdom, where the contracting entity is incorporated (D-02,
    //        ADR-0015) — through the real command, as the legal_approver persona.
    //        [a SYNTHETIC legal approver on a local database; a real listing needs the C20 classification
    //         opinion for the jurisdiction, recorded in `docs/founder_decisions_needed.md`]
    {
      id: '02b-eligibility',
      title: 'vetting: the United Kingdom listed as an eligible jurisdiction (nothing can be engaged until one is)',
      run: async (ctx) => {
        const already = await rt.sql<{ eligibility: string }>(
          `select eligibility from vetting.jurisdiction_eligibility where country_code = 'GB' and region_code is null and status = 'current'`,
        );
        if (already[0]) {
          ctx.note(`GB is already listed as ${already[0].eligibility}; nothing to do`);
          return;
        }
        const set = ctx.expect(
          'vetting.SetJurisdictionEligibility(GB)',
          await rt.command(vetting.SetJurisdictionEligibility, p('content-designer').actor, {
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
              'Sample seeded listing of the United Kingdom as eligible on a local database, so the slice world can define an engagement at all. The contracting entity is a UK company (D-02, ADR-0015); a real listing needs the C20 classification opinion for the jurisdiction.',
          }) as never,
        ) as { versionNo: number; decisionRecordRef: string };
        await relay(ctx, true);
        ctx.note(`GB eligible, version ${set.versionNo}, ${set.decisionRecordRef}`);
        const listed = await rt.sql<{ n: string }>(
          `select count(*)::text as n from vetting.jurisdiction_eligibility where status = 'current' and eligibility = 'eligible'`,
        );
        ctx.note(`eligible jurisdictions: ${listed[0]?.n}`);
      },
    },

    // ── 1. Lab org, project, Standard ───────────────────────────────────────────────────────────────────────────
    {
      id: '03-lab',
      title: 'labs: lab org, project and an approved, effective Standard version',
      run: async (ctx) => {
        const project = ctx.expect(
          'labs.CreateProject',
          await rt.command(labs.CreateProject, p('supply-ops').actor, {
            newTenant: { name: 'Sample Lab', sectorLabel: 'frontier_lab', dataRegion: 'eu' },
            name: 'Sample preference project',
            codeName: 'SAMPLE-1',
            securityTier: 'standard',
            timeZone: 'UTC',
            // No MVP command adds a scope to a project that already exists (`CreateProjectScope` creates its own
            // project), and `DraftSowVersion` for an initial SOW refuses without one (13 §3.3, §3.6) — so the
            // scope has to come from here, or step `03c-contract` can never draft the SOW the engagement needs.
            withScope: true,
          }) as never,
        ) as { projectId: string; labOrgId: string };
        world.projectId = project.projectId;
        world.labOrgId = project.labOrgId;
        ctx.note(`lab org ${project.labOrgId}, project ${project.projectId}`);
        await relay(ctx, true);

        const drafted = ctx.expect(
          'labs.DraftStandardVersion',
          await rt.command(labs.DraftStandardVersion, p('supply-ops').actor, {
            newStandard: { projectId: project.projectId, title: 'Sample Standard', slug: 'sample-standard', fieldId: FIELD_INTERNAL_MEDICINE },
          }) as never,
        ) as { standardId: string; standardVersionId: string };
        world.standardId = drafted.standardId;
        world.standardVersionId = drafted.standardVersionId;

        const clause = ctx.expect(
          'labs.SaveStandardClause',
          await rt.command(labs.SaveStandardClause, p('supply-ops').actor, {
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
          }) as never,
        ) as { clauseKey: string; result: 'inserted' | 'updated' };
        /**
         * `labs.SaveStandardClause` answers `{ clauseKey, result }` — it does NOT return the clause's id. The
         * seed read `clause.clauseId` through an `as { clauseId: string }` cast, so `standardClauseId` was
         * silently `undefined` and step `07-qualification` died on "standardClauseId is missing (an earlier step
         * failed)" while every earlier step had in fact passed. The cast is what hid it from `tsc`; the id is
         * read back by its natural key instead, which is also the only key the command gives us.
         */
        const clauseRows = await rt.sql<{ id: string }>(
          `select id from labs.standard_clauses where standard_version_id = $1 and clause_key = $2`,
          [world.standardVersionId, clause.clauseKey],
        );
        const clauseId = clauseRows[0]?.id;
        if (!clauseId) throw new StepFailure(`labs.SaveStandardClause reported ${clause.result} for clause ${clause.clauseKey} but no labs.standard_clauses row carries that key on version ${world.standardVersionId}`);
        world.standardClauseId = clauseId;
        ctx.expect(
          'labs.SubmitStandardVersionForApproval',
          await rt.command(labs.SubmitStandardVersionForApproval, p('supply-ops').actor, { standardVersionId: drafted.standardVersionId, proposedChangeType: 'initial', changeSummary: 'Sample initial Standard.' }),
        );
        // The approval is bound to the version's own content hash, and 13 needs BOTH sides: the lab's approver
        // and ours (qa_lead). The lab member is seeded directly: no MVP command creates a lab membership.
        const hashes = await rt.sql<{ content_sha256: string | null }>(`select content_sha256 from labs.standard_versions where id = $1`, [drafted.standardVersionId]);
        const sha = hashes[0]?.content_sha256;
        if (!sha) throw new StepFailure('labs.SubmitStandardVersionForApproval left content_sha256 null, so no approval can be bound to it');
        world.personas['lab-admin'] = await createPersona(rt, { key: 'lab-admin', displayName: 'Lab Admin', host: 'labs', skipSignIn: true, labOrgId: project.labOrgId }, corr());
        await rt.sql(`insert into iam.lab_memberships (lab_org_id, user_id, role_id, project_scope, status, joined_at)
             select $1, $2, r.id, 'all', 'active', now() from iam.roles r where r.code = 'lab_admin'
             on conflict do nothing`,
          [project.labOrgId, p('lab-admin').userId],
        );
        const labActor = { ...p('lab-admin').actor, kind: 'lab_member' as const, labOrgId: project.labOrgId };
        ctx.expect('labs.ApproveStandardVersion(lab side)', await rt.command(labs.ApproveStandardVersion, labActor as never, { standardVersionId: drafted.standardVersionId, decision: 'approved', contentSha256: sha }));
        ctx.expect('labs.ApproveStandardVersion(platform side)', await rt.command(labs.ApproveStandardVersion, p('supply-ops').actor, { standardVersionId: drafted.standardVersionId, decision: 'approved', contentSha256: sha }));
        const release = ctx.expect(
          'labs.PublishStandardRelease',
          await rt.command(labs.PublishStandardRelease, p('supply-ops').actor, {
            standardVersionId: drafted.standardVersionId,
            changeType: 'initial',
            reasonForPractitioners: 'Sample initial release of the sample Standard.',
            reasoning: 'Sample seeded initial release of the sample Standard, so the slice world has an effective Standard version.',
            secondApproverUserId: p('vetting-reviewer').userId,
          }) as never,
        ) as { standardReleaseId: string };
        world.standardReleaseId = release.standardReleaseId;
        ctx.soft('labs.MakeReleaseEffective', await rt.command(labs.MakeReleaseEffective, rt.systemActor('labs.make_release_effective', corr()), { standardReleaseId: release.standardReleaseId }));
        await relay(ctx, true);
        ctx.note(`standard ${drafted.standardVersionId}, release ${release.standardReleaseId}`);
      },
    },

    // ── 1b. Contracting: the scope, the SOW and both signatures ─────────────────────────────────────────────────
    //  `labs.OpenEngagement` needs a phase of panel_forming/pilot/production AND a signed SOW (13 §4.8 item 2,
    //  §3.13), and only `SendSow` and a fully executed `SignSow` move the phase there (13 §3.4). `DefineEngagement`
    //  also copies `wind_down_billing` from the signed SOW version (13 §4.8 item 1, `35` R-104), so this runs
    //  before 06, not merely before OpenEngagement.
    {
      id: '03c-contract',
      title: 'labs: scope submitted, SOW drafted, sent and signed by both sides (project reaches panel_forming)',
      run: async (ctx) => {
        const contracted = await contractProject(
          rt,
          {
            projectId: need('projectId'),
            // lab_admin holds projects:write and sow:approve (10 §2.2); the persona is aal2 and bound to the tenant.
            labActor: p('lab-admin').actor,
            deliveryLeadActor: p('supply-ops').actor,
            // legal_approver holds sow:approve; the company signatory signs last (13 §4.3 items 4–5).
            companySignatoryActor: p('content-designer').actor,
            fieldIds: [FIELD_INTERNAL_MEDICINE],
            briefTypeCodes: ['pairwise'],
            sectorLabel: 'frontier_lab',
            currency: 'GBP',
            plannedStartOn: new Date(Date.parse(rt.clock.peek()) + 86_400_000).toISOString().slice(0, 10),
            // Over 28 days on purpose: at 28 or under, `SendSow` reads `C2.min_notice_days.short`, which has no
            // decided value and is deliberately unseeded, so a shorter SOW fails closed on PARAMETER_MISSING.
            plannedEndOn: new Date(Date.parse(rt.clock.peek()) + 90 * 86_400_000).toISOString().slice(0, 10),
            practitionerNoticeDays: 14,
            labEndingNoticeDays: 14,
            contentRetentionDays: 90,
            securityTier: 'standard',
            plannedPanelSize: 8,
            expectedHoursPerWeek: 20,
            plannedRateMinor: '9500',
            windDownBilling: 'absorbed',
          },
          (text) => ctx.note(text),
        );
        await relay(ctx, true);
        ctx.note(`sow version ${contracted.sowVersionId}`);
      },
    },

    // ── 2. Pay rate method and cards ────────────────────────────────────────────────────────────────────────────
    {
      id: '04-rates',
      title: 'pay: rate method version with qualification, pairwise and referee_review cards, published',
      run: async (ctx) => {
        const card = (paySubject: string) => ({ paySubject, payLocationGroup: 'global', rateMinor: '9500', rateUnit: 'hour', currency: 'GBP', estimateMinSeconds: 600, estimateMaxSeconds: 1080, capSeconds: 3600 });
        const drafted = ctx.expect(
          'pay.DraftRateMethodVersion',
          await rt.command(rt.lookup('pay.DraftRateMethodVersion'), p('finance-preparer').actor, {
            methodKey: 'sample_method',
            methodName: 'Sample rate method',
            locationPolicy: 'parity',
            overrunCapKind: 'multiple_of_estimate_max',
            overrunCapMultipleBps: 20_000,
            cards: [card('qualification'), card('pairwise'), card('referee_review')],
          }) as never,
        ) as { rateMethodVersionId: string };
        world.rateMethodVersionId = drafted.rateMethodVersionId;
        ctx.expect('pay.SubmitRateMethodForApproval', await rt.command(rt.lookup('pay.SubmitRateMethodForApproval'), p('finance-preparer').actor, { rateMethodVersionId: drafted.rateMethodVersionId }));
        ctx.expect(
          'pay.PublishRateMethodVersion',
          await rt.command(rt.lookup('pay.PublishRateMethodVersion'), p('finance-one').actor, {
            rateMethodVersionId: drafted.rateMethodVersionId,
            secondApproverUserId: p('finance-two').userId,
            reasoning: 'Sample seeded rate method version for the slice world, with cards for qualification, pairwise and referee review time.',
          }),
        );
        await relay(ctx, true);
        const cards = await rt.sql<{ n: string }>(`select count(*)::text as n from pay.rate_cards where rate_method_version_id = $1`, [drafted.rateMethodVersionId]);
        ctx.note(`rate cards: ${cards[0]?.n}`);
      },
    },

    // ── 3. Brief type registry and configurations ───────────────────────────────────────────────────────────────
    {
      id: '05-brief-types',
      title: 'work: brief-type registry synced and the pairwise version activated',
      run: async (ctx) => {
        ctx.expect('work.SyncBriefTypeRegistry', await rt.command(work.SyncBriefTypeRegistry, rt.systemActor('work.sync_brief_type_registry', corr()), { release: 'seed', dryRun: false }));
        const versions = await rt.sql<{ id: string }>(`select v.id from work.brief_type_versions v join work.brief_types t on t.id = v.brief_type_id where t.code = 'pairwise' and v.release = 'seed'`);
        const versionId = versions[0]?.id;
        if (!versionId) throw new StepFailure('work.SyncBriefTypeRegistry registered no pairwise version for release "seed"');
        const status = await rt.sql<{ status: string }>(`select status from work.brief_type_versions where id = $1`, [versionId]);
        if (status[0]?.status === 'active') ctx.note('the pairwise version is already active; nothing to do');
        else ctx.expect('work.ActivateBriefTypeVersion', await rt.command(work.ActivateBriefTypeVersion, p('supply-ops').actor, { versionId }));
        world.briefTypeVersionId = versionId;
        await relay(ctx, true);
        ctx.note(`pairwise brief type version ${versionId}`);
      },
    },

    // ── 4. Engagement, listing, panel ───────────────────────────────────────────────────────────────────────────
    {
      id: '06-engagement',
      title: 'labs + staffing: engagement with a public listing, opened; panel with open intake and a forecast',
      run: async (ctx) => {
        const engagement = ctx.expect(
          'labs.DefineEngagement',
          await rt.command(labs.DefineEngagement, p('supply-ops').actor, {
            projectId: need('projectId'),
            title: 'Sample preference review engagement',
            summary: 'Sample engagement: compare two sample responses against a sample Standard.',
            briefTypeCodes: ['pairwise'],
            requirements: { fieldIds: [FIELD_INTERNAL_MEDICINE] },
            standardId: need('standardId'),
            level: 'practitioner',
            payLocationGroup: 'global',
            rateMinor: '9500',
            rateUnit: 'hour',
            currency: 'GBP',
            hoursPerWeekMin: 5,
            hoursPerWeekMax: 20,
            expectedStartOn: new Date(Date.parse(rt.clock.peek()) + 86_400_000).toISOString().slice(0, 10),
            expectedEndOn: new Date(Date.parse(rt.clock.peek()) + 90 * 86_400_000).toISOString().slice(0, 10),
            timeZone: 'UTC',
            noticeDays: 14,
            monitoringPolicy: 'output_only',
            sectorLabel: 'frontier_lab',
            eligibleCountryCodes: ['GB'],
            placesCount: 4,
            listing: {
              slug: 'sample-preference-review',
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
          }) as never,
        ) as { engagementId: string };
        world.engagementId = engagement.engagementId;
        world.listingSlug = 'sample-preference-review';
        ctx.expect('labs.OpenEngagement', await rt.command(labs.OpenEngagement, p('supply-ops').actor, { engagementId: engagement.engagementId }));
        await relay(ctx, true);
        ctx.note(`engagement ${engagement.engagementId}`);

        const panel = ctx.expect(
          'staffing.CreatePanel',
          await rt.command(staffing.CreatePanel, p('supply-ops').actor, { fieldId: FIELD_INTERNAL_MEDICINE, slug: 'sample-internal-medicine', displayNameKey: 'panel.sample_internal_medicine', isListed: true }) as never,
        ) as { panelId: string };
        world.panelId = panel.panelId;
        /**
         * Intake cannot simply be set: `14 §3.1` admits `waitlist_only → open` only while
         * `panels.forecast_status = 'current'`, and `14 §3.3` makes the job
         * `staffing.compute_demand_forecasts` the ONLY transition into `current` — a new panel waits for the
         * daily cron, because `CreatePanel` triggers no recompute and `staffing.on_sow_signed` fired before this
         * panel existed. So the seeder runs the job itself, which is what `openPanelIntake` does before setting
         * intake, and why this step previously died on
         * `STAFFING.FORECAST_NOT_CURRENT {"placesRecommended":0,"idle":0}`.
         *
         * A second approver is named because the forecast recommends 0 places for a panel with no worked
         * history (`h_med` is unknown, so `N(w) = 0`), and 8 places is above the recommendation.
         */
        await openPanelIntake(rt, ctx, {
          panelId: panel.panelId,
          placesSet: 8,
          actor: p('supply-ops'),
          secondApprover: p('trust-lead'),
          reasoning:
            'Sample seeded panel intake so the slice can admit an applicant rather than only waitlist them, per 90 section 7.2. Signed demand exists on the field and the panel has no members yet, so the forecast recommends no places and a second approver opens them.',
        });
        await relay(ctx, true);
        ctx.note(`panel ${panel.panelId}`);
      },
    },

    // ── 5. Qualification with six items ─────────────────────────────────────────────────────────────────────────
    {
      id: '07-qualification',
      title: 'vetting + work: score bands, a published qualification, its brief config and six items',
      run: async (ctx) => {
        const schemes = await rt.sql<{ id: string; status: string }>(`select id, status from vetting.score_band_schemes order by version_no desc limit 1`);
        const schemeId = schemes[0]?.id;
        if (!schemeId) throw new StepFailure('no vetting.score_band_schemes row (D-61 v1 bands are reference data)');
        world.bandSchemeId = schemeId;
        if (schemes[0]?.status !== 'published') {
          ctx.expect(
            'vetting.PublishScoreBandScheme',
            await rt.command(vetting.PublishScoreBandScheme, p('supply-ops').actor, { schemeId, approvedBy: p('vetting-reviewer').userId, reasonCode: 'QUAL-DEF/band_scheme_published', reasoning: 'Sample seeded A to E score bands for the slice world, taking the seeded default scheme unchanged.' }),
          );
        }

        const rateCards0 = await rt.sql<{ id: string }>(`select id from pay.rate_cards where rate_method_version_id = $1 and pay_subject = 'qualification' limit 1`, [need('rateMethodVersionId')]);
        const rateCardId0 = rateCards0[0]?.id;
        if (!rateCardId0) throw new StepFailure('no pay.rate_cards row for pay_subject = qualification');
        const draft0 = ctx.expect(
          'vetting.DraftQualificationVersion',
          await rt.command(vetting.DraftQualificationVersion, p('supply-ops').actor, {
            create: { slug: 'sample-preference-qualification', name: 'Sample preference qualification', fieldId: FIELD_INTERNAL_MEDICINE },
            format: 'written',
            description: 'Sample qualification: six sample pairwise briefs graded against the sample Standard.',
            standardVersionId: need('standardVersionId'),
            labOrgId: need('labOrgId'),
            briefCount: 6,
            briefTypeIds: [],
            rateCardId: rateCardId0,
            estimateMinSeconds: 600,
            estimateMaxSeconds: 1080,
            bandSchemeId: schemeId,
            thresholdBandCode: 'meets',
            criteria: [
              { key: 'accuracy', label: 'Sample accuracy', clause_ids: [need('standardClauseId')], weight_bps: 5_000 },
              { key: 'reasoning', label: 'Sample reasoning', clause_ids: [need('standardClauseId')], weight_bps: 5_000 },
            ],
            aggregationMethod: 'median_per_criterion_min_overall',
            maxAttempts: 2,
            cooloffDays: 14,
            aiToolsPolicy: 'not_allowed',
          }) as never,
        ) as { versionId: string; qualificationId: string };
        world.qualificationId = draft0.qualificationId;
        world.qualificationVersionId = draft0.versionId;
        const qualificationId = draft0.qualificationId;

        // The qualification's own brief configuration (scope `qualification`) and its six items.
        const qualConfig = ctx.expect(
          'work.DraftBriefConfigVersion(qualification scope)',
          await rt.command(work.DraftBriefConfigVersion, p('supply-ops').actor, {
            scopeType: 'qualification',
            scopeId: qualificationId,
            // No tenant: C15 (15 §1.3) is "qualification-set items carry no tenant", and 12 §2.2 sets
            // `lab_org_id` "only when the item set is client-provided (Q-3, D-09)", which is undecided and which
            // `work.AddQualificationItems` therefore refuses. `DraftBriefConfigVersion` requires a tenant for
            // `engagement` scope only, so this was never needed — it just quietly marked the seeded qualification
            // as client-provided.
            labOrgId: null,
            briefTypeVersionId: need('briefTypeVersionId'),
            config: PAIRWISE_CONFIG,
            estimateMinSeconds: 600,
            estimateMaxSeconds: 1080,
          }) as never,
        ) as { configVersionId: string };
        ctx.expect('work.PublishBriefConfigVersion(qualification)', await rt.command(work.PublishBriefConfigVersion, p('supply-ops').actor, { configVersionId: qualConfig.configVersionId, changeClass: 'initial' }));
        world.qualConfigVersionId = qualConfig.configVersionId;
        await relay(ctx, true);

        ctx.expect(
          'vetting.PublishQualificationVersion',
          await rt.command(vetting.PublishQualificationVersion, p('supply-ops').actor, { versionId: draft0.versionId, approvedBy: p('vetting-reviewer').userId, reasonCode: 'QUAL-DEF/version_published', reasoning: 'Sample seeded qualification version for the slice world, with six sample pairwise briefs and one criterion.' }),
        );
        ctx.expect(
          'vetting.LinkQualificationToEngagement',
          await rt.command(vetting.LinkQualificationToEngagement, p('supply-ops').actor, { qualificationId: world.qualificationId, labOrgId: need('labOrgId'), engagementId: need('engagementId'), acceptedBandCode: 'meets' }),
        );
        await relay(ctx, true);

        // 15 §5.1 `work.AddQualificationItems`, not `ImportItems`: `ImportItems` is the lab's engagement-scoped,
        // tenant-matched, API-key import (L-17, A-07) and refuses a `qualification`-scoped configuration with
        // `WORK.CONFIG_NOT_PUBLISHED {unmet: 'scope_type', hint: 'work.AddQualificationItems'}` — which is the
        // error this step used to die on, naming the wrong precondition. A qualification item carries no tenant
        // at all (C15), so the actor is staff holding `brief_configs:write` (`supply-ops` holds `delivery_lead`),
        // not an API key; there is no `item_imports` row, so nothing to drain, and no `external_ref` (its unique
        // index is tenant- and project-scoped, so on a platform set it would constrain nothing).
        const qualItems = ctx.expect(
          'work.AddQualificationItems(qual)',
          await rt.command(work.AddQualificationItems, p('supply-ops').actor, {
            qualificationId,
            briefConfigVersionId: qualConfig.configVersionId,
            rows: Array.from({ length: 6 }, (_, i) => ({ content: itemContent(i + 1), priority: 6 - i })),
            idempotencyKey: `seed-qual-items-${qualConfig.configVersionId}`,
          }) as never,
        ) as { itemIds: string[]; acceptedCount: number; rejectedCount: number; alreadyPresentCount: number; errors: { row: number; path: string; code: string }[] };
        if (qualItems.itemIds.length !== 6) {
          throw new StepFailure(
            `work.AddQualificationItems(qual) returned ${qualItems.itemIds.length} items ` +
              `(${qualItems.acceptedCount} created, ${qualItems.alreadyPresentCount} already present, ` +
              `${qualItems.rejectedCount} rows rejected): ${JSON.stringify(qualItems.errors)}`,
          );
        }
        world.qualItemIds = qualItems.itemIds;
        ctx.note(`qualification ${world.qualificationId} with ${world.qualItemIds.length} items`);
      },
    },

    // ── 6. Production brief configuration and items ─────────────────────────────────────────────────────────────
    {
      id: '08-production-items',
      title: 'work: engagement-scoped pairwise configuration and production items',
      run: async (ctx) => {
        const config = ctx.expect(
          'work.DraftBriefConfigVersion(engagement scope)',
          await rt.command(work.DraftBriefConfigVersion, p('supply-ops').actor, {
            scopeType: 'engagement',
            scopeId: need('engagementId'),
            labOrgId: need('labOrgId'),
            briefTypeVersionId: need('briefTypeVersionId'),
            config: PAIRWISE_CONFIG,
            estimateMinSeconds: 600,
            estimateMaxSeconds: 1080,
            validatedStandardVersionId: need('standardVersionId'),
          }) as never,
        ) as { configVersionId: string };
        ctx.expect('work.PublishBriefConfigVersion(engagement)', await rt.command(work.PublishBriefConfigVersion, p('supply-ops').actor, { configVersionId: config.configVersionId, changeClass: 'initial' }));
        world.prodConfigVersionId = config.configVersionId;
        await relay(ctx, true);
        world.prodItemIds = await importItems(ctx, config.configVersionId, 3, 'prod');
        ctx.note(`${world.prodItemIds.length} production items`);
      },
    },

    // ── 7a. The Referee ladder (19): a Referee must hold the `referee` level in the field before 16 will
    //        qualify them, and the only path there is panel membership → initial level → automatic promotion to
    //        Senior Practitioner → an application for Referee decided by a qa_lead. The seeder walks it with the
    //        real commands and trivially-satisfiable criteria.
    {
      id: '09-referee-levels',
      title: 'record: level criteria published and the two Referee personas climbed to the `referee` level',
      run: async (ctx) => {
        const memberships: Record<string, string> = {};
        for (const key of ['referee-a', 'referee-b']) {
          const membershipId = await admitToPanel(ctx, p(key));
          memberships[key] = membershipId;
          ctx.note(`${key} panel membership ${membershipId}`);
        }
        try {
        const criterion = { key: 'accepted_briefs', label_key: 'levels.criteria.accepted_briefs', source: 'quality.accepted_briefs_in_field', comparator: 'gte', threshold: 0, window: 'all', min_n: 0 };
        const criteriaVersions: Record<string, string> = {};
        for (const [levelCode, decisionMode, deciderRule] of [
          ['senior_practitioner', 'automatic', null],
          ['referee', 'application', 'qa_lead_in_field'],
        ] as const) {
          const drafted = ctx.expect(
            `record.DraftLevelCriteria(${levelCode})`,
            await rt.command(record.DraftLevelCriteria, p('supply-ops').actor, {
              levelCode,
              criteria: [criterion],
              decisionMode,
              requiresCalibration: false,
              deciderRule,
              payRateMethodVersionId: need('rateMethodVersionId'),
              payStepKey: `sample.${levelCode}`,
            }) as never,
          ) as { criteriaVersionId: string };
          ctx.expect(
            `record.PublishLevelCriteria(${levelCode})`,
            await rt.command(record.PublishLevelCriteria, p('supply-ops').actor, {
              criteriaVersionId: drafted.criteriaVersionId,
              effectiveFrom: new Date(Date.parse(rt.clock.peek()) + 30_000).toISOString(),
              secondApproverUserId: p('vetting-reviewer').userId,
              reasoning: 'Sample seeded level criteria so the slice world can climb to the Referee level, as 19 section 3.9 describes.',
            }),
          );
          criteriaVersions[levelCode] = drafted.criteriaVersionId;
        }
        await relay(ctx, true);

        for (const key of ['referee-a', 'referee-b']) {
          const persona = p(key);
          const membershipId = memberships[key] as string;
          ctx.expect(
            `record.AssignInitialLevel(${key})`,
            await rt.command(record.AssignInitialLevel, rt.systemActor('record.assign_initial_level', corr()), { practitionerId: persona.practitionerId as string, fieldId: FIELD_INTERNAL_MEDICINE, membershipId }),
          );
          ctx.expect(
            `record.PromoteLevel(${key} → senior_practitioner)`,
            await rt.command(record.PromoteLevel, rt.systemActor('record.evaluate_level_criteria', corr()), {
              practitionerId: persona.practitionerId as string,
              fieldId: FIELD_INTERNAL_MEDICINE,
              criteriaVersionId: criteriaVersions['senior_practitioner'] as string,
            }),
          );
          const application = ctx.expect(
            `record.ApplyForLevel(${key} → referee)`,
            await rt.command(record.ApplyForLevel, persona.actor, { fieldId: FIELD_INTERNAL_MEDICINE, targetLevelCode: 'referee' }) as never,
          ) as { applicationId: string };
          await relay(ctx, true);
          ctx.soft(`record.AssignPromotionDecider(${key})`, await rt.command(record.AssignPromotionDecider, p('supply-ops').actor, { applicationId: application.applicationId, deciderUserId: p('supply-ops').userId }));
          const lock = await rt.sql<{ lock_version: number }>(`select lock_version from record.promotion_applications where id = $1`, [application.applicationId]);
          ctx.expect(
            `record.DecidePromotion(${key})`,
            await rt.command(record.DecidePromotion, p('supply-ops').actor, {
              applicationId: application.applicationId,
              outcome: 'promoted',
              reasoning: 'Sample seeded promotion to the Referee level, so the slice world has a Referee who can review submissions.',
              declineReasons: [],
              lockVersion: lock[0]?.lock_version ?? 1,
            }),
          );
          await relay(ctx, true);
          const level = await rt.sql<{ level_code: string }>(`select level_code from record.level_assignments where practitioner_id = $1 and field_id = $2 and ended_at is null order by started_at desc limit 1`, [persona.practitionerId, FIELD_INTERNAL_MEDICINE]);
          ctx.note(`${key} level: ${level[0]?.level_code ?? 'none'}`);
        }
        } catch (error) {
          // The ladder is a hard blocker reported in the run report; the panel admissions above still stand.
          ctx.note(`[blocked] Referee ladder: ${error instanceof StepFailure ? error.detail : `${(error as Error).name}: ${(error as Error).message}`}`);
        }
      },
    },

    // ── 7. Referees qualified on the field ──────────────────────────────────────────────────────────────────────
    {
      id: '10-referees',
      title: 'quality: two Referees qualified on the field and assigned to the project',
      run: async (ctx) => {
        for (const key of ['referee-a', 'referee-b']) {
          const persona = p(key);
          const proposed = ctx.expect(
            `quality.ProposeRefereeQualification(${key})`,
            await rt.command(rt.lookup('quality.ProposeRefereeQualification'), p('supply-ops').actor, { practitionerId: persona.practitionerId as string, fieldId: FIELD_INTERNAL_MEDICINE }) as never,
          ) as { qualificationId: string };
          ctx.expect(`quality.QualifyReferee(${key})`, await rt.command(rt.lookup('quality.QualifyReferee'), p('supply-ops').actor, { qualificationId: proposed.qualificationId, reasoning: 'Sample seeded Referee qualification for the slice world, so a Referee can review the seeded submissions.' }));
          ctx.expect(
            `quality.AssignRefereeToProject(${key})`,
            await rt.command(rt.lookup('quality.AssignRefereeToProject'), p('supply-ops').actor, {
              qualificationId: proposed.qualificationId,
              labOrgId: need('labOrgId'),
              projectId: need('projectId'),
              projectFieldId: FIELD_INTERNAL_MEDICINE,
              engagementId: need('engagementId'),
              reasoning: 'Sample seeded assignment of this Referee to the sample project, so sampled submissions have a reviewer.',
            }),
          );
        }
        ctx.expect(
          'quality.ActivateReviewPolicy',
          await rt.command(rt.lookup('quality.ActivateReviewPolicy'), p('supply-ops').actor, { labOrgId: need('labOrgId'), projectId: need('projectId'), engagementId: need('engagementId'), briefType: 'pairwise', purpose: 'production' }),
        );
        await relay(ctx, true);
      },
    },

    // ── 8. Step 2 of 90 §7.3: apply ─────────────────────────────────────────────────────────────────────────────
    {
      id: '11-apply',
      title: 'vetting: application intent from the listing, converted, completed (E-01, E-05)',
      run: async (ctx) => {
        const applicant = p('applicant');
        const agreement = await rt.sql<{ id: string }>(`select v.id from content.legal_document_versions v join content.legal_documents d on d.id = v.legal_document_id
             where d.key = 'practitioner_agreement' order by v.effective_on desc limit 1`,
        );
        const agreementVersionId = agreement[0]?.id;
        if (!agreementVersionId) throw new StepFailure('no practitioner_agreement version in content.legal_document_versions (step 02-legal failed)');

        const open = await rt.sql<{ id: string; status: string; checklist_version: number }>(
          `select id, status, checklist_version from vetting.applications where practitioner_id = $1 order by created_at desc limit 1`,
          [applicant.practitionerId],
        );
        if (open[0]) {
          world.applicationId = open[0].id;
          ctx.note(`an application already exists for the applicant (${open[0].id}, ${open[0].status}); reusing it`);
          return;
        }
        const intent = ctx.expect(
          'vetting.StartApplicationIntent',
          await rt.command(vetting.StartApplicationIntent, { kind: 'anonymous', userId: null, correlationId: corr(), locale: 'en', timeZone: 'UTC' }, {
            targetType: 'engagement',
            engagementId: need('engagementId'),
            displayName: 'CANARY-NAME-7Q2K Sample Practitioner',
            emailSha256: applicant.emailSha256,
            ipSha256: rt.prng.hex(64),
            panelId: null,
            linkedinUrl: null,
            registryUrl: null,
            declaresNoLinkedin: true,
            agreementVersionId,
            eligibilityAck: true,
            source: 'listing',
            botCheck: 'passed',
          }) as never,
        ) as { intentId: string };
        world.intentId = intent.intentId;

        const converted = ctx.expect(
          'vetting.ConvertApplicationIntent',
          await rt.command(vetting.ConvertApplicationIntent, applicant.actor, { practitionerId: applicant.practitionerId as string, emailSha256: applicant.emailSha256 }) as never,
        ) as { applicationId?: string };
        await relay(ctx, true);
        const applications = await rt.sql<{ id: string; status: string; checklist_version: number }>(`select id, status, checklist_version from vetting.applications where practitioner_id = $1 order by created_at desc limit 1`,
          [applicant.practitionerId],
        );
        const application = applications[0];
        if (!application) throw new StepFailure(`ConvertApplicationIntent produced no vetting.applications row (returned ${JSON.stringify(converted)})`);
        world.applicationId = application.id;
        ctx.note(`application ${application.id} status ${application.status}`);

        ctx.soft('vetting.RefreshApplicationChecklist', await rt.command(vetting.RefreshApplicationChecklist, rt.systemActor('vetting.refresh_application_checklist', corr()), { applicationId: application.id, causeEventId: rt.newId() }));
        const fresh = await rt.sql<{ checklist_version: number }>(`select checklist_version from vetting.applications where id = $1`, [application.id]);
        ctx.expect(
          'vetting.MarkApplicationComplete',
          await rt.command(vetting.MarkApplicationComplete, p('applicant').actor, { applicationId: application.id, checklistVersion: fresh[0]?.checklist_version ?? application.checklist_version }),
        );
        await relay(ctx, true);
        const clocks = await rt.sql<{ n: string }>(`select count(*)::text as n from platform.sla_clocks where subject_id = $1`, [application.id]);
        ctx.note(`SLA clocks on the application: ${clocks[0]?.n}`);
      },
    },

    // ── 9. Step 3: the paid qualification brief ──────────────────────────────────────────────────────────────────
    {
      id: '12-qualification-brief',
      title: 'vetting + work: qualification attempt started, briefs issued, one submitted with work-log time (E-12)',
      run: async (ctx) => {
        const applicant = p('applicant');
        const attempt = ctx.expect(
          'vetting.StartQualificationAttempt',
          await rt.command(vetting.StartQualificationAttempt, applicant.actor, { qualificationId: need('qualificationId'), applicationId: need('applicationId'), idempotencyKey: `seed-attempt-${need('applicationId')}` }) as never,
        ) as { attemptId: string };
        world.attemptId = attempt.attemptId;
        ctx.expect('work.IssueQualificationBriefs', await rt.command(work.IssueQualificationBriefs, rt.systemActor('work.issue_qualification_briefs', corr()), { attemptId: attempt.attemptId }));
        await relay(ctx, true);
        const briefs = await rt.sql<{ id: string }>(`select id from work.briefs where pool_type = 'qualification' and practitioner_id = $1 order by reserved_at`, [applicant.practitionerId]);
        world.qualBriefIds = briefs.map((b) => b.id);
        if (world.qualBriefIds.length === 0) throw new StepFailure('work.IssueQualificationBriefs created no work.briefs rows');
        ctx.note(`${world.qualBriefIds.length} qualification briefs`);

        for (const briefId of world.qualBriefIds) {
          const submissionId = await workOneBrief(ctx, applicant, briefId);
          world.qualSubmissionIds.push(submissionId);
        }
        await relay(ctx, true);
        const lines = await rt.sql<{ n: string; secs: string }>(`select count(*)::text as n, coalesce(sum(credited_seconds),0)::text as secs from pay.pay_lines where practitioner_id = $1 and pay_subject = 'qualification'`,
          [applicant.practitionerId],
        );
        ctx.note(`qualification pay lines: ${lines[0]?.n} (${lines[0]?.secs}s) — pay.c1 qualification paid regardless of result`);
        if (lines[0]?.n === '0') throw new StepFailure('no pay.pay_lines accrued for the qualification briefs (work.work_session.closed → 17 hand-off, R-101 / pay.c1)');
      },
    },

    // ── 10. Step 4: the Referee grades the qualification ────────────────────────────────────────────────────────
    {
      id: '13-grade-qualification',
      title: 'quality + vetting: Referee reviews each qualification submission; result issued with a DR (W-05, E-14)',
      run: async (ctx) => {
        const referee = p('referee-a');
        ctx.expect(
          'vetting.AssignQualificationGrader',
          await rt.command(vetting.AssignQualificationGrader, p('supply-ops').actor, { attemptId: need('attemptId'), graderKind: 'referee', graderId: referee.practitionerId as string }),
        );
        for (const submissionId of world.qualSubmissionIds) {
          const reviewId = await refereeReview(ctx, referee, submissionId, 'qualification');
          ctx.expect('vetting.RecordQualificationGrade', await rt.command(vetting.RecordQualificationGrade, p('supply-ops').actor, { attemptId: need('attemptId'), kind: 'review', reviewId, submissionId }));
        }
        ctx.expect('vetting.SubmitQualificationAttempt', await rt.command(vetting.SubmitQualificationAttempt, p('applicant').actor, { attemptId: need('attemptId'), attestationCopySha256: rt.prng.hex(64), attested: true }));
        await relay(ctx, true);
        ctx.expect(
          'vetting.IssueQualificationResult',
          await rt.command(vetting.IssueQualificationResult, p('supply-ops').actor, {
            attemptId: need('attemptId'),
            criteria: [
              { key: 'accuracy', bandCode: 'meets', reason: 'Sample reason: the sample verdicts cited the sample clause.' },
              { key: 'reasoning', bandCode: 'meets', reason: 'Sample reason: the sample reasons explained the sample preference.' },
            ],
            summary: 'Sample qualification summary for the slice world.',
            bandCode: 'meets',
          }),
        );
        await relay(ctx, true);
        const drs = await rt.sql<{ n: string }>(`select count(*)::text as n from standing.decision_records where action_key like 'QUAL-RESULT%'`);
        ctx.note(`QUAL-RESULT decision records: ${drs[0]?.n}`);
      },
    },

    // ── 11. Step 5: ops admits ──────────────────────────────────────────────────────────────────────────────────
    {
      id: '14-admit',
      title: 'vetting + staffing: a human decides the application; AdmitToPanel runs on the decision event (A-02, A-03)',
      run: async (ctx) => {
        const reviewer = p('vetting-reviewer');
        ctx.soft('vetting.AssignApplication', await rt.command(vetting.AssignApplication, reviewer.actor, { applicationId: need('applicationId'), assigneeId: reviewer.userId }));
        const draft = ctx.expect(
          'vetting.DraftVettingDecision',
          await rt.command(vetting.DraftVettingDecision, reviewer.actor, {
            applicationId: need('applicationId'),
            outcome: 'admit',
            reasonCode: 'APP/meets_panel_requirements',
            reasoning: 'Sample reasoning: the sample qualification result met the sample threshold band for this sample panel.',
          }) as never,
        ) as { draftId: string; lockVersion?: number };
        const snapshot = await rt.sql<{ sha: string | null }>(`select preview_snapshot_sha256 as sha from vetting.vetting_decisions where id = $1`, [draft.draftId]);
        const lock = await rt.sql<{ lock_version: number }>(`select lock_version from vetting.vetting_decisions where id = $1`, [draft.draftId]);
        const decided = ctx.expect(
          'vetting.DecideApplication',
          await rt.command(vetting.DecideApplication, reviewer.actor, {
            draftId: draft.draftId,
            previewSnapshotSha256: snapshot[0]?.sha ?? rt.prng.hex(64),
            lockVersion: lock[0]?.lock_version ?? 1,
          }) as never,
        );
        world.vettingDecisionId = draft.draftId;
        ctx.note(`decision ${draft.draftId} ${JSON.stringify(decided)}`);
        await relay(ctx);
        const memberships = await rt.sql<{ n: string }>(`select count(*)::text as n from staffing.panel_memberships where practitioner_id = $1`, [p('applicant').practitionerId]);
        ctx.note(`panel memberships: ${memberships[0]?.n}`);
        if (memberships[0]?.n === '0') throw new StepFailure('staffing.AdmitToPanel did not run on vetting.application.decided (R-036 hand-off)');
      },
    },

    // ── 12. Step 6: placement ───────────────────────────────────────────────────────────────────────────────────
    {
      id: '15-placement',
      title: 'staffing: offer composed, sent, accepted; placement started and marked ready (work eligibility)',
      run: async (ctx) => {
        const offer = ctx.expect(
          'staffing.ComposeOffer',
          await rt.command(staffing.ComposeOffer, p('supply-ops').actor, {
            engagementId: need('engagementId'),
            manual: { practitionerId: p('applicant').practitionerId as string, reasonCode: 'MATCH-SKIP/other_with_note', note: 'Sample seeded manual offer for the slice world, composed for the admitted sample practitioner.' },
          }) as never,
        ) as { offerId: string };
        ctx.expect('staffing.SendOffers', await rt.command(staffing.SendOffers, p('supply-ops').actor, { engagementId: need('engagementId'), offerIds: [offer.offerId] }));
        await relay(ctx, true);
        const revision = await rt.sql<{ revision_no: number }>(`select revision_no from staffing.offers where id = $1`, [offer.offerId]);
        ctx.expect(
          'staffing.AcceptOffer',
          await rt.command(staffing.AcceptOffer, p('applicant').actor, { offerId: offer.offerId, revisionNo: revision[0]?.revision_no ?? 1, monitoringPolicyVersionRef: 'sample-monitoring-v1' }),
        );
        const placement = ctx.expect('staffing.StartPlacement', await rt.command(staffing.StartPlacement, p('supply-ops').actor, { offerId: offer.offerId }) as never) as { placementId: string };
        world.placementId = placement.placementId;
        ctx.expect('staffing.MarkPlacementReady', await rt.command(staffing.MarkPlacementReady, p('supply-ops').actor, { placementId: placement.placementId }));
        await relay(ctx);
        const eligibility = await rt.sql<{ ready_at: string | null }>(`select ready_at from work.work_eligibility where placement_id = $1`, [placement.placementId]);
        if (eligibility.length === 0) throw new StepFailure('staffing.placement.* did not produce a work.work_eligibility row (R-040 hand-off)');
        if (!eligibility[0]?.ready_at) throw new StepFailure('work.work_eligibility.ready_at is null after MarkPlacementReady (R-040)');
        ctx.note(`placement ${placement.placementId} ready at ${eligibility[0]?.ready_at}`);
      },
    },

    // ── 13. Step 7: the production brief ────────────────────────────────────────────────────────────────────────
    {
      id: '16-production-brief',
      title: 'work: ReserveNextBrief on the production pool, worked and submitted (W-01, W-02, W-06)',
      run: async (ctx) => {
        const applicant = p('applicant');
        const reserved = ctx.expect(
          'work.ReserveNextBrief',
          // `work.ReserveNextBrief` declares `idempotencyKey: z.uuid()` (13 §5.1 line 1887: the key is a UUID),
          // so a readable `seed-…` label is refused with `WORK.INPUT_INVALID {idempotencyKey, invalid_format}`.
          await rt.command(work.ReserveNextBrief, applicant.actor, { engagementId: need('engagementId'), idempotencyKey: stableId(rt.seed, `reserve:${need('engagementId')}`) }) as never,
        ) as { briefId: string };
        world.prodBriefId = reserved.briefId;
        await relay(ctx, true);
        world.prodSubmissionId = await workOneBrief(ctx, applicant, reserved.briefId);
        await relay(ctx, true);
        const pinned = await rt.sql<{ standard_version_id: string | null }>(`select standard_version_id from work.briefs where id = $1`, [reserved.briefId]);
        ctx.note(`brief ${reserved.briefId} pinned Standard ${pinned[0]?.standard_version_id ?? 'NULL'}`);
        if (!pinned[0]?.standard_version_id) throw new StepFailure('work.c3_brief_pin_immutable: the reserved production brief has no pinned standard_version_id');
        const lines = await rt.sql<{ n: string }>(`select count(*)::text as n from pay.pay_lines where brief_id = $1`, [reserved.briefId]);
        if (lines[0]?.n === '0') throw new StepFailure('no pay line accrued on submission of the production brief (R-101)');
        ctx.note(`pay lines on the production brief: ${lines[0]?.n}`);
      },
    },

    // ── 14. Step 8: the Referee review ──────────────────────────────────────────────────────────────────────────
    {
      id: '17-review',
      title: 'quality: the production submission is sampled, reviewed and accepted; the pay line is accepted (W-05)',
      run: async (ctx) => {
        const referee = p('referee-b');
        await refereeReview(ctx, referee, need('prodSubmissionId'), 'production');
        await relay(ctx);
        const accepted = await rt.sql<{ status: string }>(`select status from pay.pay_lines where brief_id = $1 order by accrued_at limit 1`, [need('prodBriefId')]);
        ctx.note(`production pay line status after review: ${accepted[0]?.status ?? 'none'}`);
      },
    },

    // ── 15. Step 9: cycle close and the two-person pay run ──────────────────────────────────────────────────────
    {
      id: '18-pay-run',
      title: 'pay: cycle closed, run prepared, two distinct finance approvals, statements, sent in test mode (A-16, A-17)',
      run: async (ctx) => {
        ctx.soft('pay.OpenAccountingPeriod', await rt.command(rt.lookup('pay.OpenAccountingPeriod'), rt.systemActor('pay.open_accounting_period', corr()), {}));
        ctx.soft('pay.OpenCycles', await rt.command(rt.lookup('pay.OpenCycles'), rt.systemActor('pay.open_cycles', corr()), {}));
        ctx.soft('pay.EnsurePayee', await rt.command(rt.lookup('pay.EnsurePayee'), rt.systemActor('pay.ensure_payee', corr()), { practitionerId: p('applicant').practitionerId as string, contractCurrency: 'GBP' }));
        await relay(ctx, true);
        // The cycle closes only once its cutoff has passed; the injected clock moves past it (the seeder owns
        // time, so no sleeping and no raw UPDATE of the cycle).
        const cutoffs = await rt.sql<{ cutoff_at: string }>(`select cutoff_at from pay.pay_cycles where status = 'open' order by cutoff_at limit 1`);
        if (cutoffs[0]) {
          const skip = Date.parse(cutoffs[0].cutoff_at) - Date.parse(rt.clock.peek()) + 60_000;
          if (skip > 0) {
            rt.clock.advance(skip);
            ctx.note(`clock advanced ${Math.round(skip / 3_600_000)}h past the cycle cutoff ${cutoffs[0].cutoff_at}`);
          }
        }
        ctx.soft('pay.CloseCycle', await rt.command(rt.lookup('pay.CloseCycle'), rt.systemActor('pay.close_cycle', corr()), {}));
        await relay(ctx, true);
        const cycles = await rt.sql<{ id: string; status: string }>(`select id, status from pay.pay_cycles order by cutoff_at desc limit 3`);
        ctx.note(`cycles: ${cycles.map((c) => `${c.id.slice(0, 8)}:${c.status}`).join(', ')}`);
        const closed = cycles.find((c) => c.status === 'closed');
        let run: { payRunId: string; inputsSha256?: string };
        if (closed) {
          world.cycleId = closed.id;
          run = ctx.expect('pay.PreparePayRun', await rt.command(rt.lookup('pay.PreparePayRun'), p('finance-preparer').actor, { cycleId: closed.id }) as never) as typeof run;
        } else {
          // `pay.CloseCycle` compares `cutoff_at` with the DATABASE `now()`, not with `ctx.now`, so a seeded world
          // cannot close its cycle without waiting in real time. [reported as a defect] The two-person control,
          // the statement and E-30 are still exercised through the ad-hoc run path (17 §4.4).
          ctx.note('pay.CloseCycle could not close the open cycle (it reads the database clock); falling back to pay.CreateAdHocPayRun');
          run = ctx.expect(
            'pay.CreateAdHocPayRun',
            await rt.command(rt.lookup('pay.CreateAdHocPayRun'), p('finance-preparer').actor, { purpose: 'late_remediation', practitionerIds: [p('applicant').practitionerId as string] }) as never,
          ) as typeof run;
        }
        world.payRunId = run.payRunId;
        const inputs = await rt.sql<{ inputs_sha256: string }>(`select inputs_sha256 from pay.pay_runs where id = $1`, [run.payRunId]);
        const sha = run.inputsSha256 ?? inputs[0]?.inputs_sha256;
        if (!sha) throw new StepFailure('pay.PreparePayRun produced no inputs_sha256 to approve against');

        // 17 §4.4: the preparer marks the run ready, and `ready_by` may not then approve it, so the two
        // approvals come from two further finance approvers.
        ctx.expect('pay.MarkPayRunReady(preparer)', await rt.command(rt.lookup('pay.MarkPayRunReady'), p('finance-preparer').actor, { payRunId: run.payRunId }));

        ctx.expect('pay.ApprovePayRun(finance-one)', await rt.command(rt.lookup('pay.ApprovePayRun'), p('finance-one').actor, { payRunId: run.payRunId, inputsSha256: sha, reasoning: 'Sample first finance approval of the seeded pay run, recorded by the first of two distinct approvers.', idempotencyKey: `seed-approve-1-${run.payRunId}` }));
        const sameAgain = await rt.command(rt.lookup('pay.ApprovePayRun'), p('finance-one').actor, { payRunId: run.payRunId, inputsSha256: sha, reasoning: 'Sample duplicate approval attempt by the same approver, to check the two-person control refuses it.', idempotencyKey: `seed-approve-1b-${run.payRunId}` });
        ctx.note(`second approval by the SAME approver → ${sameAgain.ok ? 'ACCEPTED (two-person rule not enforced)' : sameAgain.error.code}`);
        ctx.expect('pay.ApprovePayRun(finance-two)', await rt.command(rt.lookup('pay.ApprovePayRun'), p('finance-two').actor, { payRunId: run.payRunId, inputsSha256: sha, reasoning: 'Sample second finance approval of the seeded pay run, recorded by a second, distinct approver.', idempotencyKey: `seed-approve-2-${run.payRunId}` }));
        await relay(ctx, true);
        ctx.soft('pay.SendPayRun', await rt.command(rt.lookup('pay.SendPayRun'), p('finance-preparer').actor, { payRunId: run.payRunId }));
        await relay(ctx, true);
        const statements = await rt.sql<{ id: string; status: string }>(`select id, status from pay.statements where pay_run_id = $1`, [run.payRunId]);
        ctx.note(`statements: ${statements.map((s) => `${s.id.slice(0, 8)}:${s.status}`).join(', ') || 'none'}`);
        world.statementId = statements[0]?.id ?? undefined;
        if (!world.statementId) throw new StepFailure('the approved pay run published no pay.statements row (pay.c5 statement before money)');
      },
    },

    // ── 16. Step 10: the statement reads back ───────────────────────────────────────────────────────────────────
    {
      id: '19-statement',
      title: 'pay: every statement line traces to a Work log session (E-30)',
      run: async (ctx) => {
        const lines = await rt.sql<{ n: string; with_session: string }>(`select count(*)::text as n, count(*) filter (where l.work_session_id is not null)::text as with_session
             from pay.statement_lines sl join pay.pay_lines l on l.id = sl.pay_line_id where sl.statement_id = $1`,
          [need('statementId')],
        );
        ctx.note(`statement lines: ${lines[0]?.n}, of which traceable to a work session: ${lines[0]?.with_session}`);
        if (lines[0]?.n === '0') throw new StepFailure('the statement has no lines');
        if (lines[0]?.n !== lines[0]?.with_session) throw new StepFailure(`not every statement line traces to a Work log session (${lines[0]?.with_session}/${lines[0]?.n})`);
      },
    },

    // ── 17. Step 11: close the day ──────────────────────────────────────────────────────────────────────────────
    {
      id: '20-chain',
      title: 'standing: seal, anchor and verify the Decision Record chain for the seeded day',
      run: async (ctx) => {
        ctx.soft('standing.SealChainDay', await rt.command(standing.SealChainDay, rt.systemActor('standing.seal_chain_day', corr()), { maxDays: 3 }));
        await relay(ctx, true);
        ctx.soft('standing.VerifyChain', await rt.command(standing.VerifyChain, rt.systemActor('standing.verify_chain_full', corr()), { mode: 'full' }));
        await relay(ctx, true);
        const days = await rt.sql<{ n: string }>(`select count(*)::text as n from standing.decision_chain_days`);
        const verifications = await rt.sql<{ n: string; ok: string }>(`select count(*)::text as n, count(*) filter (where result = 'verified')::text as ok from standing.decision_chain_verifications`);
        ctx.note(`chain days ${days[0]?.n}; verifications ${verifications[0]?.n} (verified ${verifications[0]?.ok})`);
      },
    },

    // ── 18. World report ────────────────────────────────────────────────────────────────────────────────────────
    {
      id: '21-report',
      title: 'write the seeded ids so the capture script and e2e can find them',
      run: async (ctx) => {
        ctx.note(JSON.stringify({ ...world, personas: Object.fromEntries(Object.entries(world.personas).map(([k, v]) => [k, { email: v.email, userId: v.userId, practitionerId: v.practitionerId }])) }));
      },
    },
  ];

  // ── helpers ──────────────────────────────────────────────────────────────────────────────────────────────────


  /**
   * Admits a persona to the panel the way ops does: an application from the listing, marked complete, decided by
   * the vetting reviewer, which the `vetting.application.decided` subscriber turns into a panel membership. Used
   * for the Referee personas, who need a membership before 19 will give them a level.
   */
  async function admitToPanel(ctx: StepContext, persona: Persona): Promise<string> {
    const agreement = await rt.sql<{ id: string }>(`select v.id from content.legal_document_versions v join content.legal_documents d on d.id = v.legal_document_id
         where d.key = 'practitioner_agreement' order by v.effective_on desc limit 1`,
    );
    const agreementVersionId = agreement[0]?.id;
    if (!agreementVersionId) throw new StepFailure('no practitioner_agreement version (step 02-legal failed)');
    ctx.expect(
      `vetting.StartApplicationIntent(${persona.key})`,
      await rt.command(vetting.StartApplicationIntent, { kind: 'anonymous', userId: null, correlationId: corr(), locale: 'en', timeZone: 'UTC' }, {
        targetType: 'engagement',
        engagementId: need('engagementId'),
        displayName: `CANARY-NAME-7Q2K ${persona.displayName}`,
        emailSha256: persona.emailSha256,
        ipSha256: rt.prng.hex(64),
        panelId: null,
        linkedinUrl: null,
        registryUrl: null,
        declaresNoLinkedin: true,
        agreementVersionId,
        eligibilityAck: true,
        source: 'listing',
        botCheck: 'passed',
      }),
    );
    ctx.expect(`vetting.ConvertApplicationIntent(${persona.key})`, await rt.command(vetting.ConvertApplicationIntent, persona.actor, { practitionerId: persona.practitionerId as string, emailSha256: persona.emailSha256 }));
    await rt.drainOutbox();
    const applications = await rt.sql<{ id: string; checklist_version: number }>(`select id, checklist_version from vetting.applications where practitioner_id = $1 order by created_at desc limit 1`, [persona.practitionerId]);
    const applicationId = applications[0]?.id;
    if (!applicationId) throw new StepFailure(`ConvertApplicationIntent produced no application for ${persona.key}`);
    ctx.expect(`vetting.MarkApplicationComplete(${persona.key})`, await rt.command(vetting.MarkApplicationComplete, persona.actor, { applicationId, checklistVersion: applications[0]?.checklist_version ?? 1 }));
    await rt.drainOutbox();
    const draft = ctx.expect(
      `vetting.DraftVettingDecision(${persona.key})`,
      await rt.command(vetting.DraftVettingDecision, p('vetting-reviewer').actor, { applicationId, outcome: 'admit', reasonCode: 'APP/meets_panel_requirements', reasoning: `Sample seeded admission of ${persona.displayName} to the sample panel, so they can hold a level in the field.` }) as never,
    ) as { draftId: string };
    const meta = await rt.sql<{ sha: string | null; lock_version: number }>(`select preview_snapshot_sha256 as sha, lock_version from vetting.vetting_decisions where id = $1`, [draft.draftId]);
    ctx.expect(
      `vetting.DecideApplication(${persona.key})`,
      await rt.command(vetting.DecideApplication, p('vetting-reviewer').actor, { draftId: draft.draftId, previewSnapshotSha256: meta[0]?.sha ?? rt.prng.hex(64), lockVersion: meta[0]?.lock_version ?? 1 }),
    );
    await rt.drainOutbox();
    const memberships = await rt.sql<{ id: string }>(`select id from staffing.panel_memberships where practitioner_id = $1 order by admitted_at desc limit 1`, [persona.practitionerId]);
    const membershipId = memberships[0]?.id;
    if (!membershipId) throw new StepFailure(`staffing.AdmitToPanel produced no membership for ${persona.key} (R-036 hand-off)`);
    return membershipId;
  }

  /**
   * One active lab API key with the L-17 `items:write` scope for the sample lab, written directly: `iam.CreateApiKey`
   * is behind the v1 flag `iam.lab_api` (10 §3.10), so no MVP command mints one — the same reason the lab membership
   * in step `03-lab` is raw SQL.
   */
  async function labApiKey(tag: string): Promise<string> {
    const prefix = `pak_${(await sha256Hex(`${rt.seed}:api-key:${tag}`)).slice(0, 8)}`;
    const keys = await rt.sql<{ id: string }>(
      `insert into iam.api_keys (lab_org_id, name, key_prefix, secret_sha256, scopes, project_scope, status, expires_at, created_by_user_id)
       values ($1, $2, $3, $4, array['items:write'], 'all', 'active', now() + interval '30 days', $5)
       on conflict (key_prefix) do update set status = 'active', expires_at = now() + interval '30 days'
       returning id`,
      [need('labOrgId'), `Sample import key (${tag})`, prefix, await sha256Hex(`${rt.seed}:api-key-secret:${tag}`), p('lab-admin').userId],
    );
    const apiKeyId = keys[0]?.id;
    if (!apiKeyId) throw new StepFailure(`no lab API key could be seeded for the ${tag} item import`);
    return apiKeyId;
  }

  /** Imports `count` synthetic items through `work.ImportItems` (never raw inserts). */
  async function importItems(ctx: StepContext, briefConfigVersionId: string, count: number, tag: string): Promise<string[]> {
    const rows = Array.from({ length: count }, (_, i) => ({ external_ref: `sample-${tag}-${i + 1}`, content: itemContent(i + 1), priority: count - i }));
    // `source: 'api'` is the lab API channel (15 §2.2, §4.10): the row records the key that posted it
    // (`ck_item_imports__api`) and carries no file, so the caller is an `api_key` actor bound to the tenant.
    // A staff actor has no key, and `work.ImportItems` refuses that with `WORK.FORBIDDEN`.
    const apiActor: ActorContext = { kind: 'api_key', userId: null, apiKeyId: await labApiKey(tag), labOrgId: need('labOrgId'), correlationId: corr(), locale: 'en', timeZone: 'UTC' };
    const imported = ctx.expect(
      `work.ImportItems(${tag})`,
      await rt.command(work.ImportItems, apiActor, {
        engagementId: need('engagementId'),
        projectId: need('projectId'),
        labOrgId: need('labOrgId'),
        briefConfigVersionId,
        source: 'api',
        rows,
        idempotencyKey: `seed-items-${tag}-${briefConfigVersionId}`,
      }) as never,
    ) as { importId: string };
    // No `work.ProcessItemImport` call: with `count` under `work.import_inline_max_rows` the inline path already
    // finished the import inside `ImportItems`, so a second call re-ingests the same rows and makes `finishImport`
    // emit a second `work.item_import.completed`.
    await rt.drainOutbox();
    const imports = await rt.sql<{ status: string; rejected_count: number; failure_code: string | null }>(
      `select status, rejected_count, failure_code from work.item_imports where id = $1`,
      [imported.importId],
    );
    const ids = await rt.sql<{ id: string }>(`select id from work.items where brief_config_version_id = $1 order by priority desc`, [briefConfigVersionId]);
    if (ids.length === 0) throw new StepFailure(`work.ImportItems(${tag}) created no items; import status ${imports[0]?.status}, ${imports[0]?.rejected_count} rows rejected, failure code ${imports[0]?.failure_code ?? 'none'}`);
    return ids.map((r) => r.id);
  }

  /**
   * Works one brief the way the workspace does: OpenBrief (opens the work session and the Work log), real draft
   * answers, real work-log pause/resume, then SubmitBrief — so the credited seconds on the pay line come from
   * work_log_events, not from a number the seeder made up.
   */
  async function workOneBrief(ctx: StepContext, persona: Persona, briefId: string): Promise<string> {
    const tabId = rt.newId();
    ctx.expect(`work.OpenBrief(${briefId.slice(0, 8)})`, await rt.command(work.OpenBrief, persona.actor, { briefId, tabId }));
    const sessions = await rt.sql<{ id: string }>(`select id from work.work_sessions where subject_id = $1 and practitioner_id = $2 order by started_at desc limit 1`, [briefId, persona.practitionerId]);
    const sessionId = sessions[0]?.id;
    if (!sessionId) throw new StepFailure(`work.OpenBrief opened no work.work_sessions row for brief ${briefId}`);
    let rev = 0;
    for (const [questionKey, value] of Object.entries(ANSWERS)) {
      const saved = ctx.expect(
        `work.SaveDraftAnswer(${questionKey})`,
        await rt.command(work.SaveDraftAnswer, persona.actor, { opId: rt.newId(), questionKey, baseRev: rev, value, briefId, tabId }) as never,
      ) as { rev?: number };
      rev = saved.rev ?? rev + 1;
    }
    // Twelve minutes of focused time, with a real pause and resume in the middle (no spyware, C9).
    rt.clock.advance(6 * 60_000);
    ctx.soft('work.PauseWorkLog', await rt.command(work.PauseWorkLog, persona.actor, { sessionId, tabId, clientEventId: rt.newId() }));
    rt.clock.advance(60_000);
    ctx.soft('work.ResumeWorkLog', await rt.command(work.ResumeWorkLog, persona.actor, { sessionId, tabId, clientEventId: rt.newId() }));
    rt.clock.advance(6 * 60_000);
    const answersSha256 = await sha256Hex(JSON.stringify(ANSWERS));
    const submitted = ctx.expect(
      `work.SubmitBrief(${briefId.slice(0, 8)})`,
      // `work.SubmitBrief` also declares `idempotencyKey: z.uuid()`; same reason as the reservation above.
      await rt.command(work.SubmitBrief, persona.actor, { briefId, idempotencyKey: stableId(rt.seed, `submit:${briefId}`), answersSha256, attested: true, tabId }) as never,
    ) as { submissionId: string };
    return submitted.submissionId;
  }

  /** A full Referee pass over one submission: sampled, review started, own verdict, approved. */
  async function refereeReview(ctx: StepContext, referee: Persona, submissionId: string, purpose: 'qualification' | 'production'): Promise<string> {
    const rows = await rt.sql<{ brief_id: string; item_id: string; revision_no: number; submitted_at: string }>(`select brief_id, item_id, revision_no, submitted_at from work.submissions where id = $1`,
      [submissionId],
    );
    const s = rows[0];
    if (!s) throw new StepFailure(`no work.submissions row ${submissionId}`);
    const sampled = ctx.expect(
      `quality.SampleSubmission(${purpose})`,
      await rt.command(rt.lookup('quality.SampleSubmission'), rt.systemActor('quality.sample_submission', corr()), {
        submissionId,
        briefId: s.brief_id,
        itemId: s.item_id,
        labOrgId: need('labOrgId'),
        projectId: need('projectId'),
        engagementId: purpose === 'production' ? need('engagementId') : undefined,
        authorPractitionerId: p('applicant').practitionerId as string,
        fieldId: FIELD_INTERNAL_MEDICINE,
        briefType: 'pairwise',
        purpose,
        standardVersionId: need('standardVersionId'),
        revisionNo: s.revision_no,
        submittedAt: new Date(s.submitted_at).toISOString(),
      }) as never,
    ) as { assessmentId?: string; sampled?: boolean };
    if (!sampled.assessmentId) throw new StepFailure(`quality.SampleSubmission returned no assessmentId (${JSON.stringify(sampled)})`);
    await rt.drainOutbox();
    const started = ctx.expect(
      `quality.StartReview(${purpose})`,
      await rt.command(rt.lookup('quality.StartReview'), referee.actor, { assessmentId: sampled.assessmentId, kind: 'standard', engagementId: purpose === 'production' ? need('engagementId') : undefined }) as never,
    ) as { reviewId: string };
    await rt.drainOutbox();
    rt.clock.advance(5 * 60_000);
    ctx.expect(`quality.RecordOwnVerdict(${purpose})`, await rt.command(rt.lookup('quality.RecordOwnVerdict'), referee.actor, { reviewId: started.reviewId, answers: ANSWERS }));
    ctx.expect(`quality.ApproveSubmission(${purpose})`, await rt.command(rt.lookup('quality.ApproveSubmission'), referee.actor, { reviewId: started.reviewId, band: 'meets' }));
    await rt.drainOutbox();
    return started.reviewId;
  }

  return { steps, world };
}
