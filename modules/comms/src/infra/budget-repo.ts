/** Send budget (22 §4.4, COM-7) through the SQL functions of the comms migration. */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import type { PriorityClass } from '../domain/catalogue';

export interface BudgetDecision {
  readonly allowed: boolean;
  readonly reason: 'budget_day' | 'budget_month' | null;
  readonly dayRemaining: number;
  readonly monthRemaining: number;
  readonly alert70: boolean;
  readonly upgradeTrigger: boolean;
}

export async function ensureBudgetRows(w: DbTransaction, atIso: string, dailyLimit: number, monthlyLimit: number, reserve: number): Promise<void> {
  const sql = sqlOf(w);
  const day = atIso.slice(0, 10);
  await sql`select comms.ensure_send_budget('resend', 'day', ${day}::date, ${dailyLimit}, ${Math.min(reserve, dailyLimit)})`;
  await sql`select comms.ensure_send_budget('resend', 'month', ${day}::date, ${monthlyLimit}, ${Math.min(reserve, monthlyLimit)})`;
}

export async function reserveBudget(
  w: DbTransaction,
  p: { priorityClass: PriorityClass; count: number; nudgeHeadroom: number; atIso: string; alertBps: number; upgradeDaySends: number; upgradeMonthSends: number },
): Promise<BudgetDecision> {
  const rows = await sqlOf(w)<{ r: Record<string, unknown> }[]>`
    select comms.reserve_send_budget('resend', ${p.priorityClass}, ${p.count}, ${p.nudgeHeadroom}, ${p.atIso}::timestamptz,
                                     ${p.alertBps}, ${p.upgradeDaySends}, ${p.upgradeMonthSends}) as r`;
  const r = rows[0]?.r ?? {};
  return {
    allowed: r['allowed'] === true,
    reason: (r['reason'] as BudgetDecision['reason']) ?? null,
    dayRemaining: Number(r['day_remaining'] ?? 0),
    monthRemaining: Number(r['month_remaining'] ?? 0),
    alert70: r['alert_70'] === true,
    upgradeTrigger: r['upgrade_trigger'] === true,
  };
}

export async function releaseBudget(w: DbTransaction, count: number, reservedAtIso: string): Promise<void> {
  await sqlOf(w)`select comms.release_send_budget('resend', ${count}, ${reservedAtIso}::timestamptz)`;
}

export interface CapacityRow {
  readonly priorityClass: PriorityClass;
  readonly dayRemaining: number;
  readonly monthRemaining: number;
  readonly deferredToday: number;
  readonly upgradeTriggered: boolean;
}

export async function sendCapacity(tx: DbTransaction, nudgeHeadroom: number, atIso: string): Promise<CapacityRow[]> {
  return sqlOf(tx)<CapacityRow[]>`
    select priority_class as "priorityClass", day_remaining as "dayRemaining", month_remaining as "monthRemaining",
           deferred_today as "deferredToday", upgrade_triggered as "upgradeTriggered"
      from comms.send_capacity('resend', ${nudgeHeadroom}, ${atIso}::timestamptz)`;
}

export async function budgetRows(tx: DbTransaction, atIso: string): Promise<{ id: string; period: 'day' | 'month'; periodStart: string; limitCount: number; usedCount: number; reserveCount: number; deferredCount: number; alert70At: Date | null; upgradeTriggerAt: Date | null }[]> {
  return sqlOf(tx)`
    select id, period, to_char(period_start, 'YYYY-MM-DD') as "periodStart", limit_count as "limitCount", used_count as "usedCount",
           reserve_count as "reserveCount", deferred_count as "deferredCount", alert_70_at as "alert70At", upgrade_trigger_at as "upgradeTriggerAt"
      from comms.send_budgets
     where provider = 'resend' and ((period = 'day' and period_start = ${atIso.slice(0, 10)}::date)
        or (period = 'month' and period_start = date_trunc('month', ${atIso}::timestamptz at time zone 'UTC')::date))`;
}
