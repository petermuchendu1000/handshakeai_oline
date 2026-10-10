# 37 · Implementation patterns

*Reference vertical: 10 Identity & Access and 26 Platform (M1) · 9 October 2026 · Status: in force for every module build*

This is the recipe every module follows, written from code that runs: email-code sign-in (S-01–S-05, S-10), TOTP (S-04), E-50, A-29, the Send Email Hook and the `/api/jobs` door. Copy the shapes, not the IAM specifics. Where this document and `00`/`33` disagree, `00`/`33` win and this file is corrected.

Contents: 1 File layout · 2 A command · 3 A query · 4 Emitting events · 5 Recording a Decision Record · 6 A subscriber · 7 A job · 8 Flows (provider calls around transactions) · 9 The composition root · 10 A Server Action · 11 A page · 12 A route handler · 13 Integration tests · 14 Unit and property tests · 15 pgTAP tests and migrations · 16 E2E and screenshots · 17 Checklist · 18 Gaps the reference vertical found.

---

## 1. File layout

```
modules/<schema>/
  src/
    index.ts          'server-only'; re-exports registry.ts plus flows, adapters and the descriptors pages need
    registry.ts       commands, queries, subscribers, jobs (no 'server-only', so tests can load it)
    manifest.ts       GENERATED from the module document; never hand-edited (report drift instead)
    commands/<kebab>.ts      one defineCommand per file
                      (query descriptors live in packages/contracts/src/<schema>/descriptors.ts, not here)
    queries/<kebab>.ts       one defineQuery per file
    domain/*.ts       pure: no I/O, no Date.now()/Math.random(), no infra/, db or next imports
    infra/*.ts        SQL (sqlOf(tx)), single-consumer provider adapters, ports implemented
    flows/*.ts        application services: provider calls before/after a transaction, hashing, orchestration
    subscribers.ts    subscribe(...) registrations
    jobs.ts           JobDeclaration[]: schedule + the command each job runs
  test/
    unit/*.test.ts  property/*.prop.test.ts  integration/*.int.test.ts (+ harness.ts)  e2e/*.e2e.mjs
  vitest.config.js (unit)  vitest.int.config.js (integration: `pnpm --filter @pantheons/<schema> test:int`)
apps/web/
  src/server/composition.ts     the only file that imports module packages and registers them
  src/server/<schema>-runtime.ts the module's ports from env (fails closed when unconfigured)
  app/(group)/<shell>/<route>/page.tsx   thin: pageId + metadata + one shared page component
```

Routes live under the shell segment the middleware rewrites to: `app.` → `app/(app)/app-shell/…`, `labs.` → `(labs)/labs-shell/…`, `ops.` → `(ops)/ops-shell/…`. A page in `(app)/settings/` would only ever be served on the marketing host. Pages that every host serves (sign-in) get one thin route file per shell that renders a shared component (`app/(auth)/{app,labs,ops}-shell/auth/**`, shared code in `app/(auth)/_pages/`).

## 2. A command

`modules/iam/src/commands/revoke-session.ts`:

```ts
export const RevokeSession = defineCommand({
  name: 'iam.RevokeSession',                       // <schema>.<PascalVerb>; schema = module (kernel checks)
  input: z.object({ sessionContextId: z.uuid() }), // zod at the boundary; nothing else reaches the handler
  output: z.object({ sessionId: z.uuid(), wasCurrent: z.boolean() }),
  consequential: false,                            // true forces ctx.recordDecision (§5)
  errors: [IAM_ERRORS.notFound.code],              // documented codes only (10 §5.1 "Errors")
  authorize: isSignedIn,                           // actor-level check; row-level is RLS + the WHERE clause
  handler: async (ctx, input) => {
    const current = await findSessionContext(ctx.tx, ctx.actor.sessionId as string); // read as the actor (RLS)
    const wasCurrent = current?.id === input.sessionContextId;
    return ctx.asWriter('iam', async (w) => {                                          // writer_iam for writes only
      const sessionId = await revokeSessionContext(w, input.sessionContextId, ctx.actor.userId as string, wasCurrent ? 'signed_out' : 'revoked_by_user');
      if (sessionId === null) return fail(IAM_ERRORS.notFound);                       // error result → rollback
      await recordAudit(w, { action: 'logout', objectType: 'session', objectId: input.sessionContextId, correlationId: ctx.actor.correlationId, actorKind: ctx.actor.kind, actorUserId: ctx.actor.userId });
      return ok({ sessionId, wasCurrent });
    });
  },
});
```

