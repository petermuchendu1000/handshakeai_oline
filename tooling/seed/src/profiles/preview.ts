/**
 * Profile `preview`, "full preview world for local and staging" (33 §3.5 Profiles row), whose six areas §3.5 then
 * lists fixture by fixture. It is a superset of `minimal`, not a parallel world: `minimal`'s steps run first and
 * supply the reference-data assertions, the two §3.5 tenants and the canary practitioner, and the areas below add
 * the people, the work, the money and the platform state the preview row asks for.
 *
 * **It is also the scorecard.** `runSteps` keeps going after a failure "so that one broken hand-off does not hide
 * the next ten", and this profile leans on that deliberately: an area that cannot be built yet FAILS, naming the
 * §3.5 fixtures it owes and the defect that stops it, rather than quietly seeding less than it claims. A profile
 * that reported success while seeding four of six areas would be the defect this codebase is full of, a gate
 * that looks connected and does nothing. So `pnpm seed --profile=preview` is read as "how much of the world holds
 * today", and its exit code is 1 until all of it does.
 *
 * Determinism, fictional-only and canary values are `minimal`'s (see its header, which states exactly how far
 * `--seed` reaches and why command-minted ids are beyond it); nothing here relaxes them.
 */
import * as labs from '@pantheons/labs';
import { STAFF_ROLES, type StaffRole } from '@pantheons/kernel';
import type { SeedRuntime } from '../composition';
import { stableId } from '../determinism';
import { createPersona, type Persona, type PersonaGrant } from '../personas';
import { StepFailure, StepSkipped, type Step, type StepContext } from '../steps';
import { minimalSteps, type MinimalWorld } from './minimal';

/**
 * The three MVP root fields, seeded by the taxonomy migration with fixed ids (`profile.fields`, depth 0). They are
 * read back rather than assumed: a scoped grant must name real field ids, because
 * `ck_access_grants__field_ids` refuses `field_scope = 'listed'` with an empty list.
 */
const MVP_FIELD_SLUGS = ['medicine', 'law', 'software-engineering'] as const;

/**
 * The contracted people of 35 R-087, which is MVP-blocking and names them: "one `appeals_reviewer`, one
 * `finance_approver` (fractional bookkeeper), one QA/Standards approver, Advocate when C4 is claimed". They exist
 * because "two-person controls (C3 releases, C4 appeals, C5 runs, holds and forfeiture, Ledger freeze, Advocate)
 * cannot run with one founder", and A-27 keeps every commitment that depends on one `not_claimable` until two
 * eligible humans exist for it. §3.5's Staff row asks for "an external reviewer account (K4)"; R-087 is what
 * makes that account's role and count decidable, so `preview` seeds all four rather than one.
 *
 * `practitioner_advocate` is included: R-087 qualifies the Advocate with "when C4 is claimed", and a preview world is
 * where you want to see the claimed state, not the pre-live one.
 */
const EXTERNAL_PEOPLE: readonly { readonly key: string; readonly role: StaffRole; readonly affiliation: string }[] = [
  { key: 'ext-appeals', role: 'appeals_reviewer', affiliation: 'Example Appeals Chambers (contracted)' },
  { key: 'ext-finance', role: 'finance_approver', affiliation: 'Example Bookkeeping Partners (fractional)' },
  { key: 'ext-qa', role: 'qa_lead', affiliation: 'Example Standards Review (contracted)' },
  { key: 'ext-advocate', role: 'practitioner_advocate', affiliation: 'Example Advocacy Service (contracted)' },
];

/**
 * The two-person rules R-087 lists, as the pairs `preview` must be able to show two distinct eligible humans for.
 * The QA/Standards approver of R-087 is `qa_lead` here, which is the role 20's release approval checks; the
 * document names the function rather than the role code, and this is the only role in `STAFF_ROLES` that holds it.
 */
const TWO_PERSON_RULES: readonly { readonly commitment: string; readonly role: StaffRole; readonly what: string }[] = [
  { commitment: 'C3', role: 'qa_lead', what: 'Standard releases' },
  { commitment: 'C4', role: 'appeals_reviewer', what: 'appeals' },
  { commitment: 'C5', role: 'finance_approver', what: 'pay runs, holds and forfeiture' },
];

/**
 * Which team each staff role sits in. `iam.staff_members.team` is not decoration: 10 §2 line 626 says it is
 * "Used by 'approver from a different team' rules (Ops §0.5)", and 25 §4.12's SoD table marks eleven of its
 * seventeen rules "Different team: yes". So a world where twenty people share one team cannot exercise them.
 *
 * `ck_staff_members__team` fixes the sixteen allowed values; **no document maps a role to one of them**, so this
 * mapping is the seeder's, made as the obvious 1:1 (each role to the team named after its function) and recorded
 * here rather than buried. The two that are not purely mechanical: `external_auditor` goes to `external`, which
 * is the team value R-087's contracted people need if a "different team" rule is ever to be met by one of them;
 * and `data_owner` goes to `data` rather than `security`, because 25 §4.12's `ledger.freeze` and
 * `signal_input.reclassify` both pair `data_owner` with `legal_approver` across teams.
 */
