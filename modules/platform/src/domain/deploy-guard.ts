/**
 * The deploy guard's rules (26 §4.4 item 10, §7 `platform.deploy_guard`; 33 §5.4 "Deploy guard", §11.2 "Deploy
 * freeze windows"; ADR-0032 item 3). Pure: every fact is passed in, so the whole table of windows is unit-testable
 * without a database, and the query beside it (`queries/deploy-guard.ts`) only gathers facts.
 *
 * Two rules decide everything here:
 *
 *  1. **A fact the guard could not read is a blocking window**, marked `unavailable`. 33 §5.4 lets the deploy
 *     proceed only when there is "no blocking window"; a guard that answers "clear" because an owner's query is
 *     not registered, or because a parameter has no version, would wave a release through a pay run. Every
 *     `'unavailable'` input below therefore becomes one blocking row that names what could not be read.
 *  2. **A window is reported whether it blocks or not.** The deploy log is the only place anyone sees what the
 *     guard looked at, so an announced maintenance window and the incident the deploy names are listed with
 *     `blocking: false` instead of being left out.
 */
import type { DeployGuardWindowKind } from '@pantheons/contracts/platform';
import type { CivilDate, Instant } from '@pantheons/kernel';

/** Marks a fact the guard tried and failed to read. Always becomes one blocking, `unavailable` window. */
export const UNREADABLE = 'unavailable';
export type Unreadable = typeof UNREADABLE;

export interface DeployGuardWindow {
  readonly kind: DeployGuardWindowKind;
  readonly blocking: boolean;
  readonly ref: string;
  readonly title: string;
  readonly reason: string;
  readonly endsAt: Instant | null;
  readonly endsOn: CivilDate | null;
  readonly unavailable: boolean;
}

/** One `pay.pay_runs` row as 17's own queries report it (`pay.ListPayRuns`, `pay.GetPayRun`). */
export interface PayRunFact {
  readonly payRunId: string;
  readonly status: 'draft' | 'ready' | 'approved' | 'sending' | 'sent' | 'partially_failed' | 'late' | 'settled';
  /** `scheduled_pay_on`, the pay date (17 §3.5). */
  readonly scheduledPayOn: string;
  /** `send_not_before_at`; null when `pay.GetPayRun` could not be read for this run, which is a blocking fact. */
  readonly sendNotBeforeAt: Instant | null;
}

/** One upcoming cycle from `pay.ListPayRuns`'s `schedule.upcoming` — a pay date with no run row yet. */
export interface PayCycleFact {
  readonly scheduledPayOn: string;
  readonly sendNotBeforeAt: Instant;
}

export interface LedgerFreezeFact {
  readonly quarter: string;
  readonly status: string;
  readonly dueOn: string;
}

export interface PublicationFact {
  readonly quarter: string;
  readonly status: string;
  readonly publishedAt: string | null;
}

export interface MaintenanceFact {
  readonly windowId: string;
  readonly title: string;
  readonly status: string;
  readonly startsAt: Instant;
  readonly expectedEndAt: Instant;
}

export interface IncidentFact {
  readonly ref: string;
  readonly title: string;
  readonly status: string;
  readonly impact: string;
}

export interface DeployGuardFacts {
  readonly now: Instant;
  /** The `--incident INC-…` the deploy names, or null. Excuses that one open critical incident only. */
  readonly namedIncident: string | null;
  /** 17's runs, newest first, or `'unavailable'` when `pay.ListPayRuns` could not be read. */
  readonly payRuns: readonly PayRunFact[] | Unreadable;
  /** 17's upcoming cycles. `'unavailable'` travels with `payRuns`, which carries both. */
  readonly payCycles: readonly PayCycleFact[] | Unreadable;
  /** `pay.prepare_deadline_hours` (17 §3.5), read through 26's parameter table. */
  readonly prepareDeadlineHours: number | Unreadable;
  /** `platform.deploy_freeze_before_pay_hours` (26 §2.2 config parameters, default 12). */
  readonly freezeBeforePayHours: number | Unreadable;
  /** 20's newest quarter freeze, null when no quarter has one yet. */
  readonly freeze: LedgerFreezeFact | null | Unreadable;
  readonly publications: readonly PublicationFact[] | Unreadable;
  /** 26's own `maintenance_windows` in `in_progress` or `overrunning`. */
  readonly activeMaintenance: readonly MaintenanceFact[];
  /** 26's own announced-but-not-started windows: listed, never blocking. */
  readonly announcedMaintenance: readonly MaintenanceFact[];
  /** 26's own open incidents (`status <> 'resolved'`), every impact; only `critical` ones block. */
  readonly openIncidents: readonly IncidentFact[];
}

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** A pay-run status whose money has not left yet, so a release must not meet it (33 §11.2, C5). */
const IN_FLIGHT: ReadonlySet<PayRunFact['status']> = new Set(['approved', 'sending']);
const BEING_PREPARED: ReadonlySet<PayRunFact['status']> = new Set(['draft', 'ready', 'late']);
const SETTLED: ReadonlySet<PayRunFact['status']> = new Set(['sent', 'settled', 'partially_failed']);