Rules that every command follows:

- **Return `Result`, never throw for an expected outcome.** `fail({ code, category })` with a code from the module's error table (`domain/errors.ts`). Throwing means "bug" and rolls back.
- **One transaction per command** (the runner opens it, §9). An error result rolls back state, outbox rows, audit rows and the DR together (PLT-1); IAM's `iam.RequestSignIn` relies on this: a refused throttle check leaves no attempt row.
- **Parameters, never literals** (00 §12.3): `readNumbers(ctx, ['iam.otp_ttl_seconds', …])` reads `platform.get_parameter` at `ctx.now`; a missing parameter fails closed with `PLATFORM.PARAMETER_MISSING`. A new parameter is seeded by a migration (`20261008900100_iam_seed_sign_in_parameters.sql`).
- **Reads as the actor, writes as the writer.** `ctx.tx` is in the actor's base role (`anon`, `authenticated`, `app_system`); `ctx.asWriter('<own schema>', w => …)` switches to `writer_<schema>` for the writes. The kernel refuses another module's writer.
- **No external calls inside the handler** (00 §10). Anything that talks to a provider is a flow (§8).
- **Secrets and personal data stay out of commands where they can.** `RequestSignIn` takes `emailSha256` and `emailMasked`, not the address; the flow hashes with the pepper first.
- **Audit** through `ctx.recordAudit({ action, objectType, objectId, … })` (kernel `AuditEntry`; the composition root wires `@pantheons/db` `pgAuditRecorder` → `platform.record_audit`), in the same transaction. The kernel fills `correlationId`, `actorKind`, `actorUserId`, `actorJob` from `ctx.actor`; call it inside `asWriter` or as a system actor (request roles cannot name the actor). A command that records the login of the user it is signing in passes `actorKind`/`actorUserId`. Tenant-relevant staff actions pass `clientVisibility: 'visible'` (C16, `iam.grant_mirrors_to_client_audit`). IAM's commands still use their older `infra/audit.ts` wrapper; new modules use `ctx.recordAudit`.
- **SQL lives in `infra/`**, one function per statement, taking the transaction it must run in: `sqlOf(tx)` from `@pantheons/db` gives the postgres.js handle. Audit columns (`updated_at`, `updated_by`, `lock_version`) are maintained by the `set_audit_columns` trigger; do not set them.

## 3. A query

Descriptor (`packages/contracts/src/iam/descriptors.ts`, imported as `@pantheons/contracts/iam`) then implementation (`modules/iam/src/queries/list-sessions.ts`):

```ts
export const ListSessions = queryDescriptor({
  name: 'iam.ListSessions',
  input: z.object({}),
  output: z.array(z.object({ sessionContextId: z.uuid(), deviceLabel: z.string().nullable(), /* … */ isCurrent: z.boolean() })),
});

export const listSessions = defineQuery(ListSessions, {
  authorize: isSignedIn,
  handler: async (ctx) => ok(await listOwnSessions(ctx.tx, ctx.actor.sessionId as string)),
});
```

- Output is validated against the descriptor (`executeQuery`), so a query cannot leak a column the contract does not name.
- Visibility is RLS: `listOwnSessions` has no `user_id` filter because `session_contexts__select__owner` already restricts it. A revoked session's `app.uid()` is null, so the same query returns `[]` (`iam.revoked_session_reads_nothing`).
- System-only tables are never widened for a query. Add a narrow `security definer` read helper instead (`iam.sign_in_attempt_status(attempt, nonce_hash)`, `iam.recovery_codes_remaining()`), returning no hashes.
- Other modules call a query by descriptor: `ctx.query(GetPayOwed, ctx.tx, input)`. The descriptor lives in `@pantheons/contracts/<schema>` (hand-written `descriptors.ts` beside the generated `queries.ts`; the generator never overwrites it), so the module that implements a query and the modules that call it share one contract. Calling a query that no module registered returns `<MODULE>.QUERY_NOT_REGISTERED`; IAM uses that to fall back to its compiled-in sign-in email when 22 has not registered `comms.RenderAuthEmail` (`flows/auth-email.ts`).
- Pure queries are fine: `iam.GetGatedRouteContext` reads only the S-05 registry in `domain/gated-routes.ts`.

