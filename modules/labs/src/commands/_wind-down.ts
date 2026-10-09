/** `pay.CalculateWindDown(mode = 'projection')` for the SOW "Ending early" clause (13 §4.3 item 1, R-103); null when 17 cannot compute (AP11). */
import type { CommandContext } from '@pantheons/kernel';
import { windDownProjectionShortfallDays } from '../domain/sow';
import { PayCalculateWindDown, upstreamOrNull, windDownShape } from '../queries/upstream';

export async function projectedWindDown(
  ctx: Pick<CommandContext, 'query' | 'tx'>,
  p: { plannedPanelSize: number; expectedHoursPerWeek: number; plannedRateMinor: bigint; currency: string; labEndingNoticeDays: number; practitionerNoticeDays: number },
): Promise<bigint | null> {
  const r = await upstreamOrNull(
    ctx.query,
    ctx.tx,
    PayCalculateWindDown,
    {
      mode: 'projection',
      plannedPanelSize: p.plannedPanelSize,
      expectedHoursPerWeek: p.expectedHoursPerWeek,
      plannedRateMinor: p.plannedRateMinor.toString(),
      currency: p.currency,
      shortfallDays: windDownProjectionShortfallDays(p.labEndingNoticeDays, p.practitionerNoticeDays),
    },
    windDownShape,
  );
  return r === null ? null : r.amountMinor;
}
