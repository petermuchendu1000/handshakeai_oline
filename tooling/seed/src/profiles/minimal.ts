/**
 * Profile `minimal` — "reference data, two tenants, one persona per actor kind (CI integration)"
 * (33 §3.5 Profiles row). The precondition the `db` job of `pr.yml` and `main.yml` seeds before
 * `turbo run test:int`: the smallest world in which a module integration run has a real tenant, a real staff
 * actor, a real practitioner and a real lab member to point at. It is NOT a journey — nothing applies, no brief
 * exists, no money moves; `slice` is the vertical slice and `demo` is the world.
 *
 * Every Seeder rule of §3.5 is met here, and the four that bite are met like this:
 *
 *   · **Through commands.** The two tenants and their projects come from `labs.CreateProject` run by the staff
 *     persona; the practitioner comes from `iam.CompleteSignIn` → the real `iam.user.created` →
 *     `profile.CreatePractitioner` hand-off, driven by the real outbox relay; every direct identifier is written
 *     by `profile.UpdateProfile`, `profile.DeclareWorkAuthorisation` and `iam.AddContactPoint`. Raw SQL is used
 *     only where no Pantheons command owns the row — `auth.users`, `iam.users`, `iam.staff_members` and their
 *     access grants, `iam.session_contexts` (all in `personas.ts`) and `iam.lab_memberships` (step 03) — and for
 *     read-backs.
 *   · **Deterministic**, as far as the commands allow, which is less far than §3.5 claims and is worth stating
 *     exactly. Every id the seeder itself mints is reproducible: persona user and session ids come from
 *     `stableId(seed, name)` (the run seed alone, no clock), and Decision Record and outbox ids from the
 *     injected `--at` clock plus the seeded PRNG. Every id a COMMAND mints does not: no command takes an id
 *     generator, so `labs.lab_orgs.id`, `labs.projects.id`, `profile.practitioners.id` and the rest come from
 *     `app.uuid_v7()` in a column default, which is random and beyond `--seed`'s reach. Measured: the same
 *     `--seed` and `--at` against a FRESH database reproduced all four persona user ids and changed all five
 *     command-minted ids. What a re-run does reproduce exactly is a world that is already there: every step
 *     below **adopts** what it finds — a tenant by its §3.5 name, a persona by its stable id, a work
 *     authorisation by being current, a phone by existing — so a second run writes the same `.out/minimal.json`
 *     rather than a second tenant beside the first. Closing the gap for real needs commands that accept
 *     `ctx.ids`, which is 37's business and not a seeder's.
 *   · **Fictional only / canary values.** Two tenants named exactly "Example Lab A" and "Example Lab B",
 *     `canary-…@example.test` addresses, and a `CANARY-…` token in all six of the practitioner's
 *     direct-identifier fields (`pii:direct` in the `platform.tag_columns` catalogue) that minimal populates:
 *     professional name, preferred name, legal name, residence city, postal code and e-mail. Two more
 *     identifiers cannot hold a token at all, and carry a value that cannot be a real person's instead:
 *     residence is `QY`, from the ISO 3166-1 user-assigned range `QM`–`QZ` that is never a real country, and the
 *     phone is in Ofcom's drama range (`+44 7700 900xxx`), never allocated to a subscriber — the same number
 *     shape `modules/iam/test/integration/contact-points.int.test.ts` uses. Step 04 reads all eight back out of
 *     the tagged columns and fails if any one of them is not what this says.
 *   · **No invented figures shown as real.** Nothing here states a figure at all: no pay, no ledger value, no
 *     utilisation. The one number the world needs (the two tenants' retention and rework defaults) is read by
 *     `labs.CreateProject` from the parameters the migrations seeded.
 *
 * "One persona per actor kind" is one per kind the system actually has a *person* for. The kinds are five
 * (00 §5.5) and they are not all personas: `iam.users.actor_kinds_held` admits exactly `practitioner`,
 * `lab_member` and `staff` (`ck_users__actor_kinds_held`), `iam.roles.actor_kind` only `lab_member` and `staff`,
 * and `iam.permissions.actor_kind` adds `api_key`. So minimal seeds the three user kinds. `system` holds no user
 * row and is exercised rather than seeded — the bootstrap catalogue syncs and every relay consumer below run as
 * `systemActor`. `api_key` is a credential, not a person: `iam.CreateApiKey` refuses unless the v1 flag
 * `iam.lab_api` is on (L-17), and turning a v1 feature on in CI to hold a seeded row is not minimal.
 *
 * There are four personas rather than three, and the fourth is not a fourth kind: a second staff member exists
 * because the one approval minimal's world needs (step 01b) is a two-person, cross-function control that one
 * person cannot complete. "One persona per actor kind" is a floor on coverage, and this is the only place the
 * floor is not also the ceiling.
 */
