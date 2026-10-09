/**
 * Scheduled maintenance commands (15 §7): queue counts, the nightly Work log reconcile (I6), purging expired drafts,
 * rebuilding eligibility, problem-report acknowledgement SLAs and the estimate-accuracy alert. Each runs as its job's
 * system actor. Findings are returned to the job runner, which records them on the run (26 `platform.job_runs`)
 * and raises the alert; the ops queues read the live state through Work's queries.
 */
import { addSeconds, defineCommand, ok, type DbTransaction, type Instant } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { foldEvents } from '../domain/work-log';
import { addBusinessHours } from '../domain/time-corrections';
import { engagementsWithItems, refreshQueueCounts } from '../infra/catalogue';
import { readNumbers } from '../infra/parameters';
import { atReq, SESSION_COLUMNS, toSession, type RawRow } from '../infra/rows';
import { sessionEvents } from '../infra/sessions';
import { callUpstream, StaffingGetPlacement } from '../infra/upstream';
import { isSystemActor } from './_shared';

export interface Mismatch {
  readonly sessionId: string;
  readonly field: string;
  readonly stored: number;
  readonly folded: number;
}

/** I6: stored totals against the fold of the events, for sessions active in a window. */
export async function reconcileSessions(tx: DbTransaction, from: Instant, to: Instant, limit: number): Promise<{ checked: number; mismatches: Mismatch[] }> {
  const sql = sqlOf(tx);
  const rows = await sql<RawRow[]>`
    select ${sql.unsafe(SESSION_COLUMNS)} from work.work_sessions s
     where s.opened_at < ${to} and (s.closed_at is null or s.closed_at >= ${from}) order by s.opened_at limit ${limit}`;
  const mismatches: Mismatch[] = [];
  for (const s of rows.map(toSession)) {
    const f = foldEvents(await sessionEvents(tx, s.id));
    const pairs: [string, number, number][] = [
      ['logged_seconds', s.loggedSeconds, f.loggedSeconds],
      ['added_seconds', s.addedSeconds, f.addedSeconds],
      ['outage_credit_seconds', s.outageCreditSeconds, f.outageCreditSeconds],
    ];
    for (const [field, stored, folded] of pairs) if (stored !== folded) mismatches.push({ sessionId: s.id, field, stored, folded });
  }
  return { checked: rows.length, mismatches };
}

export const RefreshBriefQueueCounts = defineCommand({
  name: 'work.RefreshBriefQueueCounts',
  input: z.object({ engagementId: z.uuid().nullable().default(null), limit: z.number().int().min(1).max(5000).default(1000) }),
  output: z.object({ engagements: z.number().int().nonnegative() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      const ids = input.engagementId ? [input.engagementId] : await engagementsWithItems(w, input.limit);
      for (const id of ids) await refreshQueueCounts(w, id, ctx.now);
      return ok({ engagements: ids.length });
    }),
});

