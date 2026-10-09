/**
 * Scheduled maintenance commands of 22 §7: deferral sweep, reply-route expiry, the rights-delivery watch, nightly
 * lint drift and the catalogue sync. Each authorises only its own job actor.
 */
import { CATALOGUE_ROWS, CATALOGUE_VERSION } from '../domain/catalogue';
import { defineCommand, ok } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { lintTemplate, LINT_RULE_VERSION } from '../domain/lint';
import { KNOWN_ROUTES } from '../domain/routes';
import { STATIC_SUPPORT_ADDRESS } from '../domain/inbound';
import { releaseTemplatesFor } from '../domain/release-templates';
import { catalogueGaps, typeById, typeByKey, upsertCatalogue } from '../infra/catalogue-repo';
import { ensureStaticSupportRoute, installReleaseTemplate } from '../infra/templates-repo';
import { expireReplyRoutes } from '../infra/inbound-repo';
import { undeliveredRightsEmails } from '../infra/messages-repo';
import { readNumber } from '../infra/parameters';
import { isCommsSystem } from './authorize';

export const SWEEP_DEFERRED_JOB = 'comms.sweep_deferred';
export const SweepDeferred = defineCommand({
  name: 'comms.SweepDeferred',
  input: z.object({ batchSize: z.number().int().min(1).max(1000).default(500) }),
  output: z.object({ requeued: z.number().int() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor, SWEEP_DEFERRED_JOB),
  handler: async (ctx, input) =>
    ctx.asWriter('comms', async (w) => {
      // Digest deferrals are collected by comms.send_digests, not requeued (22 §3.2 deferred → digested).
      const r = await sqlOf(w)`
        update comms.messages set status = 'queued', status_reason = null
         where id in (select id from comms.messages where status = 'deferred' and status_reason <> 'digest' and scheduled_for <= now()
                       order by scheduled_for limit ${input.batchSize} for update skip locked)`;
      // A worker that died between claim and RecordSendResults leaves `sending` rows; after 15 minutes they go back to
      // the queue and are resent with the same idempotency key (Resend keeps keys 24 h, so no duplicate email). The
      // reserved budget slot is not released [decided in build: over-counting by one is the conservative side].
      const stale = await sqlOf(w)`
        update comms.messages set status = 'queued', status_reason = 'stale_sending'
         where id in (select id from comms.messages where status = 'sending' and updated_at < now() - interval '15 minutes'
                       order by updated_at limit ${input.batchSize} for update skip locked)`;
      return ok({ requeued: r.count + stale.count });
    }),
});

export const EXPIRE_REPLY_ROUTES_JOB = 'comms.expire_reply_routes';
export const ExpireReplyRoutes = defineCommand({
  name: 'comms.ExpireReplyRoutes',
  input: z.object({}),
  output: z.object({ expired: z.number().int() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor, EXPIRE_REPLY_ROUTES_JOB),
  handler: async (ctx) => ctx.asWriter('comms', async (w) => ok({ expired: await expireReplyRoutes(w) })),
});

export const RIGHTS_DELIVERY_WATCH_JOB = 'comms.rights_delivery_watch';
/** COM-2 backstop: rights emails not sent within `comms.rights_email_alert_minutes` are listed for a P1 alert. */
export const WatchRightsDelivery = defineCommand({
  name: 'comms.WatchRightsDelivery',
  input: z.object({}),
  output: z.object({ late: z.number().int(), refs: z.array(z.string()) }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor, RIGHTS_DELIVERY_WATCH_JOB),
  handler: async (ctx) => {
    const minutes = await readNumber(ctx, 'comms.rights_email_alert_minutes');
    if (!minutes.ok) return minutes;
    const late = await undeliveredRightsEmails(ctx.tx, new Date(Date.parse(ctx.now) - minutes.value * 60_000).toISOString());
    for (const m of late) await ctx.recordAudit({ action: 'view', objectType: 'message', objectId: m.id, objectRef: m.ref, details: { rights_email_late: true, type_key: m.typeKey } });
    return ok({ late: late.length, refs: late.map((m) => m.ref) });
  },
});

export const LINT_DRIFT_JOB = 'comms.lint_drift';
/** Re-lints published versions with the current rules; drifted versions are reported to A-30 (22 §7). */
export const CheckLintDrift = defineCommand({
  name: 'comms.CheckLintDrift',
  input: z.object({}),
  output: z.object({ checked: z.number().int(), drifted: z.array(z.object({ templateVersionId: z.uuid(), status: z.string() })) }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor, LINT_DRIFT_JOB),
  handler: async (ctx) => {
    const rows = await sqlOf(ctx.tx)<{ id: string; typeId: string; channel: 'email' | 'in_app' | 'sms' | 'push'; subject: string | null; preheader: string | null; headline: string | null; body: string; facts: { label: string; variable: string }[]; ctaLabel: string | null; ctaRoute: string | null; declared: Record<string, string>; gates: string[]; status: string; ruleVersion: number }[]>`
      select v.id, t.notification_type_id as "typeId", t.channel, v.subject, v.preheader, v.headline, v.body_source as body, v.facts_spec as facts,
             v.cta_label as "ctaLabel", v.cta_route as "ctaRoute", v.declared_variables as declared, v.copy_gate_keys as gates, v.lint_status as status,
             v.lint_rule_version as "ruleVersion"
        from comms.template_versions v join comms.templates t on t.id = v.template_id where v.status = 'published'`;
    const drifted: { templateVersionId: string; status: string }[] = [];
    for (const r of rows) {
      const type = await typeById(ctx.tx, r.typeId);
      if (!type) continue;
      const result = lintTemplate({ channel: r.channel, subject: r.subject, preheader: r.preheader, headline: r.headline, body: r.body, factsSpec: r.facts, ctaLabel: r.ctaLabel, ctaRoute: r.ctaRoute, declaredVariables: r.declared, copyGateKeys: r.gates }, { type, knownRoutes: KNOWN_ROUTES });
      if (result.status !== r.status || r.ruleVersion !== LINT_RULE_VERSION) drifted.push({ templateVersionId: r.id, status: result.status });
    }
    return ok({ checked: rows.length, drifted });
  },
});

export const SYNC_CATALOGUE_JOB = 'comms.sync_catalogue';
/** Two-phase release sync, apply step (35 R-143); the preflight half is comms.catalogue_complete (gaps). */
export const SyncCatalogue = defineCommand({
  name: 'comms.SyncCatalogue',
  input: z.object({ apply: z.boolean().default(true) }),
  output: z.object({ upserted: z.number().int(), retired: z.number().int(), templatesInstalled: z.number().int(), templatesSubmitted: z.number().int(), gaps: z.array(z.object({ typeKey: z.string(), channel: z.string(), gap: z.string() })) }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor, SYNC_CATALOGUE_JOB),
  handler: async (ctx, input) => {
    if (!input.apply) return ok({ upserted: 0, retired: 0, templatesInstalled: 0, templatesSubmitted: 0, gaps: await catalogueGaps(ctx.tx) });
    const applied = await ctx.asWriter('comms', async (w) => {
      const r = await upsertCatalogue(w, CATALOGUE_ROWS, CATALOGUE_VERSION);
      let installed = 0;
      let submitted = 0;
      // Release-authored first versions (22 §2.2): templates live in code like the catalogue and are mirrored here.
      for (const t of CATALOGUE_ROWS) {
        const row = await typeByKey(w, t.key);
        if (row === null) continue;
        for (const rt of await releaseTemplatesFor(t)) {
          const outcome = await installReleaseTemplate(w, row.id, rt);
          if (outcome !== 'exists') installed += 1;
          if (outcome === 'submitted') submitted += 1;
        }
      }
      // Spam score is 2 for a DMARC fail plus 1 each for SPF and DKIM; threshold 1 rejects DMARC failures and double
      // fails [decided in build: Resend's Receiving API reports authentication results, not a spam score].
      await ensureStaticSupportRoute(w, STATIC_SUPPORT_ADDRESS, 1);
      return { ...r, templatesInstalled: installed, templatesSubmitted: submitted };
    });
    return ok({ ...applied, gaps: await catalogueGaps(ctx.tx) });
  },
});