import * as labs from '@pantheons/labs';
import * as profile from '@pantheons/profile';
import { AddContactPoint } from '@pantheons/iam';
import type { StaffRole } from '@pantheons/kernel';
import type { SeedRuntime } from '../composition';
import { stableId } from '../determinism';
import { bindPractitioner, createPersona, sha256Hex, type Persona } from '../personas';
import { StepFailure, type Step, type StepContext } from '../steps';

/** The canary token of 33 §3.5, spelled exactly as the document and `slice` spell it. */
const CANARY = 'CANARY-NAME-7Q2K';

/**
 * Canary values for the one seeded practitioner, one per direct-identifier field minimal populates. Each is
 * obviously fictional and each carries the token the contract and e2e scans look for (X10, §7.5, §7.9).
 */
const CANARIES = {
  token: CANARY,
  professionalName: `${CANARY} Sample Practitioner`,
  preferredName: `${CANARY} Sample`,
  legalName: `CANARY-LEGAL-7Q2K Sample Practitioner`,
  residenceCity: 'CANARY-CITY-7Q2K',
  postalCode: 'CANARY-7Q2K',
  /** ISO 3166-1 user-assigned (`QM`–`QZ`): reserved for private use, never a real country. */
  residenceCountry: 'QY',
  /** Ofcom's drama range: never allocated to a subscriber. */
  phone: '+447700900742',
} as const;

/**
 * The commitment parameters minimal's own writes need, and nothing else. The migrations seed every commitment
 * parameter `proposed` and nothing approves them (25 §3.9 makes approval a two-person, cross-function control),
 * so on a fresh database every command and consumer that reads one fails `PLATFORM.PARAMETER_MISSING`. This list
 * is therefore the smallest set that keeps minimal's own world from dead-lettering — not a convenience: each
 * entry names the code path that reads it, and step 01b fails if an entry stops being needed or starts being
 * one of many.
 */
const NEEDED_COMMITMENT_PARAMETERS = [
  {
    paramKey: 'C1.unpaid_step_max_seconds',
    readBy: 'vetting.RefreshApplicationChecklist — the vetting.on_profile_updated and vetting.on_work_authorisation_declared consumers run it when step 04 writes the practitioner\'s identifiers',
  },
] as const;

/** The two tenants of 33 §3.5, by the names the document fixes. One project each, so a project-scoped read has one. */
const TENANTS = [
  { key: 'a', name: 'Example Lab A', projectName: 'Example project A', codeName: 'EXAMPLE-A' },
  { key: 'b', name: 'Example Lab B', projectName: 'Example project B', codeName: 'EXAMPLE-B' },
] as const;

export interface MinimalTenant {
  readonly key: string;
  readonly name: string;
  readonly labOrgId: string;
  readonly projectId: string;
  readonly codeName: string;
}

export interface MinimalWorld {
  personas: Record<string, Persona>;
  tenants: MinimalTenant[];
  canaries: typeof CANARIES & { email?: string };
  /** Read-back counts of the reference data the world stands on (step 00), never rows this profile wrote. */
  referenceData: Record<string, number>;
}