/** `work.reconcile_work_log` (15 2 * * *): any mismatch is an ops alert and blocks 17's pay-run approval (AP11). */
export const ReconcileWorkLog = defineCommand({
  name: 'work.ReconcileWorkLog',
  input: z.object({ days: z.number().int().min(1).max(31).default(2), limit: z.number().int().min(1).max(20000).default(5000) }),
  output: z.object({ checked: z.number().int().nonnegative(), mismatches: z.number().int().nonnegative() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const r = await reconcileSessions(ctx.tx, addSeconds(ctx.now, -input.days * 86_400), ctx.now, input.limit);
    return ok({ checked: r.checked, mismatches: r.mismatches.length });
  },
});

/** `work.purge_expired_drafts` (30 3 * * *): drafts of returned briefs past their retention, and orphan answers. */
export const PurgeExpiredDrafts = defineCommand({
  name: 'work.PurgeExpiredDrafts',
  input: z.object({}),
  output: z.object({ drafts: z.number().int().nonnegative() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx) =>
    ctx.asWriter('work', async (w) => {
      const sql = sqlOf(w);
      const expired = await sql<{ brief_id: string }[]>`select brief_id from work.brief_drafts where expires_at is not null and expires_at < ${ctx.now}`;
      for (const d of expired) {
        await sql`delete from work.brief_draft_answers where brief_id = ${d.brief_id}`;
        await sql`delete from work.brief_drafts where brief_id = ${d.brief_id}`;
      }
      if (expired.length > 0) await ctx.recordAudit({ action: 'delete', objectType: 'brief_draft', objectId: null, details: { count: expired.length } });
      return ok({ drafts: expired.length });
    }),
});

/**
 * `work.rebuild_eligibility` (0 4 * * 0): each active row is confirmed against 14's placement query; a row 14 cannot
 * confirm is left as it is and counted (reservations fall back to the owners' queries anyway, §4.1 step 2).
 */
export const RebuildEligibility = defineCommand({
  name: 'work.RebuildEligibility',
  input: z.object({ limit: z.number().int().min(1).max(20000).default(5000) }),
  output: z.object({ confirmed: z.number().int().nonnegative(), ended: z.number().int().nonnegative(), unconfirmed: z.number().int().nonnegative() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      const sql = sqlOf(w);
      const rows = await sql<{ id: string; placement_id: string | null }[]>`select id, placement_id from work.work_eligibility where placement_status = 'active' limit ${input.limit}`;
      let confirmed = 0;
      let ended = 0;
      let unconfirmed = 0;
      for (const r of rows) {
        if (!r.placement_id) continue;
        const p = await callUpstream(ctx.query, w, StaffingGetPlacement, { placementId: r.placement_id });
        if (!p.ok) unconfirmed += 1;
        else if (p.value.status === 'active') {
          confirmed += 1;
          await sql`update work.work_eligibility set ready_at = coalesce(ready_at, ${p.value.readyAt}::timestamptz), updated_at = now() where id = ${r.id}`;
        } else {
          ended += 1;
          await sql`update work.work_eligibility set placement_status = 'ended', updated_at = now() where id = ${r.id}`;
        }
      }
      return ok({ confirmed, ended, unconfirmed });
    }),
});

/** SLA-PROBLEM-ACK (`work.problem_report_ack_business_hours`): at-risk and breached reports, never silenced (AP13). */
export const ExpireProblemReportSlas = defineCommand({
  name: 'work.ExpireProblemReportSlas',
  input: z.object({}),
  output: z.object({ breached: z.number().int().nonnegative(), atRisk: z.number().int().nonnegative() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx) => {
    const p = await readNumbers(ctx, ['work.problem_report_ack_business_hours']);
    if (!p.ok) return p;
    const rows = await sqlOf(ctx.tx)<{ id: string; created_at: Date }[]>`select id, created_at from work.problem_reports where status = 'sent'`;
    let breached = 0;
    let atRisk = 0;
    for (const r of rows) {
      const due = addBusinessHours(atReq(r.created_at), p.value['work.problem_report_ack_business_hours']);
      if (due < ctx.now) breached += 1;
      else if (addBusinessHours(atReq(r.created_at), Math.max(0, p.value['work.problem_report_ack_business_hours'] - 1)) < ctx.now) atRisk += 1;
    }
    return ok({ breached, atRisk });
  },
});

/**
 * `work.estimate_accuracy_alert` (0 6 * * *, W-01): brief types whose actual ÷ estimate upper bound exceeds 1.3 over at
 * least 50 submissions prompt a re-estimate. [decided in build] `work.estimate_alert_ratio` has no integer parameter
 * type and is not seeded (20261008501200), so the ratio and minimum count are inputs of the job run; the defaults are
 * 15 §10.3's.
 */
export const EstimateAccuracyAlert = defineCommand({
  name: 'work.EstimateAccuracyAlert',
  input: z.object({ ratioBps: z.number().int().min(10_000).default(13_000), minSubmissions: z.number().int().min(1).default(50) }),
  output: z.object({ alerts: z.array(z.object({ configVersionId: z.uuid(), n: z.number().int(), ratioBps: z.number().int() })) }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const rows = await sqlOf(ctx.tx)<{ config_id: string; n: number; ratio_bps: number }[]>`
      select b.brief_config_version_id as config_id, count(*)::int as n,
             round(avg((w.logged_seconds + w.added_seconds + w.outage_credit_seconds)::numeric / nullif(b.estimate_max_seconds, 0)) * 10000)::int as ratio_bps
        from work.work_sessions w join work.briefs b on b.id = w.brief_id
       where w.status = 'closed' and w.close_reason = 'submitted'
       group by b.brief_config_version_id having count(*) >= ${input.minSubmissions}`;
    const alerts = rows.filter((r) => Number(r.ratio_bps) > input.ratioBps).map((r) => ({ configVersionId: r.config_id, n: Number(r.n), ratioBps: Number(r.ratio_bps) }));
    return ok({ alerts });
  },
});
