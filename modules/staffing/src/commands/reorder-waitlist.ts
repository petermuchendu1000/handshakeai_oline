/**
 * staffing.ReorderWaitlist, job `staffing.reorder_waitlist` (daily and on `staffing.panel.intake_changed`; 14 §4.2):
 * positions by the published order rule, each member's expected date, and a slip event when the date moved later
 * than last told by more than `C7.wait_slip_notify_days` (D-41). Positions are never shown (D-69).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { readNumber } from '../infra/db';
import { findPanel, listPanels } from '../infra/panels-repo';
import { reorderPanel } from './_waits';

export const ReorderWaitlist = defineCommand({
  name: 'staffing.ReorderWaitlist',
  input: z.object({ panelId: z.uuid().optional() }),
  output: z.object({ panels: z.number().int(), members: z.number().int(), slipped: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const slipDays = await readNumber(ctx, 'C7.wait_slip_notify_days');
    if (!slipDays.ok) return slipDays;
    const panels = input.panelId ? [await findPanel(ctx.tx, input.panelId)].filter((p) => p !== null) : await listPanels(ctx.tx);
    let members = 0;
    let slipped = 0;
    for (const panel of panels) {
      const r = await reorderPanel(ctx, panel, slipDays.value);
      if (!r.ok) return r;
      members += r.value.members;
      slipped += r.value.slipped;
    }
    return ok({ panels: panels.length, members, slipped });
  },
});
