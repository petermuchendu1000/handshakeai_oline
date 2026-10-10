/**
 * Module 13's system-only commands behind its subscribers and jobs (13 §5.4, §7) that are not public commands of
 * §5.1: the setup-checklist fact from 14's panel spec, the pause decide-by alert, and 13's part of an account
 * deletion. Each authorises only its own consumer or job.
 */
import { LabsProjectPauseDeadlineReached } from '@pantheons/contracts/labs';
import { defineCommand, instantSchema, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsFail } from '../domain/errors';
import { pausesPastDeadline, setPanelSpecConfirmed } from '../infra/projects-repo';
import { listingsToArchive, setListingRedirect, setListingStatus } from '../infra/engagements-repo';
import { isUnderLegalHold, recordDeletionReceipt } from '../infra/platform';
import { sqlOf } from '../infra/sql';
import { isSystemActor, nullableNumberParam, tid } from './_shared';

export const PANEL_SPEC_CONSUMER = 'labs.on_panel_spec_confirmed';
export const PAUSE_DEADLINE_JOB = 'labs.flag_pause_deadlines';
export const ACCOUNT_DELETED_CONSUMER = 'labs.on_account_deleted';
export const ARCHIVE_LISTINGS_JOB = 'labs.archive_closed_listings';

/** `staffing.panel_spec.confirmed` → `projects.panel_spec_confirmed_at` (earliest wins; guard for `pilot`). */
export const RecordPanelSpecConfirmed = defineCommand({
  name: 'labs.RecordPanelSpecConfirmed',
  input: z.object({ projectId: z.uuid(), confirmedAt: instantSchema }),
  output: z.object({ projectId: z.uuid() }),
  consequential: false,
  authorize: (a) => isSystemActor(a, PANEL_SPEC_CONSUMER),
  handler: async (ctx, input) =>
    ctx.asWriter('labs', async (w) => {
      if (!(await setPanelSpecConfirmed(w, input.projectId, input.confirmedAt))) return labsFail('NOT_FOUND');
      return ok({ projectId: input.projectId });
    }),
});

/** Hourly: paused projects past their decide-by date (C2, D-03) → `labs.project.pause_deadline_reached`, once per pause. */
export const FlagPauseDeadlines = defineCommand({
  name: 'labs.FlagPauseDeadlines',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ flagged: z.number().int() }),
  consequential: false,
  authorize: (a) => isSystemActor(a, PAUSE_DEADLINE_JOB),
  handler: async (ctx, input) =>
    ctx.asWriter('labs', async () => {
      let flagged = 0;
      for (const p of await pausesPastDeadline(ctx.tx, input.batchSize)) {
        const r = await ctx.emit(LabsProjectPauseDeadlineReached, { project_id: tid('prj', p.projectId), paused_at: p.pausedAt, pause_decide_by_at: p.decideByAt }, { aggregateId: p.projectId, tenantId: p.labOrgId });
        if (!r.ok) return r;
        flagged += 1;
      }
      return ok({ flagged });
    }),
});

/**
 * `iam.account_deletion.completed` (13 §5.4): legal hold first (held → `held` receipt, R-122). Acknowledgement rows
 * carry only the pseudonymous practitioner id and stay as C3 evidence until their operational retention ends
 * (`platform.execute_retention` removes them), so 13 deletes nothing now. [decided in build: the kernel receipt
 * table allows only `executed` or `held`, not the `scheduled` status 13 §5.4 names; 13 records `executed` with a
 * row count of 0 and the acknowledgement count in the audit row.]
 */
export const RecordLabsAccountDeletion = defineCommand({
  name: 'labs.RecordAccountDeletion',
  input: z.object({ practitionerId: z.uuid(), closureId: z.uuid() }),
  output: z.object({ held: z.boolean(), receiptId: z.uuid(), acknowledgementsKept: z.number().int() }),
  consequential: false,
  authorize: (a) => isSystemActor(a, ACCOUNT_DELETED_CONSUMER),
  handler: async (ctx, input) => {
    const held = await isUnderLegalHold(ctx.tx, input.practitionerId);
    const rows = await sqlOf(ctx.tx)<{ n: number }[]>`select count(*)::int as n from labs.engagement_notice_acknowledgements where practitioner_id = ${input.practitionerId}`;
    const kept = rows[0]?.n ?? 0;
    return ctx.asWriter('labs', async (w) => {
      const receiptId = await recordDeletionReceipt(w, { practitionerId: input.practitionerId, ids: [input.closureId], status: held ? 'held' : 'executed', rowCount: 0 });
      await ctx.recordAudit({ action: 'delete', objectType: 'engagement_notice_acknowledgement', objectId: null, subjectPractitionerId: input.practitionerId, details: { held, acknowledgements_kept_until_retention: kept } });
      return ok({ held, receiptId, acknowledgementsKept: kept });
    });
  },
});

/**
 * Daily: closed listings older than `labs.closed_listing_redirect_days` are archived and redirect to the board
 * (`/briefs`, M-04); a null parameter (D-70 undecided) archives nothing (13 §7).
 */
export const ArchiveClosedListings = defineCommand({
  name: 'labs.ArchiveClosedListings',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(200) }),
  output: z.object({ archived: z.number().int() }),
  consequential: false,
  authorize: (a) => isSystemActor(a, ARCHIVE_LISTINGS_JOB),
  handler: async (ctx, input) => {
    const days = await nullableNumberParam(ctx, 'labs.closed_listing_redirect_days');
    if (!days.ok) return days;
    if (days.value === null) return ok({ archived: 0 });
    const due = await listingsToArchive(ctx.tx, days.value, input.batchSize);
    return ctx.asWriter('labs', async (w) => {
      let archived = 0;
      for (const l of due) {
        if (!(await setListingStatus(w, l.engagementId, ['closed'], 'archived'))) continue;
        await setListingRedirect(w, l.engagementId, '/briefs');
        archived += 1;
      }
      return ok({ archived });
    });
  },
});