const TEAM_OF: Readonly<Record<StaffRole, string>> = {
  vetting_reviewer: 'vetting',
  verification_officer: 'vetting',
  supply_ops: 'supply',
  delivery_lead: 'delivery',
  qa_lead: 'qa',
  finance_preparer: 'finance',
  finance_approver: 'finance',
  ts_investigator: 'trust_safety',
  ts_lead: 'trust_safety',
  welfare_lead: 'welfare',
  appeals_reviewer: 'appeals',
  appeals_lead: 'appeals',
  data_owner: 'data',
  comms_editor: 'comms',
  legal_approver: 'legal',
  security_admin: 'security',
  support_agent: 'support',
  practitioner_advocate: 'advocacy',
  content_designer: 'content',
  external_auditor: 'external',
};

export interface DemoStaffMember {
  readonly key: string;
  readonly role: StaffRole;
  readonly userId: string;
  readonly isExternal: boolean;
  readonly clientScope: string;
  readonly fieldScope: string;
  readonly expiresInDays: number;
}

export interface DemoWorld extends MinimalWorld {
  staff: DemoStaffMember[];
  mvpFieldIds: Record<string, string>;
}

/**
 * An area of §3.5's `preview` table that is not built yet. It fails with the fixtures it owes and, where one is
 * known, the defect that stops it, so the summary line names the work rather than hiding it.
 */
function owed(id: string, title: string, fixtures: string, blocker: string): Step {
  return {
    id,
    title,
    run: async () => {
      throw new StepSkipped(`not built. 33 §3.5 asks for: ${fixtures}. Blocked on: ${blocker}`);
    },
  };
}

