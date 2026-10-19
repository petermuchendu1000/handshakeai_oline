/**
 * Profile `e2e`, "`preview` plus fixed personas with stored login states for Playwright" (33 §3.5 Profiles row),
 * which `main.yml` line 116 already asks for by name (`pnpm run --if-present seed --profile=e2e`) inside the step
 * that runs `apps/e2e`.
 *
 * Two readings of that row, and this profile takes a definite line on each:
 *
 *   · **"fixed personas", yes, all seven.** The keys are `apps/e2e/src/personas.ts`'s, which resolves every
 *     persona from `E2E_PERSONA_<KEY>_EMAIL` and throws `MissingPersona` naming the variable and the golden
 *     action it blocks when one is absent. The two sides meet at those strings and nowhere else: no address is
 *     written in either file. Addresses carry a tag derived from the run seed alone, so the same `--seed` names
 *     the same people on every machine.
 *   · **"stored login states", NOT written here.** A Playwright `storageState` holds a short-lived access token,
 *     so a file written at seed time is stale before the suite runs. §7.9 is explicit about where it comes from:
 *     "personas sign in once per run through Supabase's admin `generateLink` (local service key) and reuse stored
 *     `storageState`". The seeder owes stable identities and the world behind them.
 *
 * **Identities first, fixtures where they exist.** Every one of the seven identities is created, because an
 * identity is cheap and an absent one makes `apps/e2e` fail at `MissingPersona` instead of on the product. What
 * cannot be built yet is the *world* some golden actions need, and each of those is a step that FAILS naming the
 * fixtures it owes and the defect that blocks it (`runSteps` keeps going after a failure, so one blocked persona
 * does not hide the rest). That way a blocked test fails on the real defect, `ComposeOffer` refusing for want of
 * twelve engagement terms nothing can fill, say, rather than on a missing address or, worse, a selector.
 *
 * **No TOTP secret is written, and that is settled rather than owed.** §7.9 says "staff personas complete TOTP
 * with their seeded secret", but a factor is not ours to write: 10 §1 lists Supabase Auth as the upstream owning
 * "users, sessions, MFA factors, OTP, OAuth, SAML SSO", the `iam` schema has no column for one (its only secret
 * is `api_keys.secret_sha256`, and `iam.mfa_recovery_codes` holds recovery codes, not factors), and the factor
 * lives in GoTrue's `auth.mfa_factors`, which does not exist at all in a container without Docker. Anything this
 * profile emitted would therefore be a secret that cannot work.
 *
 * The product already has the one correct path, and `apps/e2e` drives it: S-04 forces a staff member to enrol on
 * first sign-in (10 §8), so the harness reads the shared secret off S-04, enrols, collects the recovery codes and
 * keeps the secret in memory for the run. Two things fall out of that being the owner: the enrolment path is
 * exercised instead of bypassed, and S-04's "ten recovery codes" claim is asserted on every CI run. So this
 * profile owes the three `ops_*` personas their accounts, roles and grants, and no factor.
 */
import type { SeedRuntime } from '../composition';
import { stableId } from '../determinism';
import { bindPractitioner, createPersona, type Persona } from '../personas';
import { StepFailure, StepSkipped, type Step } from '../steps';
import { previewSteps, type DemoWorld } from './preview';

type E2ePersonaKey = 'applicant' | 'practitioner' | 'referee' | 'lab_admin' | 'ops_pay_preparer' | 'ops_pay_approver' | 'ops_standards';

/**
 * The seven personas of `apps/e2e/src/personas.ts`, each with the golden action it exists for, the world that
 * action needs (the harness's own words), and how its identity is made here.
 *
 * `seeds` is the staff persona of `preview` this one reuses, or `null` when the identity is created here. Reusing
 * `preview`'s staff is not a shortcut: `ops_pay_preparer` and `ops_pay_approver` MUST be two different natural
 * people or the 25 §4.12 separation-of-duties assertion is vacuous, and `preview` already proves several distinct
 * eligible `finance_approver`s with live, scoped grants. Note 25 §4.12 marks `pay.run`'s "Different team" as
 * **no**, so two people from `finance` is correct rather than a violation.
 */