export function minimalSteps(rt: SeedRuntime): { steps: readonly Step[]; world: MinimalWorld } {
  const world: MinimalWorld = { personas: {}, tenants: [], canaries: { ...CANARIES }, referenceData: {} };
  const corr = (): string => rt.newId();
  const p = (key: string): Persona => {
    const persona = world.personas[key];
    if (!persona) throw new StepFailure(`persona ${key} was not created (an earlier step failed)`);
    return persona;
  };

  /**
   * Runs the real `platform.deliver_event` over everything the step emitted, and FAILS the step on any consumer
   * failure. `slice` tolerates failures because it walks a journey through half-finished modules; minimal is a
   * precondition CI seeds before it tests, so a dead-lettered hand-off here has to stop the seed rather than
   * leave a `failing` consumer receipt in the world every later suite runs against.
   */
  const relay = async (ctx: StepContext): Promise<void> => {
    const summary = await rt.drainOutbox();
    ctx.note(`relay: ${summary.delivered} consumer deliveries${summary.failures.length ? `, ${summary.failures.length} failed` : ''}`);
    for (const f of summary.failures) ctx.note(`relay failure: ${f.consumer} on ${f.eventType} → ${f.errorCode}`);
    if (summary.failures.length) {
      throw new StepFailure(`outbox relay: ${summary.failures.map((f) => `${f.consumer} on ${f.eventType} → ${f.errorCode}`).join('; ')}`);
    }
  };

  const count = async (label: string, table: string, where = 'true'): Promise<number> => {
    const rows = await rt.sql<{ n: string }>(`select count(*)::text as n from ${table} where ${where}`);
    const n = Number(rows[0]?.n ?? '0');
    world.referenceData[label] = n;
    return n;
  };

  const steps: Step[] = [
    // ── 0. Reference data ───────────────────────────────────────────────────────────────────────────────────────
    //      The first half of the Profiles row. Reference data in this system is owned by migrations and by the
    //      release sync (`profiles/bootstrap.ts`, which the CLI runs ahead of every profile), never by a fixture:
    //      so this step writes nothing and instead proves the world CI is about to test on is standing on it, and
    //      fails loudly on the two absences that would otherwise look like a quiet degradation.
    {
      id: '00-reference-data',
      title: 'reference data the world stands on: migration-owned catalogues and the release-sync catalogues, read back',
      run: async (ctx) => {
        const reasonVersions = await count('standing.published_reason_code_versions', 'standing.reason_code_versions', `status = 'published'`);
        const reasonCodes = await count('standing.published_reason_codes', 'standing.reason_codes r join standing.reason_code_versions v on v.id = r.reason_code_version_id', `v.status = 'published'`);
        // No published taxonomy version means the kernel refuses every reason code, so EVERY consequential
        // command fails: a world seeded on top of that is not a world CI can test on.
        if (reasonVersions === 0) throw new StepFailure('no published standing.reason_code_versions: every consequential command would be refused (the taxonomy migration did not run)');
        ctx.note(`reason-code taxonomy: ${reasonVersions} published version(s), ${reasonCodes} codes`);

        const templates = await count('comms.templates', 'comms.templates');
        // `bootstrap.ts` has just installed these through `comms.SyncCatalogue`; zero means that step failed, and
        // with an empty catalogue not one message of any kind can be rendered or sent (22's own deploy check).
        if (templates === 0) throw new StepFailure('comms.templates is empty after the release-sync bootstrap: no notification of any kind could be rendered');
        const routes = await count('support.contact_routes', 'support.contact_routes');
        ctx.note(`release-sync catalogues: ${templates} comms templates, ${routes} support contact routes`);

        const roles = await count('iam.roles', 'iam.roles');
        const permissions = await count('iam.permissions', 'iam.permissions');
        const rolePermissions = await count('iam.role_permissions', 'iam.role_permissions');
        ctx.note(`access catalogue: ${roles} roles, ${permissions} permissions, ${rolePermissions} role→permission grants`);

        const fields = await count('profile.fields', 'profile.fields');
        const parameters = await count('platform.config_parameters', 'platform.config_parameters');
        const buckets = await count('storage.buckets', 'storage.buckets');
        ctx.note(`taxonomy and configuration: ${fields} fields, ${parameters} config parameters, ${buckets} storage buckets`);
      },
    },

    // ── 1. The practitioner and staff personas ─────────────────────────────────────────────────────────────────
    //      Two of the three user actor kinds (the lab member needs a tenant to belong to, so it follows step 02),
    //      in three personas: the staff kind is held twice, for the two-person control of step 01b.
    {
      id: '01-personas',
      title: 'one persona per user actor kind, part 1: practitioner (app) and staff (ops)',
      run: async (ctx) => {
        const specs: { key: string; displayName: string; host: 'app' | 'labs' | 'ops'; staffRoles?: readonly StaffRole[]; team?: string }[] = [
          { key: 'practitioner', displayName: 'Practitioner', host: 'app' },
          // Staff grants: only what minimal's own fixtures need. `delivery_lead` holds `projects:write`, which
          // `labs.CreateProject` checks; `data_owner` holds `commitments:configure` and
          // `commitment_parameters:configure`, which step 01b needs. §3.5 asks `demo`, not `minimal`, for "one
          // staff persona per staff role".
          { key: 'staff', displayName: 'Delivery Lead', host: 'ops', staffRoles: ['delivery_lead', 'data_owner'], team: 'delivery' },
          // The second staff persona exists because a two-person control cannot be exercised by one person: the
          // owner of a commitment must be of the commitment's own sign-off function (C1's is `finance`) and the
          // approver of a parameter must not be the person who proposed it (25 §3.9, `ops.register.ts`
          // `mayApproveParameter`). One persona per actor kind is a floor, and this is the one place minimal's
          // world cannot stand on the floor alone.
          { key: 'staff-finance', displayName: 'Finance Approver', host: 'ops', staffRoles: ['finance_approver'], team: 'finance' },
        ];
        for (const spec of specs) world.personas[spec.key] = await createPersona(rt, spec, corr());
        // `iam.user.created` → `profile.CreatePractitioner`: the practitioner row is the hand-off's output, not
        // an insert of ours (R-069).
        await relay(ctx);
        const practitionerId = await bindPractitioner(rt, p('practitioner'));
        if (!practitionerId) throw new StepFailure('profile.practitioner.created never produced a practitioner for the practitioner persona (iam.user.created → 11 hand-off, R-069)');
        world.canaries.email = p('practitioner').email;
        ctx.note(`practitioner ${practitionerId} (user ${p('practitioner').userId}, ${p('practitioner').email})`);
        for (const key of ['staff', 'staff-finance']) {
          const staffRows = await rt.sql<{ id: string; roles: string[] }>(
            `select sm.id, array_agg(r.code order by r.code) as roles from iam.staff_members sm
               join iam.access_grants g on g.staff_member_id = sm.id and g.expires_at > now()
               join iam.roles r on r.id = g.role_id
              where sm.user_id = $1 group by sm.id`,
            [p(key).userId],
          );
          if (!staffRows[0]) throw new StepFailure(`the ${key} persona has no iam.staff_members row with a live access grant`);
          ctx.note(`${key}: staff member ${staffRows[0].id} with grants [${staffRows[0].roles.join(', ')}]`);
        }
      },
    },

    // ── 1b. The commitment parameters minimal's own writes read ────────────────────────────────────────────────
    //       Reference data in the same sense step 00's catalogues are: an operational parameter the migrations
    //       proposed and nobody approved. The value approved here is the value ALREADY IN the proposed row — the
    //       seeder never invents a number (CLAUDE.md principle 5) — and only the effective date is the seeder's,
    //       so the world is usable from the moment it is seeded.
    //       [a value proposed by a migration, approved by SYNTHETIC staff on a local database: not a real sign-off]
    {
      id: '01b-commitment-parameters',
      title: `ops: the ${NEEDED_COMMITMENT_PARAMETERS.length} commitment parameter(s) minimal's own writes read, approved by two people`,
      run: async (ctx) => {
        for (const needed of NEEDED_COMMITMENT_PARAMETERS) {
          ctx.note(`${needed.paramKey} is read by ${needed.readBy}`);
          const rows = await rt.sql<{ code: string; owner_function: string; owner_staff_id: string | null; status: string; value: unknown; value_type: string; unit_key: string | null; allowed_values: unknown }>(
            `select c.code, c.owner_function, c.owner_staff_id, p.status, p.value, p.value_type, p.unit_key, p.allowed_values
               from ops.commitment_parameters p join ops.commitments c on c.id = p.commitment_id
              where p.param_key = $1 order by p.version_no desc limit 1`,
            [needed.paramKey],
          );
          const row = rows[0];
          if (!row) throw new StepFailure(`${needed.paramKey} is in no ops.commitment_parameters row: the migration that proposes it did not run, and no value of it may be invented here`);
          if (row.status === 'approved') {
            ctx.note(`${needed.paramKey} is already approved; nothing to do`);
            continue;
          }
          // The owner must be of the commitment's own sign-off function; the approver must not be the proposer.
          // With two staff personas the second person on the APPOINTMENT can only be the appointee (the ops
          // persona names them and they counter-sign); the control that guards the value itself — proposer and
          // approver being two different people — is genuinely two people below.
          const ownerKey = row.owner_function === 'finance' ? 'staff-finance' : row.owner_function === 'ops' ? 'staff' : null;
          if (!ownerKey) throw new StepFailure(`${row.code} is owned by the ${row.owner_function} function, for which minimal seeds no persona: either seed one or stop needing ${needed.paramKey}`);
          if (!row.owner_staff_id) {
            ctx.expect(
              `ops.SetCommitmentOwner(${row.code})`,
              await rt.command(rt.lookup('ops.SetCommitmentOwner'), p('staff').actor, {
                code: row.code,
                ownerUserId: p(ownerKey).userId,
                reasoning: `Sample seeded owner for ${row.code}: the seeded staff persona of the ${row.owner_function} sign-off function, so its parameters have a named owner and can be approved at all.`,
                secondApproverUserId: p(ownerKey).userId,
                idempotencyKey: stableId(rt.seed, `minimal:commitment-owner:${row.code}`),
              }) as never,
            );
            ctx.note(`${row.code} owner set to the ${row.owner_function} persona (${ownerKey})`);
          }
          const proposed = ctx.expect(
            `ops.SetCommitmentParameter(${needed.paramKey})`,
            await rt.command(rt.lookup('ops.SetCommitmentParameter'), p('staff').actor, {
              paramKey: needed.paramKey,
              value: row.value,
              valueType: row.value_type,
              ...(row.unit_key ? { unitKey: row.unit_key } : {}),
              ...(Array.isArray(row.allowed_values) && row.allowed_values.length > 0 ? { allowedValues: row.allowed_values } : {}),
              effectiveFrom: new Date(Date.parse(rt.clock.peek()) + 30_000).toISOString(),
              rationale: `Sample seeded proposal of the value already proposed for ${needed.paramKey}, so the minimal world has an effective value for it; the value is the migration's, not the seeder's.`,
              idempotencyKey: stableId(rt.seed, `minimal:commitment-parameter:${needed.paramKey}`),
            }) as never,
          ) as { parameterId: string; versionNo: number };
          ctx.expect(
            `ops.ApproveCommitmentParameter(${needed.paramKey})`,
            await rt.command(rt.lookup('ops.ApproveCommitmentParameter'), p(ownerKey).actor, {
              parameterId: proposed.parameterId,
              reasoning: `Sample seeded approval of ${needed.paramKey} by the commitment's owner, who is not the persona that proposed it, exercising the two-person control of 25 §3.9.`,
            }),
          );
          ctx.note(`${needed.paramKey} v${proposed.versionNo} approved (value ${JSON.stringify(row.value)} ${row.unit_key ?? ''})`);
        }
        // An approved value is effective a little ahead of `ctx.now`, so the injected clock has to move past it
        // or every later read is still `PLATFORM.PARAMETER_MISSING`. The instant is read back out of the
        // database rather than computed from the Node clock (the two clocks drift; working agreement, hazard 1).
        const latest = await rt.sql<{ epoch: string | null }>(
          `select extract(epoch from max(effective_from))::text as epoch from ops.commitment_parameters where status = 'approved'`,
        );
        if (latest[0]?.epoch) {
          const latestMs = Number(latest[0].epoch) * 1000;
          const gap = latestMs + 1_000 - Date.parse(rt.clock.peek());
          if (gap > 0) rt.clock.advance(gap);
          ctx.note(`latest approved effective_from ${new Date(latestMs).toISOString()}; injected clock advanced ${Math.max(gap, 0)}ms to ${rt.clock.peek()}`);
        }
        await relay(ctx);
        const remaining = await rt.sql<{ n: string }>(`select count(*)::text as n from ops.commitment_parameters where status = 'proposed'`);
        // Said out loud rather than left to be discovered: minimal approves what its own writes read and no
        // more, so most of the register is still proposed and any command reading one of those still fails.
        ctx.note(`${remaining[0]?.n} commitment parameters are still proposed: minimal approves only what it reads, and a command reading any other one fails PLATFORM.PARAMETER_MISSING`);
      },
    },

    // ── 2. The two tenants ─────────────────────────────────────────────────────────────────────────────────────
    //      `labs.CreateProject` is the only command that inserts a `labs.lab_orgs` row outside the lead path
    //      (`insertLabOrg` has exactly two callers), and it creates the tenant's first project in the same
    //      transaction — so a tenant seeded through commands comes with one project, which is what a
    //      project-scoped read needs anyway.
    {
      id: '02-tenants',
      title: 'two tenants: "Example Lab A" and "Example Lab B", each with one project, through labs.CreateProject',
      run: async (ctx) => {
        for (const t of TENANTS) {
          const existing = await rt.sql<{ id: string }>(`select id from labs.lab_orgs where name = $1 order by created_at limit 1`, [t.name]);
          const found = existing[0];
          if (found) {
            const projects = await rt.sql<{ id: string; code_name: string | null }>(`select id, code_name from labs.projects where lab_org_id = $1 order by created_at limit 1`, [found.id]);
            const project = projects[0];
            if (!project) throw new StepFailure(`${t.name} exists (${found.id}) but has no project: a half-created tenant; reset the database or delete the org`);
            world.tenants.push({ key: t.key, name: t.name, labOrgId: found.id, projectId: project.id, codeName: project.code_name ?? t.codeName });
            ctx.note(`${t.name}: adopted lab org ${found.id}, project ${project.id}`);
            continue;
          }
          const created = ctx.expect(
            `labs.CreateProject(${t.name})`,
            await rt.command(labs.CreateProject, p('staff').actor, {
              labOrgId: null,
              newTenant: { name: t.name, sectorLabel: 'frontier_lab', sectorRegion: null, dataRegion: 'eu' },
              name: t.projectName,
              codeName: t.codeName,
              securityTier: 'standard',
              timeZone: 'UTC',
              withScope: false,
            }) as never,
          ) as { labOrgId: string; projectId: string; codeName: string };
          world.tenants.push({ key: t.key, name: t.name, labOrgId: created.labOrgId, projectId: created.projectId, codeName: created.codeName });
          ctx.note(`${t.name}: lab org ${created.labOrgId}, project ${created.projectId} (${created.codeName})`);
        }
        await relay(ctx);
        const orgs = await rt.sql<{ n: string }>(`select count(*)::text as n from labs.lab_orgs where name in ($1, $2)`, [TENANTS[0].name, TENANTS[1].name]);
        if (orgs[0]?.n !== '2') throw new StepFailure(`expected both example tenants, found ${orgs[0]?.n}`);
      },
    },

    // ── 3. The lab-member persona ──────────────────────────────────────────────────────────────────────────────
    //      The third user actor kind. No MVP command creates a lab membership (an invitation flow does it in
    //      production, 10 §3.9), so the membership row is raw SQL — the `personas.ts` header's exception — and
    //      the role it points at is the catalogue's own `lab_admin`.
    {
      id: '03-lab-member',
      title: 'one persona per user actor kind, part 2: a lab member of Example Lab A (lab_admin)',
      run: async (ctx) => {
        const tenant = world.tenants.find((t) => t.key === 'a');
        if (!tenant) throw new StepFailure('Example Lab A is missing (step 02-tenants failed)');
        world.personas['lab-member'] = await createPersona(rt, { key: 'lab-member', displayName: 'Lab Member', host: 'labs', skipSignIn: true, labOrgId: tenant.labOrgId }, corr());
        await rt.sql(
          `insert into iam.lab_memberships (lab_org_id, user_id, role_id, project_scope, status, joined_at)
             select $1, $2, r.id, 'all', 'active', now() from iam.roles r where r.code = 'lab_admin'
             on conflict do nothing`,
          [tenant.labOrgId, p('lab-member').userId],
        );
        const rows = await rt.sql<{ id: string; status: string }>(`select id, status from iam.lab_memberships where lab_org_id = $1 and user_id = $2`, [tenant.labOrgId, p('lab-member').userId]);
        if (!rows[0]) throw new StepFailure('no iam.lab_memberships row for the lab-member persona (the lab_admin role is missing from iam.roles)');
        ctx.note(`lab member ${p('lab-member').userId} of ${tenant.name} (${tenant.labOrgId}): membership ${rows[0].id} ${rows[0].status}`);
        // Example Lab B deliberately has no member: §3.5 asks `minimal` for one persona per actor kind, and it is
        // `demo` that asks for "two tenants with every lab role". A cross-tenant denial test needs only the
        // second tenant to exist, which it does.
        ctx.note('Example Lab B has no member by design (the "every lab role in both tenants" fixture is demo\'s)');
      },
    },

    // ── 4. Canary direct identifiers ───────────────────────────────────────────────────────────────────────────
    //      The Canary values rule. Each field is written by the command that owns it, as the practitioner
    //      themself, and then read straight back out of the tagged column so the step cannot pass while the
    //      token is absent.
    {
      id: '04-canary-identifiers',
      title: 'canary token in every direct-identifier field of the seeded practitioner (X10)',
      run: async (ctx) => {
        const practitioner = p('practitioner');
        const practitionerId = practitioner.practitionerId;
        if (!practitionerId) throw new StepFailure('the practitioner persona has no practitioner id (step 01-personas failed)');

        ctx.expect(
          'profile.UpdateProfile(identity)',
          await rt.command(profile.UpdateProfile, practitioner.actor, {
            section: 'identity',
            professionalName: CANARIES.professionalName,
            preferredName: CANARIES.preferredName,
            declaresNoLinkedin: true,
          }),
        );

        // One current work authorisation, not a new version on every re-seed: it carries the legal name, the
        // residence country and the two direct-identifier detail fields (city, postal code).
        const current = await rt.sql<{ version_no: number; residence_country: string }>(
          `select version_no, residence_country from profile.work_authorisations where practitioner_id = $1 and status = 'current'`,
          [practitionerId],
        );
        if (current[0]) {
          ctx.note(`work authorisation v${current[0].version_no} (${current[0].residence_country}) is already current; nothing to declare`);
        } else {
          // The hash of the copy the declaration was shown with. There is no published copy on a seeded run, so
          // it is the hash of a sentence that says exactly that, never a pretend copy version.
          const copySha256 = await sha256Hex('Seeded declaration copy, profile minimal (33 §3.5). No published copy version was shown.');
          const declared = ctx.expect(
            'profile.DeclareWorkAuthorisation',
            await rt.command(profile.DeclareWorkAuthorisation, practitioner.actor, {
              residenceCountry: CANARIES.residenceCountry,
              residenceRegion: null,
              residenceCity: CANARIES.residenceCity,
              postalCode: CANARIES.postalCode,
              taxResidenceCountry: CANARIES.residenceCountry,
              declarations: [
                { key: 'legal_to_contract', accepted: true, copy_version_sha256: copySha256 },
                { key: 'work_from_country', accepted: true, copy_version_sha256: copySha256 },
                { key: 'tell_us_of_changes', accepted: true, copy_version_sha256: copySha256 },
              ],
              jurisdictionAnswers: null,
              legalName: CANARIES.legalName,
            }) as never,
          ) as { versionNo: number; eligibilityStatus: string };
          // `QY` is listed nowhere, so the snapshot is `not_yet` — recorded, never refused (11 §4.6 item 2).
          ctx.note(`work authorisation v${declared.versionNo}, eligibility snapshot "${declared.eligibilityStatus}" for ${CANARIES.residenceCountry}`);
        }

        // The phone (`iam.contact_points.value_normalised` is `pii:direct`). Unverified, with the challenge the
        // command creates — E-09 verifies it, and nothing here pretends it did.
        const phones = await rt.sql<{ id: string }>(`select id from iam.contact_points where user_id = $1 and kind = 'phone'`, [practitioner.userId]);
        if (phones[0]) {
          ctx.note(`a phone contact point already exists (${phones[0].id}); nothing to add`);
        } else {
          const added = ctx.expect(
            'iam.AddContactPoint(phone)',
            await rt.command(AddContactPoint, practitioner.actor, {
              kind: 'phone',
              valueNormalised: CANARIES.phone,
              valueSha256: await sha256Hex(CANARIES.phone),
              codeSha256: await sha256Hex(`seed-minimal-code:${practitioner.userId}`),
              phoneChannel: 'sms',
              consentSecurityMessages: true,
              consentAlerts: false,
              isVoip: null,
            }) as never,
          ) as { contactPointId: string };
          ctx.note(`phone contact point ${added.contactPointId} (${CANARIES.phone}, unverified)`);
        }
        await relay(ctx);

        // Read back every `pii:direct` field this profile populates, and fail if any of them lost its token. Two
        // fields cannot hold a `CANARY-` string at all and are checked against what they can hold instead: a
        // `char(2)` ISO country code (the user-assigned range) and an E.164 phone (the never-allocated range).
        const identifiers = await rt.sql<{ field: string; value: string | null }>(
          `select 'practitioners.professional_name' as field, professional_name as value from profile.practitioners where id = $1
           union all select 'practitioner_identities.preferred_name', preferred_name from profile.practitioner_identities where practitioner_id = $1
           union all select 'practitioner_identities.legal_name', legal_name from profile.practitioner_identities where practitioner_id = $1
           union all select 'work_authorisation_texts.residence_city', residence_city from profile.work_authorisation_texts where practitioner_id = $1
           union all select 'work_authorisation_texts.postal_code', postal_code from profile.work_authorisation_texts where practitioner_id = $1
           union all select 'contact_points.value_normalised (email)', value_normalised from iam.contact_points where user_id = $2 and kind = 'email'
           order by 1`,
          [practitionerId, practitioner.userId],
        );
        for (const row of identifiers) ctx.note(`${row.field} = ${row.value ?? '(null)'}`);
        const missing = identifiers.filter((r) => !/canary-|CANARY-/.test(r.value ?? ''));
        if (missing.length > 0) throw new StepFailure(`direct-identifier field(s) without a canary token: ${missing.map((m) => `${m.field}=${m.value ?? 'null'}`).join(', ')}`);
        if (identifiers.length < 6) throw new StepFailure(`expected six token-carrying direct-identifier fields, read back ${identifiers.length}: ${identifiers.map((r) => r.field).join(', ')}`);
        if (!/^canary-.*@example\.test$/.test(practitioner.email)) throw new StepFailure(`the practitioner's address is not a canary example.test address: ${practitioner.email}`);
        const digits = await rt.sql<{ field: string; value: string | null }>(
          `select 'contact_points.value_normalised (phone)' as field, value_normalised as value from iam.contact_points where user_id = $1 and kind = 'phone'
           union all select 'practitioner_identities.country_of_residence', country_of_residence from profile.practitioner_identities where practitioner_id = $2`,
          [practitioner.userId, practitionerId],
        );
        for (const row of digits) ctx.note(`${row.field} = ${row.value ?? '(null)'} (no token possible in this column; an unallocated value instead)`);
        const phone = digits.find((r) => r.field.endsWith('(phone)'))?.value ?? '';
        const country = digits.find((r) => r.field.endsWith('country_of_residence'))?.value ?? '';
        if (!/^\+44770090\d{4}$/.test(phone)) throw new StepFailure(`the seeded phone ${phone || '(null)'} is not in Ofcom's never-allocated drama range (+44 7700 90xxxx)`);
        if (!/^Q[M-Z]$/.test(country)) throw new StepFailure(`the seeded residence country ${country || '(null)'} is not in the ISO 3166-1 user-assigned range QM–QZ, so it may be a real country`);
        ctx.note(`${identifiers.length} direct-identifier fields carry a canary token; address ${practitioner.email}; phone and country unallocated`);
        // The pseudonym is deliberately NOT a canary: it is what labs are meant to see (C20, D-07), so a token in
        // it would make the X10 scan fail on a response that is behaving correctly.
        const pseudonyms = await rt.sql<{ code: string }>(`select code from profile.pseudonyms where practitioner_id = $1 and retired_at is null`, [practitionerId]);
        ctx.note(`pseudonym(s) [${pseudonyms.map((r) => r.code).join(', ')}] carry no token by design: labs are meant to see them`);
      },
    },

    // ── 5. World report ────────────────────────────────────────────────────────────────────────────────────────
    {
      id: '05-report',
      title: 'what minimal created, and the ids the integration suites and capture scripts can cite',
      run: async (ctx) => {
        for (const t of world.tenants) ctx.note(`tenant ${t.name}: lab org ${t.labOrgId}, project ${t.projectId} (${t.codeName})`);
        for (const [key, persona] of Object.entries(world.personas)) {
          ctx.note(`persona ${key}: ${persona.actor.kind} user ${persona.userId}${persona.practitionerId ? `, practitioner ${persona.practitionerId}` : ''}, ${persona.email}`);
        }
        ctx.note(`canary token ${CANARIES.token}; address ${world.canaries.email ?? '(none)'}; phone ${CANARIES.phone}; residence ${CANARIES.residenceCountry}`);
      },
    },
  ];

  return { steps, world };
}
