/**
 * `platform.DeployGuard` (26 §4.4 item 10, §5.1 "DeployGuard *(added, query endpoint)*", §7 `platform.deploy_guard`
 * "CI token, query"; 33 §5.4, §11.2; ADR-0032 item 3). The read behind `GET /api/jobs/platform.deploy_guard`, which
 * `deploy-production.yml`'s `gate` job calls before anything touches production.
 *
 * This file only GATHERS facts; `domain/deploy-guard.ts` decides which are blocking windows. Two facts belong to
 * other modules and are read through their own queries, never across schemas (00 §2, §4):
 *
 *   - pay runs and the pay calendar: 17's `pay.ListPayRuns` (`schedule.upcoming` carries the pay dates with no run
 *     row yet) and `pay.GetPayRun` per run being prepared, because `ListPayRuns`'s run summary does not carry
 *     `send_not_before_at` and 33 §5.4 states the window in terms of it;
 *   - the Ledger freeze and publication day: 20's `ledger.GetFreezePanel` and `ledger.ListPublications`.
 *
 * Maintenance windows and incidents are 26's own tables, so they are read here as every other 26 query reads them.
 * A failed owner query becomes an `unavailable` **blocking** window rather than silence: 33 §5.4 lets the deploy go
 * only when no window blocks, so a guard that cannot see a freeze must never answer "clear".
 *
 * Read-only by construction: a `QueryContext` has no `asWriter`, so the GET door (`apps/web/app/api/jobs`) runs
 * this without a `platform.job_runs` row and writes nothing — not even an audit row (26 §4.6 audits writes).
 */
import { DeployGuard } from '@pantheons/contracts/platform';
import { GetPayRun, ListPayRuns } from '@pantheons/contracts/pay';
import { GetFreezePanel, ListPublications } from '@pantheons/contracts/ledger';
import { defineQuery, isSystem, ok, type Instant, type QueryContext } from '@pantheons/kernel';
import {
  deployGuardWindows,
  UNREADABLE,
  type DeployGuardFacts,
  type IncidentFact,
  type LedgerFreezeFact,
  type MaintenanceFact,
  type PayCycleFact,
  type PayRunFact,
  type PublicationFact,
  type Unreadable,
} from '../domain/deploy-guard';
import { activeWindows, publicIncidents, upcomingWindows } from '../infra/status';

/** 50 is well past the two or three runs that are ever open at once, and bounds the per-run `GetPayRun` reads. */
const PAY_RUN_LIMIT = 50;
/** Statuses 33 §5.4 measures against `send_not_before_at`; only these need the extra `pay.GetPayRun` read. */
const BEING_PREPARED: ReadonlySet<string> = new Set(['draft', 'ready', 'late']);

/** An operational parameter as a number, or `'unavailable'` when it has no version the guard can resolve. */
async function hours(ctx: QueryContext, key: string): Promise<number | Unreadable> {
  const resolved = await ctx.getParameter<unknown>(key, ctx.now);
  if (!resolved.ok) return UNREADABLE;
  const value = resolved.value.value;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : UNREADABLE;
}

interface PayFacts {
  readonly payRuns: readonly PayRunFact[] | Unreadable;
  readonly payCycles: readonly PayCycleFact[] | Unreadable;
}

async function payFacts(ctx: QueryContext): Promise<PayFacts> {
  const listed = await ctx.query(ListPayRuns, ctx.tx, { limit: PAY_RUN_LIMIT });
  if (!listed.ok) return { payRuns: UNREADABLE, payCycles: UNREADABLE };
  const runs: PayRunFact[] = [];
  for (const run of listed.value.runs) {
    // `send_not_before_at` is only on `pay.GetPayRun`, and only the runs being prepared are measured against it.
    let sendNotBeforeAt: Instant | null = null;
    if (BEING_PREPARED.has(run.status)) {
      const detail = await ctx.query(GetPayRun, ctx.tx, { payRunId: run.payRunId });
      sendNotBeforeAt = detail.ok ? ((detail.value.run.sendNotBeforeAt ?? null) as Instant | null) : null;
    }
    runs.push({ payRunId: run.payRunId, status: run.status, scheduledPayOn: String(run.scheduledPayOn), sendNotBeforeAt });
  }
  const cycles: PayCycleFact[] = listed.value.schedule.upcoming.map((c) => ({
    scheduledPayOn: String(c.scheduledPayOn),
    sendNotBeforeAt: c.sendNotBeforeAt as Instant,
  }));
  return { payRuns: runs, payCycles: cycles };
}

async function freezeFact(ctx: QueryContext): Promise<LedgerFreezeFact | null | Unreadable> {
  const panel = await ctx.query(GetFreezePanel, ctx.tx, {});
  if (!panel.ok) return UNREADABLE;
  const freeze = panel.value;
  return freeze === null ? null : { quarter: freeze.quarter, status: freeze.status, dueOn: String(freeze.dueOn) };
}

async function publicationFacts(ctx: QueryContext): Promise<readonly PublicationFact[] | Unreadable> {
  const published = await ctx.query(ListPublications, ctx.tx, {});
  if (!published.ok) return UNREADABLE;
  return published.value.map((p) => ({ quarter: p.quarter, status: p.status, publishedAt: p.publishedAt ?? null }));
}

const maintenanceFact = (w: { windowId: string; title: string; status: string; startsAt: Instant; expectedEndAt: Instant }): MaintenanceFact => ({
  windowId: w.windowId,
  title: w.title,
  status: w.status,
  startsAt: w.startsAt,
  expectedEndAt: w.expectedEndAt,
});

export const deployGuard = defineQuery(DeployGuard, {
  // 26 §5.1 names one actor for this endpoint: the CI token minted for `platform.deploy_guard` (35 R-090).
  authorize: (actor) => isSystem(actor, 'platform.deploy_guard'),
  handler: async (ctx, input) => {
    const pay = await payFacts(ctx);
    const facts: DeployGuardFacts = {
      now: ctx.now,
      namedIncident: input.incident ?? null,
      payRuns: pay.payRuns,
      payCycles: pay.payCycles,
      prepareDeadlineHours: await hours(ctx, 'pay.prepare_deadline_hours'),
      freezeBeforePayHours: await hours(ctx, 'platform.deploy_freeze_before_pay_hours'),
      freeze: await freezeFact(ctx),
      publications: await publicationFacts(ctx),
      activeMaintenance: (await activeWindows(ctx.tx)).map(maintenanceFact),
      announcedMaintenance: (await upcomingWindows(ctx.tx)).map(maintenanceFact),
      openIncidents: (await publicIncidents(ctx.tx, { component: null, includeResolved: false, limit: 50 })).map(
        (i): IncidentFact => ({ ref: i.ref, title: i.title, status: i.status, impact: i.impact }),
      ),
    };
    const windows = deployGuardWindows(facts);
    return ok({
      windows,
      blockingCount: windows.filter((w) => w.blocking).length,
      anyUnavailable: windows.some((w) => w.unavailable),
      asOf: ctx.now,
    });
  },
});