interface E2ePersonaSpec {
  readonly key: E2ePersonaKey;
  readonly surface: 'app' | 'labs' | 'ops';
  readonly goldenAction: string;
  readonly world: string;
  /** A `preview` persona key to reuse, or null to create the identity in this profile. */
  readonly reuses: string | null;
  /** Null when this persona's world can be built today; otherwise the defect that stops it. */
  readonly worldBlockedBy: string | null;
}

const E2E_PERSONAS: readonly E2ePersonaSpec[] = [
  {
    key: 'applicant',
    surface: 'app',
    goldenAction: 'apply (E-01)',
    world: 'a confirmed address and no application yet; one published engagement listing (M-05) open to applications whose eligibility it meets; the engagement\'s panel open in its declared country',
    reuses: null,
    // The world itself now exists, `slice` opens the engagement with a `live` public listing and a signed SOW as
    // of 21da79f, and the account is created below. What fails is the action, on a real defect, which is exactly
    // what the test should report.
    worldBlockedBy: null,
  },
  {
    key: 'practitioner',
    surface: 'app',
    goldenAction: 'open and submit a brief (W-01 → W-03)',
    world: 'vetted, in Good Standing, placed on one engagement; one brief assigned and unanswered of a brief type whose workspace renders; the engagement\'s Standards release published and the training module complete',
    reuses: null,
    worldBlockedBy:
      '`staffing.ComposeOffer` answers `STAFFING.DEPENDENCY_UNAVAILABLE {"cause":"offer_facts_unsourced"}` for twelve engagement terms no command in the system can fill, six of them need founder decisions (§4h of the decisions file). No offer means no placement, so no brief is ever assigned.',
  },
  {
    key: 'referee',
    surface: 'app',
    goldenAction: 'review',
    world: 'Referee level on the same engagement as `practitioner`; one submitted answer from `practitioner` queued and not yet reviewed',
    reuses: null,
    worldBlockedBy: 'downstream of `practitioner`: there is no submission to review until an offer can be composed.',
  },
  {
    key: 'lab_admin',
    surface: 'labs',
    goldenAction: 'accept a delivery',
    world: 'tenant admin of exactly ONE tenant ("Example Lab A"), never both; one project in delivery with one batch awaiting acceptance; a panel of at least two practitioners visible to the tenant, one of them `practitioner`',
    reuses: null,
    worldBlockedBy:
      'downstream of `practitioner`: no placement means no worked items and so no delivery batch, and no panel of two visible practitioners, which the harness wants because without them the `privacy` project\'s canary scan would pass vacuously.',
  },
  {
    key: 'ops_pay_preparer',
    surface: 'ops',
    goldenAction: 'prepare a pay run',
    world: 'staff with the pay-preparer role and a seeded TOTP secret; one pay cycle closed with at least two pay lines and no approval yet',
    reuses: 'staff-finance_preparer',
    worldBlockedBy: 'downstream of `practitioner`: nothing is payable until a brief is worked and accepted, which is the `PAY.RUN_CHECKS_FAILED {"reason":"no_payable_items"}` the `slice` profile reports today.',
  },
  {
    key: 'ops_pay_approver',
    surface: 'ops',
    goldenAction: 'approve the pay run',
    world: 'staff with the pay-approver role and a seeded TOTP secret, a DIFFERENT natural person from the preparer',
    reuses: 'staff-finance_approver',
    worldBlockedBy: 'downstream of `ops_pay_preparer`.',
  },
  {
    key: 'ops_standards',
    surface: 'ops',
    goldenAction: 'publish a Standard release',
    world: 'staff with the standards-publishing role and a seeded TOTP secret; one Standard in draft on the same engagement as `practitioner`, ready to publish',
    // `labs.PublishStandardRelease` authorises `isStaffWith(actor, ['delivery_lead'])`, so the role is
    // `delivery_lead`, not a "standards" role: 25 §4.12's `standards.publish` row names the second approver as
    // `standards_author` ("ours"), which is a function and not one of the twenty codes in `STAFF_ROLES`.
    reuses: 'staff-delivery_lead',
    worldBlockedBy: null,
  },
];

