/**
 * vetting.ProposeCapacityWaitlist (12 §5.1, §4.5; A-02; AP4, C7). System, on `staffing.panel.intake_changed`. When a
 * panel goes `waitlist_only` or `closed`, drafts a waitlist (origin `capacity_rule`, reason `APP/panel_at_capacity`)
 * for each application under review in the panel whose current qualification result meets the threshold. The rule
 * only drafts (VET-12): a human confirms in bulk (ConfirmCapacityWaitlist), one DR each. When intake reopens, the
 * open rule drafts are discarded. Idempotent per (application, intake setting): one open draft per application.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { listApplicationsWhere } from '../infra/applications-repo';
import { insertDraft, listDrafts, openDraftFor, updateDraft } from '../infra/decisions-repo';
import { applicationResult } from './decision-service';
import { isSystemFor } from './support';

export const CAPACITY_RULE_VERSION = 'vetting.capacity_rule.v1';

export const ProposeCapacityWaitlist = defineCommand({
  name: 'vetting.ProposeCapacityWaitlist',
  input: z.object({ panelId: z.uuid(), intakeSettingId: z.uuid(), intakeStatus: z.enum(['open', 'waitlist_only', 'closed']) }),
  output: z.object({ drafted: z.number().int(), discarded: z.number().int() }),
  consequential: false,
  errors: [],
  authorize: (actor) => isSystemFor(actor, ['vetting.propose_capacity_waitlist', 'vetting.on_panel_intake_changed']),
  handler: async (ctx, input) => {
    const apps = await listApplicationsWhere(ctx.tx, { statuses: ['under_review'], panelId: input.panelId, limit: 500 });
    if (input.intakeStatus === 'open') {
      const drafts = await listDrafts(ctx.tx, { origin: 'capacity_rule', statuses: ['drafting'], applicationIds: apps.map((a) => a.id), limit: 500 });
      await ctx.asWriter('vetting', async (w) => {
        for (const d of drafts) await updateDraft(w, d.id, { status: 'discarded' });
      });
      return ok({ drafted: 0, discarded: drafts.length });
    }
    // "What would change" would name 14's published expected opening date, but 14 answers it only on
    // `GetPanelOutlook`, which takes no input and answers the **calling practitioner's** memberships
    // (`authorize: isPractitioner`) — unreachable for this system job, which holds a panel id. The local
    // descriptor this replaces asked that query for one panel by id, so the answer never parsed and the text was
    // always the no-date fallback below. Gap reported to 14 (a panel's published expected date by id).
    const whatWouldChange = 'The panel reopens to new members when there is forecast work. No date yet.';
    let drafted = 0;
    for (const app of apps) {
      if (await openDraftFor(ctx.tx, app.id)) continue;
      const result = await applicationResult(ctx, app);
      // §4.5 item 2: no completed qualification, or not meeting the threshold → not proposed.
      if (!result || result.result.outcome !== 'qualified') continue;
      await ctx.asWriter('vetting', (w) =>
        insertDraft(w, {
          applicationId: app.id, origin: 'capacity_rule', ruleVersion: CAPACITY_RULE_VERSION, remedyId: null, outcome: 'waitlist', reasonCode: 'APP/panel_at_capacity',
          reasoning: 'Your qualification meets the panel threshold. The panel has no open places for the current forecast work, so you are in line for the next opening.',
          whatWouldChange, bandCode: result.result.bandCode, qualificationResultId: result.result.id, requestedItems: null, requiresSecondReview: false,
          preparedBy: null, previewSnapshotSha256: null, capacitySnapshot: { intakeStatus: input.intakeStatus, placesRemaining: 0, asOf: ctx.now, intakeSettingId: input.intakeSettingId },
        }),
      );
      drafted += 1;
    }
    return ok({ drafted, discarded: 0 });
  },
});