## 4. Emitting events

```ts
const created = await ctx.emit(
  IamUserCreated,                                                    // descriptor from @pantheons/contracts/iam
  { user_id: formatTypedId('usr', input.userId), signup_host: input.host, locale: input.locale }, // typed IDs in payloads
  { aggregateId: input.userId },                                     // UUID or typed ID; stored as UUID
);
if (!created.ok) return created;
```

- Emit **inside `ctx.asWriter`** (or as `app_system` in a job): `platform.append_outbox_envelope` accepts only `writer_<producer>` or `app_system`, and appends the event and its `outbox_pending` row in the command's transaction. Roll back and neither exists.
- The kernel fences the producer (`descriptor.producer` must equal the command's module) and validates the payload against the contract's zod schema before SQL runs.
- `pii` is `none` or `pseudonymous`: no emails, names or free text in payloads (00 §9.1). `iam.auth_email.sent` carries the template version and provider message id, never the code.
- `is_urgent` comes from the descriptor (`iam.user.created` is urgent, R-069).
- Idempotent jobs can use the outbox as their record: `iam.ExpireGrants` selects grants with no `iam.staff_access.expired` event yet.

## 5. Recording a Decision Record

A command that changes access, money, level, record, terms, notice, a Standard, a rate, a Ledger figure or staff permissions is `consequential` (00 §12.1):

```ts
export const GrantStaffAccess = defineCommand({
  name: 'iam.GrantStaffAccess',
  consequential: true,
  reasonFamily: 'ACCESS',                       // a seeded standing.reason_code_families row (R-112)
  // …
  handler: async (ctx, input) => {
    const dr = await ctx.recordDecision({
      action: 'ACCESS/grant', reasonCode: input.reasonCode, reasoning: input.justification,
      subject: { type: 'access_grant', id: grantId }, commitments: ['C16'],
      secondApproverUserId: input.secondApproverUserId,       // two-person roles
    });
    if (!dr.ok) return dr;
    // write state with dr.value.decisionRecordId, then emit: the event carries the DR id automatically
  },
});
```

`executeCommand` refuses to return success from a consequential command that recorded no DR (`<MODULE>.DECISION_RECORD_MISSING`). The composition root's `decisions` port is currently **unwired** and fails closed with `STANDING.KERNEL_NOT_WIRED`; 18 wires its `RecordDecision` implementation there (`apps/web/src/server/composition.ts`). None of the reference-vertical commands is consequential.

## 6. A subscriber

`modules/iam/src/subscribers.ts`:

```ts
export const onPractitionerCreated = subscribe<typeof ProfilePractitionerCreated, CommandEnvironment>(
  ProfilePractitionerCreated, 'iam.on_practitioner_created', { version: 1, ordered: false, maxAttempts: 10 },
  async (env, event) => {
    const result = await executeCommand(RecordActorKindHeld, env, { userId: String(event.payload.user_id), actorKind: 'practitioner' });
    return result.ok ? { ok: true, value: undefined } : result;
  },
);
export const subscribers = [onPractitionerCreated] as const;
```

- The handler calls the module's own command; it never writes SQL itself. The command authorises `isSystem(actor)` and is idempotent.
- `platform.deliver_event` (`modules/platform/src/infra/delivery.ts`) runs each subscriber in its own transaction as `systemActor(<consumer>)` and makes `platform.claim_consumer_receipt` the first statement, so a redelivery is a no-op (`iam.subscribers_idempotent`). A failure rolls back and `platform.RecordConsumerFailure` records it in a separate transaction.
- Consumer names are `<schema>.on_<event_snake>`.

## 7. A job

`modules/<schema>/src/jobs.ts` declares the schedule and the command with the kernel's `JobDeclaration` (`defineJob` types `input` against the command and refuses another module's command); the command authorises only its job actor:

```ts
export const ExpireGrants = defineCommand({
  name: 'iam.ExpireGrants', consequential: false,
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  authorize: (actor) => isSystem(actor, 'iam.expire_grants'),
  handler: async (ctx, input) => { /* runs as app_system: reads iam + platform, emits, audits */ },
});
export const jobs: readonly JobDeclaration[] = [            // JobDeclaration, defineJob from @pantheons/kernel
  defineJob({ jobName: 'iam.expire_grants', cron: '*/5 * * * *', kind: 'short', maxRuntimeSeconds: 60,
    isCommitmentCritical: false, environmentScope: 'all', command: ExpireGrants, input: () => ({}) }),
];
```