export function previewSteps(rt: SeedRuntime): { steps: readonly Step[]; world: DemoWorld } {
  const base = minimalSteps(rt);
  const world: DemoWorld = Object.assign(base.world, { staff: [], mvpFieldIds: {} } satisfies Pick<DemoWorld, 'staff' | 'mvpFieldIds'>);
  const corr = (): string => rt.newId();

  /**
   * Drains the outbox and NOTES any consumer failure without failing the step. `minimal` fails the step on one,
   * because it is the precondition CI seeds before it tests; the preview areas walk through half-finished modules,
   * so a dead-lettered hand-off here is a finding to report rather than a reason to stop building the world.
   */
  const relay = async (ctx: StepContext): Promise<void> => {
    const summary = await rt.drainOutbox();
    ctx.note(`relay: ${summary.delivered} consumer deliveries${summary.failures.length > 0 ? `, ${summary.failures.length} failed` : ''}`);
    for (const f of summary.failures) ctx.note(`relay failure: ${f.consumer} on ${f.eventType} → ${f.errorCode}`);
  };

  const p = (key: string): Persona => {
    const persona = world.personas[key];
    if (!persona) throw new StepFailure(`persona ${key} was not created (an earlier step failed)`);
    return persona;
  };

  const steps: Step[] = [
    ...base.steps,

    // ── Staff ───────────────────────────────────────────────────────────────────────────────────────────────────
    //    §3.5 Staff row: "One staff persona per staff role with scoped, expiring grants (10), plus an external
    //    reviewer account (K4)". Three steps: the field ids a scoped grant needs, the twenty internal people, the
    //    four contracted people of R-087, and then the check that the two-person rules actually have two humans.
    {
      id: 'd1-mvp-fields',
      title: 'the three MVP root fields read back, so a scoped grant can name real field ids (profile.fields)',
      run: async (ctx) => {
        const rows = await rt.sql<{ id: string; slug: string }>(`select id, slug from profile.fields where slug = any($1::text[]) and status = 'active'`, [[...MVP_FIELD_SLUGS]]);
        for (const row of rows) world.mvpFieldIds[row.slug] = row.id;
        const missing = MVP_FIELD_SLUGS.filter((s) => !world.mvpFieldIds[s]);
        // A scoped grant with no field ids is refused by `ck_access_grants__field_ids`, so this is not cosmetic:
        // without the taxonomy there is no "scoped" grant to seed and the Staff row cannot be met at all.
        if (missing.length > 0) throw new StepFailure(`profile.fields has no active row for: ${missing.join(', ')}, the taxonomy migration did not run, so no scoped grant can name a field`);
        ctx.note(`MVP root fields: ${MVP_FIELD_SLUGS.map((s) => `${s}=${world.mvpFieldIds[s]?.slice(0, 8)}`).join(', ')}`);
      },
    },

    {
      id: 'd2-staff-per-role',
      title: 'one staff persona per staff role (20), each with a scoped, expiring grant it did not grant itself (10 §3)',
      run: async (ctx) => {
        const labOrgIds = world.tenants.map((t) => t.labOrgId);
        // `minimal` created the two §3.5 tenants; a scoped grant names one of them. Without them the only grant
        // this step could write is `all`/`all`, which is the thing §3.5 asks it not to be.
        if (labOrgIds.length === 0) throw new StepFailure('no tenants in the world (minimal step 02 failed), so a `listed` client scope has no lab org to list');

        const fieldIds = Object.values(world.mvpFieldIds);

        // `security_admin` comes first, because 25 §4.12's `staff_access.grant_above_read` rule makes it the actor
        // on `iam.GrantStaffAccess`, so it is the granter of every grant below rather than a grantee like the
        // others. Its own grant is the one 10 §4 line 1351 allows to come from the bootstrap pair, and it keeps
        // `all`/`all` because a `listed` client scope would stop it administering a tenant it is not listed
        // against. Everything else is `listed`.
        const bootstrapGranter = p('staff');
        const bootstrapSecond = p('staff-finance');
        const adminKey = 'staff-security_admin';
        world.personas[adminKey] = await createPersona(
          rt,
          {
            key: adminKey,
            displayName: 'security admin',
            host: 'ops',
            staffRoles: ['security_admin'],
            team: TEAM_OF.security_admin,
            grant: { clientScope: 'all', fieldScope: 'all', expiresInDays: 365, grantedByUserId: bootstrapGranter.userId, secondApproverUserId: bootstrapSecond.userId },
          },
          corr(),
        );
        world.staff.push({ key: adminKey, role: 'security_admin', userId: world.personas[adminKey]?.userId as string, isExternal: false, clientScope: 'all', fieldScope: 'all', expiresInDays: 365 });

        const granter = p(adminKey);

        /**
         * One role, one person, one scoped grant. Scoped visibly: each person reaches one tenant and one field
         * rather than everything, and the grants expire on a spread of near dates so that
         * `iam.expire_access_grants` has something to do and A-24's expiring-access review has rows to show.
         */
        const addStaff = async (role: StaffRole, n: number, secondApproverUserId: string): Promise<void> => {
          const scoped: PersonaGrant = {
            clientScope: 'listed',
            clientLabOrgIds: [labOrgIds[n % labOrgIds.length] as string],
            fieldScope: 'listed',
            fieldIds: [fieldIds[n % fieldIds.length] as string],
            expiresInDays: 30 + (n % 7) * 15,
            grantedByUserId: granter.userId,
            secondApproverUserId,
          };
          const key = `staff-${role}`;
          world.personas[key] = await createPersona(rt, { key, displayName: role.replace(/_/g, ' '), host: 'ops', staffRoles: [role], team: TEAM_OF[role], grant: scoped }, corr());
          world.staff.push({ key, role, userId: world.personas[key]?.userId as string, isExternal: false, clientScope: scoped.clientScope, fieldScope: scoped.fieldScope, expiresInDays: scoped.expiresInDays });
        };

        // `legal_approver` is second, for the same reason `security_admin` was first: it is the second approver on
        // every grant after it. 25 §4.12 gives the second approver on `staff_access.grant_above_read` as "manager
        // of grantee" with "Different team: yes", and `preview` seeds no manager hierarchy,
        // `iam.staff_members.manager_staff_member_id` is null for every persona here, so it cannot supply that
        // person. `legal_approver` is the nearest real stand-in: a distinct human on a different team from the
        // granter and from every grantee but itself. Seeding the hierarchy is the honest fix and is owed; the step
        // records that below rather than leaving it implied.
        await addStaff('legal_approver', 1, bootstrapSecond.userId);
        const secondApprover = p('staff-legal_approver');

        let i = 1;
        for (const role of STAFF_ROLES.filter((r) => r !== 'security_admin' && r !== 'legal_approver')) {
          i += 1;
          await addStaff(role, i, secondApprover.userId);
        }
        ctx.note(`${world.staff.length} internal staff personas, one per role in STAFF_ROLES`);
        ctx.note('owed: no manager hierarchy is seeded (iam.staff_members.manager_staff_member_id is null), so the second approver on these grants is legal_approver rather than the "manager of grantee" 25 §4.12 names for staff_access.grant_above_read');

        // Read the grants back rather than trusting the inserts: the whole point of this step is that the grants
        // are scoped and expiring, and an `all`/`all` grant that slipped through would make every later scope
        // assertion in the preview world meaningless.
        const [summary] = await rt.sql<{ total: string; scoped: string; expiring: string; attributed: string }>(
          `select count(*)::text as total,
                  count(*) filter (where g.client_scope = 'listed' and g.field_scope = 'listed')::text as scoped,
                  count(*) filter (where g.expires_at < now() + interval '366 days')::text as expiring,
                  count(*) filter (where g.granted_by_staff_member_id is not null and g.second_approver_staff_member_id is not null)::text as attributed
             from iam.access_grants g
             join iam.staff_members sm on sm.id = g.staff_member_id
             join iam.users u on u.id = sm.user_id
            where sm.user_id = any($1::uuid[]) and g.expires_at > now()`,
          [world.staff.map((s) => s.userId)],
        );
        const total = Number(summary?.total ?? '0');
        if (total < STAFF_ROLES.length) throw new StepFailure(`expected ${STAFF_ROLES.length} live access grants, found ${total}: a role in STAFF_ROLES has no iam.roles row, so no grant could be written for it`);
        ctx.note(`grants: ${total} live, ${summary?.scoped} scoped to one client and one field, ${summary?.expiring} expiring within a year, ${summary?.attributed} with a named granter and second approver`);
      },
    },

    {
      id: 'd3-external-people',
      title: 'the contracted people of 35 R-087 as external staff accounts (K4), so a two-person control has two humans',
      run: async (ctx) => {
        const granter = p('staff-security_admin');
        const secondApprover = p('staff-legal_approver');
        const labOrgIds = world.tenants.map((t) => t.labOrgId);
        const fieldIds = Object.values(world.mvpFieldIds);

        for (const [n, ext] of EXTERNAL_PEOPLE.entries()) {
          const grant: PersonaGrant = {
            clientScope: 'listed',
            clientLabOrgIds: [labOrgIds[n % Math.max(labOrgIds.length, 1)] ?? ''].filter((v) => v !== ''),
            fieldScope: 'listed',
            fieldIds: [fieldIds[n % Math.max(fieldIds.length, 1)] ?? ''].filter((v) => v !== ''),
            // A contracted person's grant is the one that most obviously ought to expire with the contract.
            expiresInDays: 90,
            grantedByUserId: granter.userId,
            secondApproverUserId: secondApprover.userId,
          };
          if (grant.clientLabOrgIds?.length === 0 || grant.fieldIds?.length === 0) throw new StepFailure('no tenant or no field to scope a contracted grant to (an earlier step failed)');
          world.personas[ext.key] = await createPersona(
            rt,
            // `team: 'external'`, not the role's own team: `ck_staff_members__team` carries an `external` value
            // for exactly these people, and it is what lets a contracted approver satisfy a rule 25 §4.12 marks
            // "Different team: yes", the external QA/Standards approver sits in `external` while the internal
            // `qa_lead` sits in `qa`, which is what C3's `standards.publish` rule needs.
            { key: ext.key, displayName: `external ${ext.role.replace(/_/g, ' ')}`, host: 'ops', staffRoles: [ext.role], team: 'external', isExternal: true, externalAffiliation: ext.affiliation, grant },
            corr(),
          );
          world.staff.push({ key: ext.key, role: ext.role, userId: world.personas[ext.key]?.userId as string, isExternal: true, clientScope: grant.clientScope, fieldScope: grant.fieldScope, expiresInDays: grant.expiresInDays });
        }

        const [flagged] = await rt.sql<{ n: string }>(`select count(*)::text as n from iam.staff_members where user_id = any($1::uuid[]) and is_external`, [EXTERNAL_PEOPLE.map((e) => world.personas[e.key]?.userId ?? null)]);
        if (Number(flagged?.n ?? '0') !== EXTERNAL_PEOPLE.length) throw new StepFailure(`expected ${EXTERNAL_PEOPLE.length} staff members with is_external, found ${flagged?.n}`);
        ctx.note(`${EXTERNAL_PEOPLE.length} contracted accounts: ${EXTERNAL_PEOPLE.map((e) => `${e.role} (${e.affiliation})`).join('; ')}`);

        // R-087's actual test: "A-27 keeps each affected commitment `not_claimable` until two eligible humans
        // exist for every two-person rule it depends on", with `ops.signoff_min_distinct_people = 2`. The people
        // are the point of this step, so count them rather than assume the roles were enough.
        const minPeople = await rt.sql<{ value: string }>(`select value::text as value from platform.get_parameter('ops.signoff_min_distinct_people')`);
        const required = Number(minPeople[0]?.value ?? 'NaN');
        if (!Number.isFinite(required)) throw new StepFailure('ops.signoff_min_distinct_people has no value, so no two-person rule has a threshold to meet (35 R-087 sets it to 2)');
        for (const rule of TWO_PERSON_RULES) {
          const [row] = await rt.sql<{ n: string }>(
            `select count(distinct sm.id)::text as n
               from iam.access_grants g
               join iam.staff_members sm on sm.id = g.staff_member_id
               join iam.roles r on r.id = g.role_id
              where r.code = $1 and sm.status = 'active' and g.expires_at > now()`,
            [rule.role],
          );
          const people = Number(row?.n ?? '0');
          if (people < required) throw new StepFailure(`${rule.commitment} (${rule.what}) has ${people} eligible ${rule.role}(s) with a live grant, below ops.signoff_min_distinct_people = ${required}: A-27 keeps ${rule.commitment} not_claimable (35 R-087)`);
          ctx.note(`${rule.commitment} ${rule.what}: ${people} eligible ${rule.role}(s) ≥ ${required}`);
        }
      },
    },

    // ── The five areas still owed ───────────────────────────────────────────────────────────────────────────────
    //    Each names its §3.5 row verbatim and the defect that stops it, so the summary is a work list rather than
    //    a silence. They are in §3.5's own order.
    owed(
      'd4-people',
      '§3.5 People: the ladder, the Referees, an applicant per application state, a restricted practitioner, a Protected Assignment',
      'practitioners at each level of the ladder (19), one Referee per MVP field, one Panel Lead, one applicant per application state (12), one restricted practitioner with an open account review and appeal (18), one practitioner on a Protected Assignment with opt-in (25)',
      'no engagement application can be started until `vetting.StartApplicationIntent` stops violating `ck_rate_limit_counters__policy_key`, so there is no application to put in any state; and the applicant states past `under_review` need the `availability` step source that 11 does not publish to 12 (reported in the PR body as owed)',
    ),
    owed(
      'd5-labs',
      '§3.5 Labs: every lab role, projects in three phases, a Standard with two releases, a SOW, two delivery batches',
      'two tenants with every lab role (00 §5.5), projects in `scoping`, `pilot` and `production`, a published Standard with two releases (one scheduled under Rule Lock), a SOW, a delivery batch accepted and one pending',
      '`labs.OpenEngagement` answers `LABS.ENGAGEMENT_NOT_OPENABLE {"problems":["project_phase","sow_not_signed"]}`, so no project reaches `production` and no batch can be delivered; the two §3.5 tenants themselves exist (minimal step 02)',
    ),
    owed(
      'd6-work-quality',
      '§3.5 Work and quality: briefs in every state, submissions accepted, in rework and under challenge, a gold set, a calibration run',
      'briefs in every state (15), submissions accepted, in rework and under challenge (16), a gold set and one calibration run',
      'downstream of d5: `work.ReserveNextBrief` needs an open engagement, and `work.ImportItems` with `source = api` violates `ck_item_imports__api` for want of an api_key_id',
    ),
    owed(
      'd7-pay',
      '§3.5 Pay: an open and a closed cycle, lines in every status, a hold with its case, a pay query, a late-pay incident with compensation',
      'an open cycle, a closed cycle with an approved pay run, lines in every status, one active hold with its case, one pay query, one late-pay incident with compensation (17)',
      'downstream of d6: with no accepted submission there is nothing payable, which is the `PAY.RUN_CHECKS_FAILED {"reason":"no_payable_items"}` the slice profile already reports',
    ),
    owed(
      'd8-platform-maintenance-window',
      '§3.5 Platform: a maintenance window in the future',
      'one future maintenance window, announced the configured notice ahead of its start',
      '`platform.ScheduleMaintenanceWindow` answers `PLATFORM.DEPENDENCY_UNAVAILABLE {"query":"pay.ListPayRuns","error":"PAY.FORBIDDEN"}`. It reads that query to honour its own `maintenanceOverlapsPayRun` rule; the kernel runs a callee with the CALLER`s actor; and 17 §5.2 line 2383 gives `pay.ListPayRuns``s audience as "staff `pay:read`; 25 (`ops.GetOpsHome`, A-01 tiles, A-27 evidence)", 26 is not a listed caller, and `security_admin`, the one role `ScheduleMaintenanceWindow` authorises, does not hold `pay:read`. So no maintenance window can be scheduled by the role meant to schedule it. The same defect class as `GetPanelFacts` and `GetEngagementTerms`: a published query whose audience omits the caller that needs it. OWED: does 17 add 26 to that query`s callers (and the guard admit it), or does 26 get the pay-run overlap fact another way?',
    ),
    owed(
      'd8-platform-clock-states',
      '§3.5 Platform: SLA clocks at risk and breached',
      'SLA clocks in the `at_risk` and `breached` states (the `running` ones are built by `d8-platform`)',
      '`platform.sweep_clocks` reads `pg_catalog.now()` (`20261008100400_platform_kernel_functions.sql:1127`), not the command`s injected clock, and a clock`s `due_at` is computed forward from that same database clock, so advancing `--at` can neither age a clock nor move the sweep`s idea of now. Reaching these states needs a database whose clock is ahead of the due date, or a direct write to `platform.sla_clocks`, which 33 §3.5`s "through commands" rule forbids. A legitimate design for a commitment clock, and a real limit on what a deterministic seeder can build.',
    ),
    owed(
      'd9-ledger-first-edition',
      '§3.5 Ledger: a published quarter, so M-01 and M-20 carry real figures instead of the measures alone',
      'one frozen quarter computed from real pay and work data, signed off, and published through `ledger.PublishQuarter`, so `ledger.GetPublicLedger` answers `published` and the M-01 band and M-20 both read it',
      'the chain exists end to end (`ledger.freeze`, `ledger.compute`, `ledger.MarkPublicationReady`, `ledger.PublishQuarter`), and there is nothing to compute from: LG-PAY-MED reads pay lines, LG-ACTIVE reads paid practitioners and LG-QUAL-PAID reads qualification time, all of which are downstream of d7-pay, which is downstream of d6 and d5. A quarter frozen over an empty period computes to suppressed figures below min n, which is the correct answer and not a preview. Until then the M-01 band reads `ledger.GetPublicLedger` and falls back to the invented figures in apps/web/content/ledger-seed.json, which render only when COMMITMENT_GATES=claimed and are refused in production.',
    ),
    owed(
      'd8-platform-worklog-credit',
      '§3.5 Platform: the credited Work log time of the resolved incident',
      'the Work log credit of the resolved incident, as credited seconds on a practitioner’s sessions',
      '`d8-platform` below declares the incident with `workLogCredit: true`, which is the fact 26 records and S-12 publishes. Actually CREDITING time needs a `work.work_sessions` row, which is downstream of d6 (no brief can be worked until `staffing.ComposeOffer` has its twelve engagement terms). SECOND blocker, independent of d6 and visible in this profile today: `work.CreditOutageTime` records `TIME-CREDIT/outage`, and `TIME-CREDIT` is not one of the 41 families in `standing.decision_action_types`, so the command answers `STANDING.UNKNOWN_ACTION` and no DR, therefore no credit, can be written. 22 decision actions used by module commands are missing from that catalogue; see the commit that bound this consumer.',
    ),

    // ── Platform ────────────────────────────────────────────────────────────────────────────────────────────────
    //    §3.5 Platform row: "clocks running, at risk and breached; a dead-lettered event; a maintenance window in
    //    the future; a resolved incident with Work log credit". All four through real commands.
    {
      id: 'd8-platform',
      title: '§3.5 Platform: SLA clocks in three states, a dead-lettered event, a future maintenance window, a resolved incident',
      run: async (ctx) => {
        const securityAdmin = p('staff-security_admin');

        // ── Clocks in three states ───────────────────────────────────────────────────────────────────────────
        //  Nothing in preview's world starts an SLA clock (measured: `platform.sla_clocks` was empty), and the clock
        //  commands are platform KERNEL functions a module calls inside its own transaction, not commands a
        //  seeder may call. So the clocks are started the way production starts them: `labs.SubmitLead` opens
        //  `SLA-LEAD-REPLY`, which is `active` and owned by labs (the only lead-side clock that is).
        //
        //  Three leads at three points on the injected clock, then ONE `SweepClocks` moves each to the state its
        //  own due date earns: `at_risk_fraction_bps` is 8000, so at risk at 80% of target and breached past 100%.
        const leadIds: string[] = [];
        const replyBys: (string | null)[] = [];
        for (const [n, hoursAgo] of [0, 48, 96].entries()) {
          // Oldest first: the clock is advanced forward between submissions, so lead 0 is the most overdue.
          if (n > 0) rt.clock.advance(48 * 3_600_000);
          const lead = ctx.expect(
            `labs.SubmitLead(${n})`,
            await rt.command(labs.SubmitLead, { kind: 'anonymous', userId: null, correlationId: corr(), locale: 'en', timeZone: 'UTC' }, {
              workEmail: `canary-lead-${n}-${stableId(rt.seed, 'lead').slice(-8)}@example.test`,
              fullName: `CANARY-LEAD-${n} Sample Contact`,
              organisationType: 'frontier_lab',
              organisationName: `Example Prospect ${n}`,
              needs: [],
              fieldIds: Object.values(world.mvpFieldIds).slice(0, 1),
              // `labs.leads.consent_version_id` is a plain non-null uuid with no cross-module foreign key
              // (00 §4 forbids them), so a stable id is the honest value here: inventing a published consent
              // document would claim content 23 has not published. A preview world that publishes legal content
              // should pass that version's id instead.
              consentVersionId: stableId(rt.seed, `lead-consent-version:${n}`),
              botCheck: 'passed',
              // No IP hash, so the per-IP limit cannot refuse the second and third lead; the per-email limit is
              // satisfied by three distinct addresses.
              ipSha256: null,
            }) as never,
          ) as { leadId: string; replyBy: string | null };
          leadIds.push(lead.leadId);
          replyBys.push(lead.replyBy);
          ctx.note(`lead ${n}: reply by ${lead.replyBy ?? '(no clock)'} (submitted ${hoursAgo}h before the newest)`);
        }
        const started = await rt.sql<{ n: string }>(`select count(*)::text as n from platform.sla_clocks where clock_code = 'SLA-LEAD-REPLY'`);
        if (Number(started[0]?.n ?? '0') < 3) throw new StepFailure(`expected 3 SLA-LEAD-REPLY clocks from the three leads, found ${started[0]?.n}, SubmitLead did not open one`);

        // Past the oldest lead's due date, so the sweep has all three states to assign.
        rt.clock.advance(14 * 24 * 3_600_000);
        ctx.expect('platform.SweepClocks', await rt.command(rt.lookup('platform.SweepClocks'), rt.systemActor('platform.sweep_clocks', corr()), {}));
        await relay(ctx);

        const states = await rt.sql<{ bucket: string; n: string }>(
          `select case when breached_at is not null then 'breached' when is_at_risk then 'at_risk' else 'running' end as bucket, count(*)::text as n
             from platform.sla_clocks where clock_code = 'SLA-LEAD-REPLY' and stopped_at is null group by 1 order by 1`,
        );
        ctx.note(`SLA-LEAD-REPLY clocks: ${states.map((s) => `${s.n} ${s.bucket}`).join(', ')}`);
        const buckets = new Set(states.map((s) => s.bucket));
        // Only `running` is asserted, and the other two states of §3.5's row are owed, see
        // `d8-platform-clock-states` below for why a deterministic seeder cannot reach them.
        if (!buckets.has('running')) throw new StepFailure(`no SLA clock is running after three leads and a sweep; got ${states.map((s) => `${s.n} ${s.bucket}`).join(', ') || 'none'}`);
        if (!buckets.has('at_risk') || !buckets.has('breached')) {
          ctx.note('owed: no clock is at_risk or breached, `platform.sweep_clocks` compares against `pg_catalog.now()`, not the injected clock, so `--at` cannot age one (see d8-platform-clock-states)');
        }

        /**
         * Every `platform.sla_clock.started` reaches 25's A-01 queue projection, which is the point of a clock.
         *
         * This is an assertion and not a note because it was a FINDING when the step was written: all three were
         * undeliverable with `ops.on_sla_clock_event → PLATFORM.EVENT_PAYLOAD_INVALID`, because the generated
         * descriptor typed `lab_org_id` as a non-nullable entity id while a lead-scoped clock emits
         * `"lab_org_id": null`. 26 §5.3 now marks the field nullable and the regenerated descriptor accepts it.
         *
         * The status is `processed`. The first version of this check asked for `status = 'delivered'`, which
         * `platform.consumer_receipts` never holds, its vocabulary is `processed`, `failing`, `dead`, so the
         * check reported all three as undeliverable whatever the truth, including after they were fixed. A gate
         * that can only return one answer is worse than none, hence the assertion.
         */
        const [clockEvents] = await rt.sql<{ total: string; stuck: string }>(
          `select count(*)::text as total,
                  count(*) filter (
                    where not exists (select 1 from platform.consumer_receipts r where r.event_id = e.id and r.status = 'processed')
                  )::text as stuck
             from platform.outbox_events e where e.type = 'platform.sla_clock.started'`,
        );
        const stuck = Number(clockEvents?.stuck ?? '0');
        if (stuck > 0) {
          throw new StepFailure(
            `${stuck} platform.sla_clock.started event(s) never reached ops.on_sla_clock_event, so the A-01 queue has no row for them; check the payload against the descriptor (this was PLATFORM.EVENT_PAYLOAD_INVALID on a null lab_org_id before 26 §5.3 marked it nullable)`,
          );
        }
        ctx.note(`platform.sla_clock.started: all ${clockEvents?.total ?? '0'} event(s) delivered to ops.on_sla_clock_event (A-01 queue)`);

        // ── A dead-lettered event ────────────────────────────────────────────────────────────────────────────
        //  26's own ops tooling does this: `MarkConsumerDead` retires one consumer's delivery of one event after
        //  it has exhausted its attempts. A real event from this world is used, never a synthetic row.
        //  The pair must be one that actually HAS a receipt in a failing state, a real retry that has given up,
        //  which is the only thing a human retires. Naming an arbitrary event and an unrelated consumer made
        //  `MarkConsumerDead` answer `ok` having done nothing (it has no receipt to retire), which is itself worth
        //  knowing: the command is a silent no-op for a pair that does not exist.
        const [failing] = await rt.sql<{ event_id: string; consumer: string; type: string }>(
          `select r.event_id, r.consumer, e.type
             from platform.consumer_receipts r join platform.outbox_events e on e.id = r.event_id
            where r.status = 'failing' order by r.consumer, r.event_id limit 1`,
        );
        if (!failing) throw new StepFailure('no failing consumer receipt in the world, so nothing has given up and nothing can honestly be dead-lettered');
        ctx.expect(
          'platform.MarkConsumerDead',
          await rt.command(rt.lookup('platform.MarkConsumerDead'), rt.systemActor('platform.mark_consumer_dead', corr()), { eventId: failing.event_id, consumer: failing.consumer }),
        );
        const [dead] = await rt.sql<{ n: string }>(`select count(*)::text as n from platform.consumer_receipts where event_id = $1 and consumer = $2 and status = 'dead'`, [failing.event_id, failing.consumer]);
        if (Number(dead?.n ?? '0') < 1) throw new StepFailure(`platform.MarkConsumerDead reported success but the receipt for ${failing.consumer} on ${failing.type} is not 'dead'`);
        ctx.note(`dead-lettered: ${failing.consumer} on ${failing.type}`);

        // ── A maintenance window in the future ──────────────────────────────────────────────────────────────
        //  NOT built, and the reason is a defect: `ScheduleMaintenanceWindow` answers
        //  `PLATFORM.DEPENDENCY_UNAVAILABLE {"query":"pay.ListPayRuns","error":"PAY.FORBIDDEN"}`. It must read
        //  that query to honour its own `maintenanceOverlapsPayRun` rule, the kernel runs a callee with the
        //  CALLER's actor, and 17 §5.2 line 2383 documents `pay.ListPayRuns`'s audience as "staff `pay:read`;
        //  25 (`ops.GetOpsHome`, A-01 tiles, A-27 evidence)", 26 is not a listed caller and `security_admin`,
        //  the role `ScheduleMaintenanceWindow` itself authorises, does not hold `pay:read`. So **no maintenance
        //  window can be scheduled by the role meant to schedule it.** See `d8-platform-maintenance-window`.
        ctx.note('owed: no maintenance window, platform.ScheduleMaintenanceWindow needs pay.ListPayRuns and 17 §5.2 does not list 26 as a caller (see d8-platform-maintenance-window)');

        // ── A resolved incident, with Work log credit recorded ───────────────────────────────────────────────
        //  Declared, updated and resolved through 26's own commands, so S-12 has a real timeline to publish.
        //  `workLogCredit: true` is the FACT the incident carries (26 §2.2); crediting the seconds needs a work
        //  session, which is why `d8-platform-worklog-credit` above is owed rather than quietly skipped.
        const incident = ctx.expect(
          'platform.DeclareIncident',
          await rt.command(rt.lookup('platform.DeclareIncident'), securityAdmin.actor, {
            kind: 'service',
            title: 'Sample workspace slowdown in the seeded preview world',
            status: 'investigating',
            impact: 'minor',
            affectedComponents: ['workspace'],
            whatItMeans: 'Sample incident: the workspace was slow to load for some people. Work log time during the incident is credited.',
            workLogCredit: true,
            idempotencyKey: stableId(rt.seed, 'preview-incident'),
          }) as never,
        ) as { incidentId: string; ref: string };
        ctx.expect(
          'platform.PostIncidentUpdate',
          await rt.command(rt.lookup('platform.PostIncidentUpdate'), securityAdmin.actor, {
            incidentId: incident.incidentId,
            status: 'identified',
            body: 'Sample update: the cause was identified and a fix is being applied.',
            idempotencyKey: stableId(rt.seed, 'preview-incident-update'),
          }),
        );
        ctx.expect(
          'platform.ResolveIncident',
          await rt.command(rt.lookup('platform.ResolveIncident'), securityAdmin.actor, {
            incidentId: incident.incidentId,
            body: 'Sample resolution: the workspace is responding normally again and credited time has been recorded.',
            idempotencyKey: stableId(rt.seed, 'preview-incident-resolve'),
          }),
        );
        const [resolved] = await rt.sql<{ status: string; work_log_credit: boolean; updates: string }>(
          `select i.status, i.work_log_credit, (select count(*)::text from platform.incident_updates u where u.incident_id = i.id) as updates
             from platform.incidents i where i.id = $1`,
          [incident.incidentId],
        );
        if (resolved?.status !== 'resolved') throw new StepFailure(`incident ${incident.ref} is ${resolved?.status}, not resolved`);
        if (!resolved.work_log_credit) throw new StepFailure(`incident ${incident.ref} does not carry work_log_credit, which §3.5 asks for`);
        ctx.note(`incident ${incident.ref} resolved with work_log_credit, ${resolved.updates} update(s) on the S-12 timeline`);
        await relay(ctx);
      },
    },
  ];

  return { steps, world };
}