const FREEZE_IN_PROGRESS: ReadonlySet<string> = new Set(['computing', 'in_review']);

const window = (w: {
  kind: DeployGuardWindowKind;
  blocking: boolean;
  ref: string;
  title: string;
  reason: string;
  endsAt?: Instant | null;
  endsOn?: string | null;
  unavailable?: boolean;
}): DeployGuardWindow => ({
  kind: w.kind,
  blocking: w.blocking,
  ref: w.ref,
  title: w.title,
  reason: w.reason,
  endsAt: w.endsAt ?? null,
  endsOn: (w.endsOn ?? null) as CivilDate | null,
  unavailable: w.unavailable ?? false,
});

const unreadable = (kind: DeployGuardWindowKind, ref: string, what: string): DeployGuardWindow =>
  window({ kind, blocking: true, ref, title: `Cannot read ${what}`, reason: 'fact_unreadable', unavailable: true });

/** UTC midnight of a `YYYY-MM-DD` pay date: the pay day starts there and the window runs to the end of it. */
function dayStartMs(day: string): number | null {
  const ms = Date.parse(`${day.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * The pay rows of 33 §5.4, in its own order: nothing `approved` or `sending`; nothing `draft`, `ready` or `late`
 * within `pay.prepare_deadline_hours` of its `send_not_before_at`; nothing due within
 * `platform.deploy_freeze_before_pay_hours`.
 *
 * "Within `prepare_deadline_hours` of its `send_not_before_at`" is read as the window that OPENS that many hours
 * before `send_not_before_at` and stays open until the run is sent — 33 §11.2 spells the same window out as "from
 * `pay.prepare_deadline_hours` before a run's `send_not_before_at` **until the run is `sent`**". A `late` run is
 * therefore inside it, which is the C5 reading: a run that is late still owes money and must not meet a new
 * release.
 */
function payWindows(facts: DeployGuardFacts, nowMs: number): DeployGuardWindow[] {
  if (facts.payRuns === UNREADABLE || facts.payCycles === UNREADABLE) {
    return [unreadable('pay_run', 'pay.ListPayRuns', "17's pay runs")];
  }
  const out: DeployGuardWindow[] = [];
  const prepare = facts.prepareDeadlineHours;
  const freeze = facts.freezeBeforePayHours;

  for (const run of facts.payRuns) {
    if (IN_FLIGHT.has(run.status)) {
      out.push(window({
        kind: 'pay_run',
        blocking: true,
        ref: run.payRunId,
        title: `Pay run for ${run.scheduledPayOn} is ${run.status}`,
        reason: 'pay_run_in_flight',
        endsOn: run.scheduledPayOn,
      }));
      continue;
    }
    if (BEING_PREPARED.has(run.status)) {
      if (prepare === UNREADABLE) {
        out.push(unreadable('pay_run', run.payRunId, 'pay.prepare_deadline_hours'));
      } else if (run.sendNotBeforeAt === null) {
        out.push(unreadable('pay_run', run.payRunId, `send_not_before_at of pay run ${run.payRunId}`));
      } else {
        const sendMs = Date.parse(run.sendNotBeforeAt);
        if (Number.isNaN(sendMs)) out.push(unreadable('pay_run', run.payRunId, `send_not_before_at of pay run ${run.payRunId}`));
        else if (nowMs >= sendMs - prepare * HOUR_MS) {
          out.push(window({
            kind: 'pay_run',
            blocking: true,
            ref: run.payRunId,
            title: `Pay run for ${run.scheduledPayOn} is ${run.status}, inside its ${prepare}-hour preparation window`,
            reason: 'pay_run_within_prepare_deadline',
            endsOn: run.scheduledPayOn,
          }));
        }
      }
    }
  }

  // "None due within platform.deploy_freeze_before_pay_hours" (33 §5.4), "before any scheduled pay date" (§11.2):
  // every pay date that is not already paid, whether a run row exists for it yet or not.
  const dues: { ref: string; day: string }[] = [
    ...facts.payRuns.filter((r) => !SETTLED.has(r.status)).map((r) => ({ ref: r.payRunId, day: r.scheduledPayOn })),
    ...facts.payCycles.map((c) => ({ ref: `cycle:${c.scheduledPayOn}`, day: c.scheduledPayOn })),
  ];
  const seen = new Set<string>();
  for (const due of dues) {
    if (seen.has(due.day)) continue;
    seen.add(due.day);
    if (freeze === UNREADABLE) {
      out.push(unreadable('pay_run', due.ref, 'platform.deploy_freeze_before_pay_hours'));
      continue;
    }
    const startMs = dayStartMs(due.day);
    if (startMs === null) {
      out.push(unreadable('pay_run', due.ref, `scheduled_pay_on of ${due.ref}`));
      continue;
    }
    if (nowMs >= startMs - freeze * HOUR_MS && nowMs < startMs + DAY_MS) {
      out.push(window({
        kind: 'pay_run',
        blocking: true,
        ref: due.ref,
        title: `Pay date ${due.day} is within the ${freeze}-hour deploy freeze`,
        reason: 'pay_day_within_freeze',
        endsOn: due.day,
      }));
    }
  }
  return out;
}

/** 20's rows: a freeze being computed or reviewed, and publication day (C6 reproducibility; ADR-0032 item 3). */
function ledgerWindows(facts: DeployGuardFacts, nowMs: number): DeployGuardWindow[] {
  const out: DeployGuardWindow[] = [];
  if (facts.freeze === UNREADABLE) out.push(unreadable('ledger_freeze', 'ledger.GetFreezePanel', "20's quarter freeze"));
  else if (facts.freeze !== null && FREEZE_IN_PROGRESS.has(facts.freeze.status)) {
    out.push(window({
      kind: 'ledger_freeze',
      blocking: true,
      ref: facts.freeze.quarter,
      title: `Open Ledger freeze for ${facts.freeze.quarter} is ${facts.freeze.status}`,
      reason: 'ledger_freeze_in_progress',
      endsOn: facts.freeze.dueOn,
    }));
  }

  if (facts.publications === UNREADABLE) {
    out.push(unreadable('ledger_publication', 'ledger.ListPublications', "20's publications"));
    return out;
  }
  const today = facts.now.slice(0, 10);
  for (const p of facts.publications) {
    if (p.status !== 'published' || p.publishedAt === null) continue;
    const atMs = Date.parse(p.publishedAt);
    if (Number.isNaN(atMs) || atMs > nowMs) continue;
    if (p.publishedAt.slice(0, 10) !== today) continue;
    out.push(window({
      kind: 'ledger_publication',
      blocking: true,
      ref: p.quarter,
      title: `Open Ledger ${p.quarter} was published today`,
      reason: 'ledger_publication_day',
      endsOn: today,
    }));
  }
  return out;
}

/** 26's own rows: S-08 maintenance, and open `critical` incidents the deploy does not name. */
function platformWindows(facts: DeployGuardFacts): DeployGuardWindow[] {
  const out: DeployGuardWindow[] = [];
  for (const w of facts.activeMaintenance) {
    out.push(window({
      kind: 'maintenance',
      blocking: true,
      ref: w.windowId,
      title: `Maintenance window "${w.title}" is ${w.status}`,
      reason: 'maintenance_in_progress',
      endsAt: w.expectedEndAt,
    }));
  }
  for (const w of facts.announcedMaintenance) {
    out.push(window({
      kind: 'maintenance',
      blocking: false,
      ref: w.windowId,
      title: `Maintenance window "${w.title}" is announced for ${w.startsAt}`,
      reason: 'maintenance_announced',
      endsAt: w.expectedEndAt,
    }));
  }

  let namedIsOpen = false;
  for (const incident of facts.openIncidents) {
    if (incident.impact !== 'critical' || incident.status === 'resolved') continue;
    const named = facts.namedIncident !== null && facts.namedIncident === incident.ref;
    if (named) namedIsOpen = true;
    out.push(window({
      kind: 'critical_incident',
      blocking: !named,
      ref: incident.ref,
      title: `Critical incident ${incident.ref} is ${incident.status}: ${incident.title}`,
      reason: named ? 'critical_incident_named_by_deploy' : 'critical_incident_open',
    }));
  }
  // A named incident that is not an open critical one excuses nothing; say so rather than letting the operator
  // believe the flag was honoured.
  if (facts.namedIncident !== null && !namedIsOpen) {
    out.push(window({
      kind: 'critical_incident',
      blocking: false,
      ref: facts.namedIncident,
      title: `The deploy names ${facts.namedIncident}, which is not an open critical incident`,
      reason: 'named_incident_not_open',
    }));
  }
  return out;
}

/** Every window the guard looked at, blocking ones included, in the order 33 §11.2 tabulates them. */
export function deployGuardWindows(facts: DeployGuardFacts): DeployGuardWindow[] {
  const nowMs = Date.parse(facts.now);
  return [...payWindows(facts, nowMs), ...ledgerWindows(facts, nowMs), ...platformWindows(facts)];
}