The door is `POST /api/jobs/<job>` (`apps/web/app/api/jobs/[...job]/route.ts`): `Authorization: Bearer <job token>` in the 36 §3 encoding (minted by `tooling/ops`, verified by `@pantheons/platform` `verifyJobToken`; `iss` picks `JOB_TOKEN_SECRET`, `CI_JOB_TOKEN_SECRET` or `BACKUP_JOB_TOKEN_SECRET`; CI and backup tokens only for their allow-lists, R-090), `x-run-id` equal to the token's run id, a `running` `platform.job_runs` row for that job, then the job's command as `systemActor(<job>)` with the run's correlation id, then `platform.FinishJobRun`. `platform.deliver_event` is the same door with body `{"event_id": "…"}`. Verified live: a `tooling/ops` token ran `iam.expire_grants` and finished the run as `succeeded`; a forged token got 401.

## 8. Flows: provider calls around transactions

A flow is the application service a Server Action or route handler calls. It owns everything that is not one transaction: hashing with the pepper, provider calls before or after a commit, and choosing which commands run. `modules/iam/src/flows/sign-in.ts`:

```ts
export async function startSignIn(rt: IamRuntime, req: RequestFacts, form: { email: string; nextPath: string | null; botToken: string | null; browserNonce: string }) {
  const parsed = emailInputSchema.safeParse(form.email);
  if (!parsed.success) return fail(IAM_ERRORS.invalidEmail);
  const email = normaliseEmail(parsed.data);
  const [emailSha256, ipSha256, browserNonceSha256] = await Promise.all([rt.hasher.hash('email', email), rt.hasher.hash('ip', req.ip ?? 'unknown'), rt.hasher.hash('nonce', form.browserNonce)]);
  const requested = await rt.command(RequestSignIn, anonymousActor(req), { host: req.host, emailSha256, emailMasked: maskEmail(email), ipSha256, browserNonceSha256, nextPath: safeNextPath(form.nextPath), botCheck: await rt.botCheck.verify(form.botToken, req.ip) });
  if (!requested.ok) return requested;                        // committed or rolled back already
  const sent = await rt.auth.requestEmailOtp(email, `${req.origin}/api/auth/confirm?attempt=${requested.value.attemptId}`); // after commit
  if (!sent.ok) return sent.failure === 'rate_limited' ? fail({ ...IAM_ERRORS.rateLimited, details: { retryAt: null } }) : err(kernelError('iam', 'dependencyUnavailable'));
  return ok({ ...requested.value, email });
}
```

- The runtime interface (`flows/runtime.ts`) lists the ports and `command`/`query` runners; the composition root supplies them, tests supply fakes (`test/unit/flows.test.ts`).
- Ports used by one module live in that module (`domain/ports.ts`, implemented in `infra/`: `SupabaseAuthPort`, `JwksTokenVerifier`, `HmacKeyedHasher`, `SupabaseAuthAdminPort`). Admin keys only in files named `auth-admin-port.*` / `storage-admin-port.*` (lint fence); the composition root's `apps/web/src/server/auth-admin-port.ts` reads `SUPABASE_AUTH_ADMIN_KEY`.
- Every request resolves its actor the same way (`flows/session.ts` `resolveActor`): verify the access token against the JWKS, then run `iam.GetActorContext` with the **provisional** actor the token names. The database decides through `app.actor_kind()`; a revoked, expired or wrong-host session comes back `signed_out`. Memberships and grants are re-read every request.

## 9. The composition root

`apps/web/src/server/composition.ts` is the only place modules meet:

```ts
export const queryRegistry = new QueryRegistry();
for (const definition of iam.queries) queryRegistry.register(definition);      // add each module's queries here
export const subscriptions = [...iam.subscribers];                              // and its subscribers
export const jobs = new Map(iam.jobs.map((j) => [j.jobName, j]));              // and its jobs

export function commandEnvironment(tx: DbTransaction, actor: ActorContext): CommandEnvironment {
  const parameters = new PgParameterReader(() => tx);
  const flags = new PgFlagsClient(() => tx, actor, getServerEnv().ENVIRONMENT);
  return { actor, tx, clock, parameters, flags, decisions,
    query: queryRegistry.caller({ actor, now: clock.now(), clock, getParameter: (k, at) => parameters.getParameter(k, at), flags }),
    emit: createEmit({ actor, clock, ids, release: release(), outbox: new PgOutboxWriter(() => tx) }) };
}
export const runCommand = (definition, actor, input) => transaction(getDb(), actor, (tx) => executeCommand(definition, commandEnvironment(tx, actor), input));
export const runQuery = (descriptor, actor, input) => withActor(getDb(), actor, async (tx) => commandEnvironment(tx, actor).query(descriptor, tx, input));
```

To add a module: append its `queries`, `subscribers` and `jobs`, and give it a `<schema>-runtime.ts` if it has ports. `errorReference(error, correlationId, pageId)` records an `ERR-` code for `internal`/`dependency` errors in its own transaction (26 §4.9); `parameterNumber(key)` renders a parameter in copy.

## 10. A Server Action

`apps/web/app/(auth)/_actions.ts` (`'use server'`). Read facts → one flow → cookies → redirect (post/redirect/get, so JS-off works):

```ts
export async function startSignInAction(form: FormData): Promise<void> {
  const req = await requestFacts();
  if (req === null) redirect('/');
  const next = safeNextPath(text(form, 'next'));
  const nonce = randomToken();
  const started = await startSignIn(iamRuntime(), req, { email: text(form, 'email'), nextPath: next, botToken: text(form, 'cf-turnstile-response') || null, browserNonce: nonce });
  if (!started.ok) redirect(`/auth?${await errorQuery(started.error, req.correlationId, 'S-01', next)}`);
  await writePendingSignIn(started.value.attemptId, nonce, started.value.email);
  redirect('/auth/check-email');
}
```

- Errors travel as `?error=<CODE>` plus non-personal details (`retry_at` as an absolute time, `ref` for `ERR-` codes); the page renders the catalogue text `errors.<CODE>`.
- Signed-in actions start with `requireActor(path)` (`src/server/actor.ts`) and pass the actor to the flow (`app/(app)/app-shell/settings/_actions.ts`).
- Values that may be shown only once (TOTP secret, recovery codes) come back as `useActionState` state from one action (`SetupWizard.tsx` + `setupAction`), never in a URL or cookie.
- Cookies (`src/server/auth-cookies.ts`) are host-only, HttpOnly, SameSite=Lax, Secure outside local; Server Components can read but not write them, so an expired access token is refreshed by `GET /api/auth/refresh?next=…`.

## 11. A page

`apps/web/app/(app)/app-shell/settings/security/page.tsx` (E-50):

```tsx
export const pageId = 'E-50';                                   // string literal (lint: pantheons/page-id-export)
export const metadata: Metadata = { title: t('E-50.header.title') };
export default async function Page({ searchParams }: { searchParams: Params }) {
  const { actor, accessToken } = await requireActor('/settings/security');   // S-05 / refresh / S-10 with next kept
  const [mfa, sessions] = await Promise.all([runQuery(GetMfaStatus, actor, {}), runQuery(ListSessions, actor, {})]);
  return (
    <AppSurfaceShell title={t('E-50.header.title')} currentHref="/settings/profile">
      {/* … every string from the catalogue; every form is <form action={serverAction}> … */}
    </AppSurfaceShell>
  );
}
```

- **Catalogue strings only**: `app/(auth)/_lib/en.json` with keys `<pageId>.<section>.<name>` and `component.<name>.<key>`; `t(key, values)` fills `{name}` placeholders. Lint the catalogue: `node packages/lexicon/bin/copy-lint.js --audience practitioner <file>` (0 findings). Never state a commitment as live; the S-01 reassurance strip is left out until A-27 marks C1/C2/C4 claimable.
- **Numbers that are parameters render from the parameter**: S-02 reads `iam.otp_ttl_seconds` through `parameterNumber`.
- **JS-off**: Server Components and plain `<form action>`; checked by the E2E (`e2e.iam.s01_works_without_js`).
- **No inline styles** (CSP `style-src` has no `unsafe-inline`): component CSS files on `@pantheons/ui` tokens (`_components/auth.css`).
- Absolute dates through `formatDate` in the actor's time zone; times that matter as "14:32 UTC", never countdowns (P5).