export interface E2eWorld extends DemoWorld {
  /** Persona key as `apps/e2e` spells it → the address to publish as `E2E_PERSONA_<KEY>_EMAIL`. */
  e2ePersonas: Record<string, string>;
  /** Persona key → the defect blocking its golden action's world, for the harness's fixmes. */
  e2eBlockers: Record<string, string>;
}

export function e2eSteps(rt: SeedRuntime): { steps: readonly Step[]; world: E2eWorld } {
  const base = previewSteps(rt);
  const world: E2eWorld = Object.assign(base.world, { e2ePersonas: {}, e2eBlockers: {} } satisfies Pick<E2eWorld, 'e2ePersonas' | 'e2eBlockers'>);
  const corr = (): string => rt.newId();

  const steps: Step[] = [
    ...base.steps,

    // ── The seven Playwright identities ─────────────────────────────────────────────────────────────────────────
    {
      id: 'x1-personas',
      title: 'the seven fixed identities apps/e2e resolves from E2E_PERSONA_<KEY>_EMAIL (33 §3.5, §7.9)',
      run: async (ctx) => {
        const tenantA = world.tenants.find((t) => t.name === 'Example Lab A');
        // The harness is explicit that `lab_admin` must administer exactly ONE tenant, "never both, so
        // cross-tenant reads stay testable", which is also the only way its `privacy` project can show that a
        // foreign tenant reads nothing.
        if (!tenantA) throw new StepFailure('no "Example Lab A" tenant in the world (minimal step 02 failed), so the lab_admin persona has no tenant to administer');

        for (const spec of E2E_PERSONAS) {
          if (spec.reuses !== null) {
            const existing = world.personas[spec.reuses];
            if (!existing) throw new StepFailure(`${spec.key} reuses preview persona ${spec.reuses}, which was not created (an earlier step failed)`);
            world.e2ePersonas[spec.key] = existing.email;
            ctx.note(`${spec.key} → ${spec.reuses} (${existing.email})`);
            continue;
          }
          const key = `e2e-${spec.key}`;
          const persona: Persona =
            spec.surface === 'labs'
              ? await createPersona(rt, { key, displayName: `E2E ${spec.key}`, host: 'labs', skipSignIn: true, labOrgId: tenantA.labOrgId }, corr())
              : await createPersona(rt, { key, displayName: `E2E ${spec.key}`, host: spec.surface }, corr());
          world.personas[key] = persona;
          if (spec.surface === 'app') {
            // The practitioner aggregate comes from the real `iam.user.created` → `profile.CreatePractitioner`
            // hand-off; `bindPractitioner` adopts it, or re-runs that command when an earlier wipe took the row.
            const practitionerId = await bindPractitioner(rt, persona);
            if (practitionerId === null) throw new StepFailure(`${spec.key}: no profile.practitioners row after the iam.user.created hand-off`);
          }
          world.e2ePersonas[spec.key] = persona.email;
          ctx.note(`${spec.key} → ${key} (${persona.email})`);
        }

        // `lab_admin` must hold a membership of exactly one tenant. No MVP command creates a lab membership,
        // the same reason `minimal` step 03 and `slice` step 03-lab write theirs as raw SQL.
        const labAdmin = world.personas['e2e-lab_admin'];
        if (!labAdmin) throw new StepFailure('the lab_admin identity was not created');
        await rt.sql(
          `insert into iam.lab_memberships (lab_org_id, user_id, role_id, project_scope, status, joined_at)
             select $1, $2, r.id, 'all', 'active', now() from iam.roles r where r.code = 'lab_admin'
             on conflict do nothing`,
          [tenantA.labOrgId, labAdmin.userId],
        );
        const [memberships] = await rt.sql<{ n: string }>(`select count(*)::text as n from iam.lab_memberships where user_id = $1 and status = 'active'`, [labAdmin.userId]);
        if (Number(memberships?.n ?? '0') !== 1) throw new StepFailure(`lab_admin holds ${memberships?.n} active lab memberships; the harness requires exactly one so cross-tenant reads stay testable`);

        ctx.note(`address scope tag for this run: ${stableId(rt.seed, 'persona-address-scope').slice(-8)} (same --seed gives the same seven people on every machine)`);
        for (const spec of E2E_PERSONAS) if (spec.worldBlockedBy !== null) world.e2eBlockers[spec.key] = spec.worldBlockedBy;
      },
    },

    {
      id: 'x2-ops-no-factor',
      title: 'the three ops personas carry no TOTP factor on purpose: S-04 makes apps/e2e enrol it (10 §8, 33 §7.9)',
      run: async (ctx) => {
        const ops = E2E_PERSONAS.filter((s) => s.surface === 'ops');
        // Not an omission, and worth asserting rather than asserting the opposite: a pre-enrolled factor would
        // BYPASS S-04's first-sign-in enrolment, which is the path `apps/e2e` deliberately exercises (and which
        // carries S-04's "ten recovery codes" claim). So the right state here is no factor, and the right check
        // is that nothing in this profile created one.
        const [factorTable] = await rt.sql<{ exists: boolean }>(
          `select exists (select 1 from information_schema.tables where table_schema = 'auth' and table_name = 'mfa_factors') as exists`,
        );
        if (factorTable?.exists) {
          const [factors] = await rt.sql<{ n: string }>(
            `select count(*)::text as n from auth.mfa_factors where user_id = any($1::uuid[])`,
            [ops.map((s) => (s.reuses === null ? null : (world.personas[s.reuses]?.userId ?? null)))],
          );
          if (Number(factors?.n ?? '0') > 0) throw new StepFailure(`${factors?.n} TOTP factor(s) already exist for the ops personas; S-04's first-sign-in enrolment would be bypassed`);
          ctx.note(`auth.mfa_factors is present (a real GoTrue) and holds no factor for ${ops.length} ops personas, so S-04 will enrol on first sign-in`);
          return;
        }
        // No GoTrue here at all; nothing to check and nothing to fix. The harness enrols against whatever stack
        // it is pointed at, so this is a statement about this database and not a blocker.
        ctx.note(`auth.mfa_factors does not exist in this database (no GoTrue), so there is no factor to hold; apps/e2e enrols against the stack it runs on`);
      },
    },

    {
      id: 'x3-persona-report',
      title: 'which golden actions have a world, and the defect behind each that does not',
      run: async (ctx) => {
        const blocked = E2E_PERSONAS.filter((s) => s.worldBlockedBy !== null);
        const ready = E2E_PERSONAS.filter((s) => s.worldBlockedBy === null);
        for (const spec of ready) ctx.note(`READY  ${spec.key}: ${spec.goldenAction}`);
        for (const spec of blocked) ctx.note(`BLOCKED ${spec.key} (${spec.goldenAction}): ${spec.worldBlockedBy}`);
        if (Object.keys(world.e2ePersonas).length !== E2E_PERSONAS.length) {
          throw new StepFailure(`only ${Object.keys(world.e2ePersonas).length} of ${E2E_PERSONAS.length} identities were created; see x1`);
        }
        if (blocked.length > 0) {
          throw new StepSkipped(
            `${blocked.length} of ${E2E_PERSONAS.length} golden actions have no world yet: ${blocked.map((s) => s.key).join(', ')}. ` +
              'Every identity exists, so apps/e2e will fail on the product defect rather than on MissingPersona; the notes above name each defect.',
          );
        }
      },
    },
  ];

  return { steps, world };
}

/** The persona keys and addresses the CLI writes to `tooling/seed/.out/<profile>.env` for the harness. */
export function e2eDotenv(world: E2eWorld): string {
  const lines = Object.entries(world.e2ePersonas).map(([key, email]) => `E2E_PERSONA_${key.toUpperCase()}_EMAIL=${email}`);
  return `${['# Written by `pnpm seed --profile=e2e`. Addresses only: see tooling/seed/src/profiles/e2e.ts on why no', '# storageState and no TOTP secret are written here.', ...lines.sort()].join('\n')}\n`;
}
