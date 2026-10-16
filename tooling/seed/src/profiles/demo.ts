/**
 * Profile `demo` — "full demo world for local and staging" (33 §3.5 Profiles row), whose six areas §3.5 then
 * lists fixture by fixture. It is a superset of `minimal`, not a parallel world: `minimal`'s steps run first and
 * supply the reference-data assertions, the two §3.5 tenants and the canary practitioner, and the areas below add
 * the people, the work, the money and the platform state the demo row asks for.
 *
 * **It is also the scorecard.** `runSteps` keeps going after a failure "so that one broken hand-off does not hide
 * the next ten", and this profile leans on that deliberately: an area that cannot be built yet FAILS, naming the
 * §3.5 fixtures it owes and the defect that stops it, rather than quietly seeding less than it claims. A profile
 * that reported success while seeding four of six areas would be the defect this codebase is full of — a gate
 * that looks connected and does nothing. So `pnpm seed --profile=demo` is read as "how much of the world holds
 * today", and its exit code is 1 until all of it does.
 *
 * Determinism, fictional-only and canary values are `minimal`'s (see its header, which states exactly how far
 * `--seed` reaches and why command-minted ids are beyond it); nothing here relaxes them.
 */
import { STAFF_ROLES, type StaffRole } from '@pantheons/kernel';
import type { SeedRuntime } from '../composition';
import { createPersona, type Persona, type PersonaGrant } from '../personas';
import { StepFailure, StepSkipped, type Step } from '../steps';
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
 * makes that account's role and count decidable, so `demo` seeds all four rather than one.
 *
 * `practitioner_advocate` is included: R-087 qualifies the Advocate with "when C4 is claimed", and a demo world is
 * where you want to see the claimed state, not the pre-live one.
 */
const EXTERNAL_PEOPLE: readonly { readonly key: string; readonly role: StaffRole; readonly affiliation: string }[] = [
  { key: 'ext-appeals', role: 'appeals_reviewer', affiliation: 'Example Appeals Chambers (contracted)' },
  { key: 'ext-finance', role: 'finance_approver', affiliation: 'Example Bookkeeping Partners (fractional)' },
  { key: 'ext-qa', role: 'qa_lead', affiliation: 'Example Standards Review (contracted)' },
  { key: 'ext-advocate', role: 'practitioner_advocate', affiliation: 'Example Advocacy Service (contracted)' },
];

/**
 * The two-person rules R-087 lists, as the pairs `demo` must be able to show two distinct eligible humans for.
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
 * An area of §3.5's `demo` table that is not built yet. It fails with the fixtures it owes and, where one is
 * known, the defect that stops it — so the summary line names the work rather than hiding it.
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

export function demoSteps(rt: SeedRuntime): { steps: readonly Step[]; world: DemoWorld } {
  const base = minimalSteps(rt);
  const world: DemoWorld = Object.assign(base.world, { staff: [], mvpFieldIds: {} } satisfies Pick<DemoWorld, 'staff' | 'mvpFieldIds'>);
  const corr = (): string => rt.newId();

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
        if (missing.length > 0) throw new StepFailure(`profile.fields has no active row for: ${missing.join(', ')} — the taxonomy migration did not run, so no scoped grant can name a field`);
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
        // on `iam.GrantStaffAccess` — so it is the granter of every grant below rather than a grantee like the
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
        // of grantee" with "Different team: yes", and `demo` seeds no manager hierarchy —
        // `iam.staff_members.manager_staff_member_id` is null for every persona here — so it cannot supply that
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
        // assertion in the demo world meaningless.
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
            // "Different team: yes" — the external QA/Standards approver sits in `external` while the internal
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
      'd8-platform',
      '§3.5 Platform: clocks running, at risk and breached, a dead-lettered event, a future maintenance window, a resolved incident with Work log credit',
      'clocks running, at risk and breached; a dead-lettered event; a maintenance window in the future; a resolved incident with Work log credit',
      'nothing upstream — this area is buildable now and simply has not been written; the Work log credit needs a work session, which is downstream of d6',
    ),
  ];

  return { steps, world };
}
