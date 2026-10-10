/**
 * Release-sync bootstrap, run before any profile's fixtures.
 *
 * These are NOT fixtures. They are the reference catalogues that modules declare in code and mirror into the
 * database through the two-phase release sync (ADR-0032, `35` R-143): in production `platform.release_preflight`
 * validates them before the traffic switch and `platform.release_sync` applies them after it. On a fresh database
 * nothing has run that sync, so the tables are empty — and an empty catalogue is not a quiet degradation:
 *
 *   * `comms.templates` empty means EVERY notification type has a catalogue row and no words to render, so not a
 *     single message of any kind can be sent to anyone. 22's own deploy check `comms.catalogue_complete` is meant
 *     to fail the deploy for exactly this (an active type with no published template), which is the architecture
 *     telling us a database in this state is not deployable.
 *   * `support.contact_routes` empty means E-53's topic picker, L-25's categories and the A-31 desk have no routes
 *     to offer and no SLA clock to start.
 *
 * Each step calls the module's real sync command as the job's own system actor, so the rows are produced by the
 * code production runs. In particular `comms.SyncCatalogue` installs each template's version 1 through the same
 * path A-30 uses: authored by the release, linted by the real A-30 lint rules with the result and rule version
 * recorded, content hash frozen exactly as `SubmitTemplateVersion` freezes it, and left `in_review`. It publishes
 * nothing — a comms editor (Legal for rights templates) still publishes in A-30, and the database enforces that
 * with `ck_template_versions__second_person` (`published_by <> created_by`). Seeding must not be a back door
 * around the lint gate or the two-person rule, and this is not one.
 *
 * `platform.ReleaseSync` itself is not implemented yet (26 owns it). When it is, these steps become one call to
 * it, and the other release-driven catalogues (15's brief types, 20's metric consumers, 23's content registry)
 * come along with them instead of being seeded one at a time.
 */
import type { SeedRuntime } from '../composition';
import type { Step, StepContext } from '../steps';

export function bootstrapSteps(rt: SeedRuntime): readonly Step[] {
  const run = async (ctx: StepContext, job: `${'comms' | 'support'}.${string}`, command: string, input: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const actor = rt.systemActor(job, rt.newId());
    const result = await rt.command(rt.lookup(command) as never, actor, input as never);
    return ctx.expect(command, result as never) as Record<string, unknown>;
  };

  return [
    {
      id: 'bootstrap-comms-catalogue',
      title: 'Release sync: notification types and their release-authored templates (22 §2.2, 35 R-143)',
      run: async (ctx) => {
        const out = await run(ctx, 'comms.sync_catalogue', 'comms.SyncCatalogue', { apply: true });
        ctx.note(`notification types upserted ${String(out['upserted'])}, retired ${String(out['retired'])}`);
        ctx.note(`templates installed ${String(out['templatesInstalled'])}, submitted for review ${String(out['templatesSubmitted'])}`);
        // The gaps are the honest state, not a failure: every type now has a template version waiting for the
        // two-person publish in A-30, and until someone publishes it the type cannot send. Saying so here is the
        // point — a silent zero would read as "ready".
        const gaps = (out['gaps'] ?? []) as readonly unknown[];
        ctx.note(`${gaps.length} type/channel pairs still have no PUBLISHED version: they are installed and in review, and A-30 publishes them`);
      },
    },
    {
      id: 'bootstrap-support-routes',
      title: 'Release sync: support contact routes (24 §3.6, 35 R-143)',
      run: async (ctx) => {
        const out = await run(ctx, 'support.sync_contact_routes', 'support.SyncContactRoutes', {});
        ctx.note(`contact routes upserted ${String(out['upserted'])}, retired ${String(out['retired'])}`);
      },
    },
  ];
}
