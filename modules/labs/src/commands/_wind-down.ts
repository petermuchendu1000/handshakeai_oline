/**
 * `pay.CalculateWindDown(mode = 'projection')` for the SOW "Ending early" clause (13 §4.3 item 1, R-103); null when
 * 17 cannot compute (AP11), which blocks `SendSow` (WIND_DOWN_ESTIMATE_REQUIRED). The projection inputs are hourly
 * (`expectedHoursPerWeek`, `plannedRateMinor` per hour), so the rate unit is `hour`.
 */
import type { CommandContext } from '@pantheons/kernel';
import { CalculateWindDown } from '@pantheons/contracts/pay';
import { windDownProjectionShortfallDays } from '../domain/sow';
import { upstreamTyped } from '../queries/upstream';

export async function projectedWindDown(
  ctx: Pick<CommandContext, 'query' | 'tx'>,
  p: { plannedPanelSize: number; expectedHoursPerWeek: number; plannedRateMinor: bigint; currency: string; labEndingNoticeDays: number; practitionerNoticeDays: number },
): Promise<bigint | null> {
  const r = await upstreamTyped(ctx.query, ctx.tx, CalculateWindDown, {
    mode: 'projection',
    panelSize: p.plannedPanelSize,
    expectedSecondsPerWeek: p.expectedHoursPerWeek * 3600,
    plannedRateMinor: p.plannedRateMinor.toString(),
    rateUnit: 'hour',
    currency: p.currency,
    shortfallDays: windDownProjectionShortfallDays(p.labEndingNoticeDays, p.practitionerNoticeDays),
  });
  return r.ok ? BigInt(r.value.amountMinor) : null;
}