## 12. A route handler

Provider webhooks and token links are route handlers. `apps/web/app/api/webhooks/supabase-auth/send-email/route.ts` verifies the Standard Webhooks signature before parsing, never stores the body (it carries the OTP), renders through 22's query or the fallback template, sends through `EmailPort` (Resend; Mailpit when `ENVIRONMENT=local`), records `iam.auth_email.sent`, and answers `{}` with 200 or `{ error: { http_code, message } }`. Path decision: `/api/webhooks/supabase-auth/send-email` (10 §4.1, 36 SB-13; 36 §6 item 3 settles the conflict with 22's `/api/hooks/auth-email`). Verified live against the dev server: signed request → 200, email in Mailpit, event in the outbox.

## 13. Integration tests (real Postgres)

`@pantheons/testing/db` gives `createDbHarness({ name: '<schema>', queries })` → `withRollback(async (h) => …)` (each module binds it in `test/integration/harness.ts`, as IAM does in four lines): one transaction per test, **always rolled back**, so the shared stack is never changed. Inside, `h.command(def, actor, input)` runs each command in a savepoint with the actor's claims and base role set exactly as `withActor` does, a real CommandEnvironment (outbox through `platform.append_outbox_envelope`, parameters through `platform.get_parameter`), and rolls the savepoint back on an error result. `h.query`, `h.sql(role, text, params)` (fixtures as `writer_<schema>`, assertions as `app_system`), `h.sqlAs(actor, text)` (RLS assertions with the actor's claims) and `h.environment(actor)` (subscribers) complete it. Actor helpers: `dbActors.{anonymous,practitioner,labMember,staff,system}` (staff default to `aal2`), `fixtureIds()`, `hex64(seed)`. Audit rows go through `platform.record_audit`; Decision Records fail closed unless the test passes `decisions`.

```ts
test('iam.revoked_session_reads_nothing (app side): …', async () => {
  await withRollback(async (h) => {
    const { ids } = await completeFirstSignIn(h);
    const actor = { kind: 'practitioner', userId: ids.userId, sessionId: ids.sessionId, correlationId: ids.correlationId, locale: 'en', timeZone: 'UTC' } as const;
    const before = await h.query(GetActorContext, actor, { host: 'app', userId: ids.userId, sessionId: ids.sessionId });
    await h.command(RevokeSession, actor, { sessionContextId: before.value.sessionContextId });
    expect((await h.query(GetActorContext, actor, { … })).value.status).toBe('signed_out');
    expect(await h.sql('authenticated', 'select 1 from iam.users')).toHaveLength(0);
  });
});
```

Run under the database lock so a reset by another agent cannot cut a run in half: `pantheons-db-lock` (bin of `@pantheons/testing`) holds `/tmp/supabase-db.lock`, defaults `DATABASE_URL` to the local stack and is re-entrant (`PANTHEONS_DB_LOCK=held`):
`pnpm --filter @pantheons/iam exec pantheons-db-lock vitest run --config vitest.int.config.js` (a module's `test:int` script can be `pantheons-db-lock vitest run --config vitest.int.config.js`). The older form `flock /tmp/supabase-db.lock pnpm --filter @pantheons/iam test:int` still works; do not nest it around `pantheons-db-lock` without `PANTHEONS_DB_LOCK=held`.
Test titles start with the document's test ID (ADR-0027); `(app side)` marks the app half of a control whose database half is pgTAP. Module tests import `src/registry.ts`, never `src/index.ts` (`server-only` throws outside the React server build) and never another module's package; the harness therefore assembles the environment with SQL.

## 14. Unit and property tests

- `test/unit/*.test.ts`: domain functions with literals (`domain.test.ts`) and flows with fake ports (`flows.test.ts`: the same provider calls for a known and an unknown address; the command never receives the raw email or IP; the hook refuses an unsigned body and never records the code).
- `test/property/*.prop.test.ts` (fast-check, 100 runs on PRs, `FC_NUM_RUNS` weekly): invariants of pure rules, e.g. `iam.throttle_never_allows_more_than_limit_per_window`, `iam.next_path_never_leaves_the_origin`, `iam.idle_expiry_never_after_absolute_expiry`.
- Inject time and randomness (`Clock`, `RandomSource`); `pantheons/no-clock-in-domain` rejects `Date.now()` in `domain/`.

## 15. pgTAP tests and migrations

- Migrations are drafts in `supabase/drafts/<agent>/` and tests in `supabase/drafts/<agent>/tests/`; both are copied into `supabase/migrations` and `supabase/tests/database/<schema>/` only inside the locked run (`flock /tmp/supabase-db.lock …`: copy, `supabase db reset`, `supabase test db`, remove the copies if anything fails), then committed together.
- Names: `YYYYMMDDHHMMSS_<schema>_<description>.sql`; header `-- module:`, `-- class:`, `-- forward-fix:`; end with `select platform.apply_schema_ownership('<schema>')`; `security definer` functions pin `set search_path = ''`, `revoke all … from public` and grant exactly the roles that need them.
- A read helper over a system-only table is a `security definer` function owned by the schema owner, with a named `<table>__select__helper` policy for the owner role (forced RLS applies to owners), as in `20261008900300_iam_sign_in_read_helpers.sql`.
- Test file shape (`supabase/tests/database/iam/sign_in_read_helpers.test.sql`): `begin; select plan(n);` fixtures through `tests.*` helpers, `tests.act_as_*` role switches, assertions whose description starts with the test ID, `select * from finish(); rollback;`.

## 16. E2E and screenshots

`modules/iam/test/e2e/auth.e2e.mjs` (Playwright, Chromium at `/opt/pw-browsers`) runs against `next dev` and the local stack: sign up by email (the link is read from Mailpit's API; local Supabase's default template carries the link, not the code, so the code-entry path uses the admin `generate_link` code), land on E-15, a link opened in another browser does not sign in, TOTP setup with ten recovery codes, sign out, sign in by code with a TOTP challenge, S-01 without JavaScript, a staff persona forced through TOTP to A-29. It writes `docs/screenshots/auth/*-desktop.png` (1440×900) and `*-mobile.png` (390×844). Run it while holding the database lock.

## 17. Checklist for a module build

1. Commands, queries, subscribers and jobs as above; registry.ts and index.ts updated; the composition root registers them.
2. Every N value is a parameter (seed it in a migration if missing).
3. Every page: `pageId` literal, catalogue strings (copy-lint 0 findings), JS-off forms, shell route under the right shell segment, screenshots desktop and mobile.
4. Tests carry document test IDs: unit + property for domain, integration for commands against Postgres in rolled-back transactions, pgTAP for tables and SQL functions.
5. `pnpm --filter @pantheons/<schema> typecheck lint test:unit` and `test:int` green; the locked pgTAP run green.
6. Report every contract, manifest or package change you needed but did not own.

## 18. Gaps the reference vertical found (owners to act)

| Gap | Effect today | Owner |
|---|---|---|
| ~~`ActorContext`/`actorClaims` carry no `aal` claim~~ **Closed:** `ActorContext.aal` (from `iam.session_contexts` via `GetActorContext`, set by `resolveActor`) is placed in `request.jwt.claims.aal`, which `app.aal()` reads | `app.staff_can` can now pass in app code for aal2 staff sessions | kernel, db |
| ~~CommandContext has no `recordAudit`~~ **Closed:** `ctx.recordAudit(entry)` backed by `@pantheons/db` `pgAuditRecorder` (`CommandEnvironment.audit`) | IAM still calls its own `infra/audit.ts`; switching is optional | kernel |
| ~~`@pantheons/contracts/<schema>` has names only~~ **Closed for IAM and `comms.RenderAuthEmail`:** hand-written `src/<schema>/descriptors.ts` beside the generated names | Other modules add theirs the same way (the generator never overwrites `descriptors.ts` or `index.ts`) | contracts |
| ~~`@pantheons/adapters` does not typecheck under the DOM lib~~ **Closed:** `typecheck` also runs `tsconfig.domcheck.json` | The web app imports `systemClock`, `webCryptoIds`, `ResendEmailPort` from `@pantheons/adapters` | adapters |
| ~~No standard `JobDeclaration` type in the kernel~~ **Closed:** `JobDeclaration` and `defineJob` in `@pantheons/kernel` | IAM's local copy is structurally identical; new modules use the kernel's | kernel |
| ~~`@pantheons/testing` has no DB harness~~ **Closed:** `@pantheons/testing/db` (`createDbHarness`, `dbActors`, `pantheons-db-lock`) | IAM's integration tests use it | testing |
| DecisionRecorder not wired | Consequential commands fail closed (`STANDING.KERNEL_NOT_WIRED`) | 18 + composition root |
| Ordering guard and `MarkConsumerDead` not in `deliverEvent` | Unordered delivery with receipts and failure counts only | 26 |

## 19. The seeder (`tooling/seed`)

`pnpm seed --profile=slice` builds a fixture world by calling **real module commands** through a composition root
of its own, so every Decision Record, outbox event, work-log second and pay line in a seeded world is produced by
the code production runs (`33` §3.5, `90` §7.2). Raw SQL appears only for rows no Pantheons command owns.

```
tooling/seed/src/
  composition.ts    the seeder's composition root: one QueryRegistry over every module's `queries`, the real
                    `standing.createDecisionRecorder`, `PgOutboxWriter`, `PgParameterReader`, `PgFlagsClient`,
                    `pgAuditRecorder`; `command()` / `query()` mirror `runCommand` / `runQuery`; `lookup(name)`
                    finds a command by `<module>.<Name>` (pay and quality export only their `commands` array);
                    `drainOutbox()` is the relay
  determinism.ts    `SeededPrng` (xoshiro128**), `SeedClock` (fixed start, ticks on every read), `seedIds`
  personas.ts       `auth.users` + the real `iam.CompleteSignIn`; staff members and grants
  steps.ts          the step runner: each step passes or fails with the command and its error code
  profiles/slice.ts the 22-step slice world
```

Four rules the seeder keeps, and the reason for each:

| Rule | Why |
|---|---|
| Through commands | A fixture written with `insert` proves nothing: the point of the slice is that the hand-offs, DRs and clocks happen. `ctx.expect(...)` unwraps a `Result` and fails the step with the module's own error code, so a broken hand-off is reported, never papered over |
| No `SET ROLE` | `pantheons/no-set-role-outside-db` (`30` §4.5, ADR-0016): only `@pantheons/db`'s `withActor`/`asWriter` may assume an identity. `rt.sql(...)` runs as the seeder's own login role for rows no command owns and for read-back assertions; `rt.sqlAs(actor, ...)` goes through `withActor` when something must be read as a real actor |
| The relay is real | `platform.deliver_event` is a queue-driven job in production. `drainOutbox()` loads each undelivered `platform.outbox_events` row and runs the real `deliverEvent` with the real subscriber registrations, recording failures through `platform.RecordConsumerFailure` exactly as the jobs route does. A consumer failure is reported as a step failure, with the consumer and its error code |
| Everything synthetic | Names are "Sample …", addresses are `canary-<key>@example.test`, direct-identifier fields carry the `CANARY-` prefix the X10 scans look for (`33` §3.5) |

**Run it** (local stack up, under the shared database lock, because a seeded world wants a fresh database):

```sh
flock /tmp/supabase-db.lock sh -c 'pnpm exec supabase db reset && pnpm seed --profile=slice'
```

`--seed=<string>` picks the PRNG seed, `--at=<instant>` pins the clock, `--out=<path>` moves the world file
(default `tooling/seed/.out/slice.json`: every seeded id, every persona's e-mail, and the outcome of every step,
which is what capture scripts and `e2e.slice_listing_to_statement` read).

Two things the seeder must know about the environment, both worth keeping in mind elsewhere:

- **`auth.users` token columns are `''`, never NULL.** GoTrue scans `confirmation_token`, `recovery_token`,
  `email_change`, `email_change_token_new`, `email_change_token_current`, `phone_change`, `phone_change_token` and
  `reauthentication_token` into Go strings; one NULL makes every `/auth/v1/admin/users/*` and token call answer
  `500 Database error loading user` ("converting NULL to string is unsupported"), so a seeded persona cannot sign
  in at all. Anything that writes `auth.users` directly writes the empty string.
- **The clock cannot start in the past.** Parameters seeded by migrations record `effective_from = now()`, so a
  clock fixed earlier than the migration run resolves no parameter at all (`PLATFORM.PARAMETER_MISSING`). The
  default start instant is therefore the next whole minute of wall-clock time; `--at` pins it for a reproducible
  run. Seeding parameters with a fixed historical `effective_from` would let the default become a constant.
