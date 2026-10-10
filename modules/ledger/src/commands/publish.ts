/**
 * Publication lifecycle (20 §3.6, §4.5): MarkPublicationReady (render Workflow), Schedule/Unschedule, PublishQuarter
 * (two-person comms_editor + data_owner) and the restatement commands (§3.7, §4.6). Restatements never edit a
 * published row: they insert new rows at `revision_no + 1` with `supersedes_id` (LED-10).
 */
import { defineCommand, isSystem, ok, toUuid } from '@pantheons/kernel';
import { LedgerMetricRestated, LedgerQuarterPublished } from '@pantheons/contracts/ledger';
import { z } from 'zod';
import { LEDGER_ERRORS } from '../domain/errors';
import { lintLedgerText } from '../domain/lint';
import { freezePublicValues, markReady, renderRevision, type PublicCell } from './_ops/publish';
import { findPublication, findPublishedFigures, findRestatement, insertRestatement, updatePublication, updateRestatement } from '../infra/publications';
import { findFreeze } from '../infra/freezes';
import { findDefinition } from '../infra/registry';
import { computeOne } from './_ops/compute';
import { findVersion } from '../infra/registry';
import { decide, fail, isStaffWith, thresholds, userId } from './_support';
import { twoPerson } from './_ops/two-person';

export const MarkPublicationReady = defineCommand({
  name: 'ledger.MarkPublicationReady',
  input: z.object({ publicationId: z.uuid() }),
  output: z.object({ status: z.string(), publicSnapshotSha256: z.string().nullable() }),
  consequential: false,
  errors: ['LEDGER.PUBLICATION_HASH_MISMATCH', 'LEDGER.STORE_UNAVAILABLE'],
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const publication = await findPublication(ctx.tx, input.publicationId);
    if (!publication) return fail(LEDGER_ERRORS.notFound);
    if (publication.status !== 'preparing') return ok({ status: publication.status, publicSnapshotSha256: null });
    const freeze = await findFreeze(ctx.tx, publication.quarter_freeze_id);
    if (!freeze) return fail(LEDGER_ERRORS.notFound);
    const cells = await freezePublicValues(ctx, freeze.id, ['freeze']);
    const rendered = await ctx.asWriter('ledger', (w) =>
      renderRevision(ctx, w, publication, 1, cells.map((c) => withState(c)), freeze.public_snapshot_sha256),
    );
    if (!rendered.ok) return rendered;
    const ready = await markReady(ctx, publication.id);
    if (!ready.ok) return ready;
    return ok({ status: 'ready', publicSnapshotSha256: rendered.value.publicSnapshotSha256 });
  },
});

function withState(c: PublicCell): { cell: PublicCell; state: 'published' | 'suppressed' | 'not_applicable'; suppressionReason: string | null; supersedesId: null; restatementId: null } {
  const state = c.public_disclosure === 'ok' ? 'published' : c.public_disclosure === 'not_applicable' ? 'not_applicable' : 'suppressed';
  return { cell: c, state, suppressionReason: state === 'suppressed' ? c.public_disclosure : null, supersedesId: null, restatementId: null };
}

export const SchedulePublication = defineCommand({
  name: 'ledger.SchedulePublication',
  input: z.object({ publicationId: z.uuid(), publishAt: z.string() }),
  output: z.object({ status: z.string() }),
  consequential: false,
  errors: ['LEDGER.NOT_READY', 'LEDGER.PUBLISH_AT_IN_PAST'],
  authorize: (actor) => isStaffWith(actor, ['comms_editor']),
  handler: async (ctx, input) => {
    const publication = await findPublication(ctx.tx, input.publicationId);
    if (!publication) return fail(LEDGER_ERRORS.notFound);
    if (publication.status !== 'ready') return fail(LEDGER_ERRORS.notReady);
    if (input.publishAt <= ctx.now) return fail(LEDGER_ERRORS.publishAtInPast);
    const updated = await ctx.asWriter('ledger', (w) => updatePublication(w, publication.id, ['ready'], { status: 'scheduled', publishAt: input.publishAt }));
    if (!updated) return fail(LEDGER_ERRORS.conflict);
    return ok({ status: 'scheduled' });
  },
});

export const UnschedulePublication = defineCommand({
  name: 'ledger.UnschedulePublication',
  input: z.object({ publicationId: z.uuid() }),
  output: z.object({ status: z.string() }),
  consequential: false,
  authorize: (actor) => isStaffWith(actor, ['comms_editor']),
  handler: async (ctx, input) => {
    const publication = await findPublication(ctx.tx, input.publicationId);
    if (!publication) return fail(LEDGER_ERRORS.notFound);
    if (publication.status !== 'scheduled') return fail(LEDGER_ERRORS.conflict);
    const updated = await ctx.asWriter('ledger', (w) => updatePublication(w, publication.id, ['scheduled'], { status: 'ready', clearPublishAt: true }));
    if (!updated) return fail(LEDGER_ERRORS.conflict);
    return ok({ status: 'ready' });
  },
});

export const PUBLISH_SCHEDULED_JOB = 'ledger.publish_scheduled';

export const PublishQuarter = defineCommand({
  name: 'ledger.PublishQuarter',
  input: z.object({ publicationId: z.uuid(), bySchedule: z.boolean().default(false) }),
  output: z.object({ state: z.enum(['awaiting_second_approver', 'published']), revisionNo: z.number().int().nullable(), decisionRecordId: z.uuid().nullable() }),
  consequential: false,
  commitments: ['C6'],
  errors: ['LEDGER.NOT_READY', 'LEDGER.SAME_APPROVER'],
  authorize: (actor) => isStaffWith(actor, ['comms_editor', 'data_owner']) || isSystem(actor, PUBLISH_SCHEDULED_JOB) || actor.kind === 'system',
  handler: async (ctx, input) => {
    const publication = await findPublication(ctx.tx, input.publicationId);
    if (!publication) return fail(LEDGER_ERRORS.notFound);
    const bySystem = ctx.actor.kind === 'system';
    if (bySystem || input.bySchedule) {
      if (publication.status !== 'scheduled') return fail(LEDGER_ERRORS.notReady);
    } else {
      if (publication.status !== 'ready' && publication.status !== 'scheduled') return fail(LEDGER_ERRORS.notReady);
      const pair = await twoPerson(ctx, 'publish_quarter', publication.id, ['comms_editor', 'data_owner']);
      if (!pair.ok) return pair;
      if (!pair.value.complete) return ok({ state: 'awaiting_second_approver' as const, revisionNo: null, decisionRecordId: null });
    }
    return ctx.asWriter('ledger', async (w) => {
      const dr = await decide(ctx, {
        action: 'LEDGER/publish',
        reasonCode: 'LEDGER/quarter_published',
        reasoning: `${publication.quarter} Open Ledger published (revision ${publication.revision_no}).`,
        subject: { type: 'publication', id: publication.id },
        facts: { quarter: publication.quarter, revision_no: publication.revision_no },
      });
      if (!dr.ok) return dr;
      const updated = await updatePublication(w, publication.id, ['ready', 'scheduled'], { status: 'published', ...(bySystem ? {} : { publishedBy: userId(ctx) }), drId: dr.value.decisionRecordId, clearPublishAt: true });
      if (!updated) return fail(LEDGER_ERRORS.conflict);
      const ev = await ctx.emit(LedgerQuarterPublished, { publication_id: publication.id, quarter: publication.quarter, revision_no: updated.revision_no, published_at: ctx.now }, { aggregateId: publication.id, decisionRecordId: dr.value.decisionRecordId });
      if (!ev.ok) return ev;
      return ok({ state: 'published' as const, revisionNo: updated.revision_no, decisionRecordId: toUuid(dr.value.decisionRecordId) });
    });
  },
});

export const ProposeRestatement = defineCommand({
  name: 'ledger.ProposeRestatement',
  input: z.object({
    publicationId: z.uuid(),
    metricId: z.uuid(),
    oldPublishedFigureIds: z.array(z.uuid()).min(1).max(500),
    cause: z.enum(['source_correction', 'late_records', 'computation_defect', 'definition_defect']),
    reasonPublic: z.string().trim().min(1).max(2000),
    runId: z.uuid(),
  }),
  output: z.object({ restatementId: z.uuid(), recomputationIds: z.array(z.uuid()) }),
  consequential: false,
  errors: ['LEDGER.PUBLICATION_NOT_PUBLISHED', 'LEDGER.RECOMPUTATION_FAILED', 'LEDGER.LINT_FAILED'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    const publication = await findPublication(ctx.tx, input.publicationId);
    if (!publication || publication.status !== 'published') return fail(LEDGER_ERRORS.publicationNotPublished);
    const metric = await findDefinition(ctx.tx, input.metricId);
    if (!metric) return fail(LEDGER_ERRORS.notFound);
    if (lintLedgerText(input.reasonPublic).length > 0) return fail(LEDGER_ERRORS.lintFailed);
    const freeze = await findFreeze(ctx.tx, publication.quarter_freeze_id);
    if (!freeze || !freeze.as_of) return fail(LEDGER_ERRORS.notFound);
    const olds = await findPublishedFigures(ctx.tx, input.oldPublishedFigureIds);
    if (olds.length !== input.oldPublishedFigureIds.length) return fail(LEDGER_ERRORS.notFound);
    const version = metric.current_version_id ? await findVersion(ctx.tx, metric.current_version_id) : null;
    if (!version) return fail(LEDGER_ERRORS.noActiveVersion);
    const t = await thresholds(ctx);
    const proposal = await ctx.asWriter('ledger', (w) => insertRestatement(w, { metricId: metric.id, freezeId: freeze.id, publicationId: publication.id, cause: input.cause, reason: input.reasonPublic, oldIds: input.oldPublishedFigureIds, proposedBy: userId(ctx) }));
    const comp = await computeOne(ctx, { runId: input.runId, version, kind: 'restatement', periodType: 'quarter', periodStart: freeze.period_start, periodEnd: freeze.period_end, asOf: ctx.now, restatementId: proposal.id, thresholds: t });
    if (!comp.ok) return comp;
    if (comp.value.status === 'failed') return fail({ ...LEDGER_ERRORS.recomputationFailed, details: { error: comp.value.errorCode } });
    await ctx.asWriter('ledger', (w) => updateRestatement(w, proposal.id, ['proposed'], { recomputationId: comp.value.computationId }));
    return ok({ restatementId: proposal.id, recomputationIds: [comp.value.computationId] });
  },
});

export const Restate = defineCommand({
  name: 'ledger.Restate',
  input: z.object({ restatementId: z.uuid() }),
  output: z.object({ restatementId: z.uuid(), revisionNo: z.number().int(), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'LEDGER',
  commitments: ['C6'],
  errors: ['LEDGER.SAME_APPROVER', 'LEDGER.RESTATEMENT_NOT_PROPOSED', 'LEDGER.RECOMPUTATION_FAILED'],
  authorize: (actor) => isStaffWith(actor, ['legal_approver']),
  handler: async (ctx, input) => {
    const restatement = await findRestatement(ctx.tx, input.restatementId);
    if (!restatement) return fail(LEDGER_ERRORS.notFound);
    if (restatement.status !== 'proposed') return fail(LEDGER_ERRORS.restatementNotProposed);
    if (restatement.proposed_by === userId(ctx)) return fail(LEDGER_ERRORS.sameApprover);
    if (!restatement.recomputation_id) return fail(LEDGER_ERRORS.recomputationFailed);
    const publication = await findPublication(ctx.tx, restatement.publication_id);
    if (!publication) return fail(LEDGER_ERRORS.notFound);
    const metric = (await findDefinition(ctx.tx, restatement.metric_definition_id))!;
    const olds = await findPublishedFigures(ctx.tx, restatement.old_published_figure_ids);
    const recomputed = await import('../infra/computations').then((m) => m.listValuesOfComputations(ctx.tx, [restatement.recomputation_id!]));
    const version = metric.current_version_id ? await findVersion(ctx.tx, metric.current_version_id) : null;
    const newRevision = publication.revision_no + 1;
    return ctx.asWriter('ledger', async (w) => {
      const dr = await decide(ctx, {
        action: 'LEDGER/restate',
        reasonCode: `LEDGER/${restatement.cause === 'source_correction' ? 'source_correction' : restatement.cause === 'late_records' ? 'late_records' : restatement.cause === 'computation_defect' ? 'computation_defect' : 'definition_defect'}`,
        reasoning: `Restatement of ${metric.key} in ${publication.quarter}: ${restatement.reason_public}`,
        subject: { type: 'restatement', id: restatement.id },
        secondApproverUserId: restatement.proposed_by,
        facts: { metric_key: metric.key, quarter: publication.quarter, revision_no: newRevision, cause: restatement.cause },
      });
      if (!dr.ok) return dr;
      // New rows at the new revision: each old cell superseded by its recomputed value (with its new public verdict).
      for (const old of olds) {
        const match = recomputed.find((v) => v.scope_type === old.scope_type && v.scope_key === old.scope_key && v.component === old.component);
        const published = match ? match.public_disclosure === 'ok' : false;
        await import('../infra/publications').then((m) =>
          m.insertPublished(w, {
            publicationId: publication.id, revisionNo: newRevision, metricId: metric.id, versionId: version?.id ?? old.definition_version_id, metricValueId: match?.id ?? old.metric_value_id,
            scopeType: old.scope_type, scopeKey: old.scope_key, periodType: old.period_type, periodStart: old.period_start, periodEnd: old.period_end, asOf: match?.as_of ?? old.as_of,
            component: old.component, state: 'restated', suppressionReason: published ? null : match ? match.public_disclosure : 'complementary',
            valueInt: published ? match!.value_int : null, valueDec: published ? match!.value_dec : null, currency: published ? match!.currency : null,
            ciLow: published ? match!.ci_low_dec : null, ciHigh: published ? match!.ci_high_dec : null, n: published ? match!.n : null, supersedesId: old.id, restatementId: restatement.id,
          }),
        );
      }
      const updated = await updateRestatement(w, restatement.id, ['proposed'], { status: 'approved', decidedBy: userId(ctx), drId: dr.value.decisionRecordId });
      if (!updated) return fail(LEDGER_ERRORS.conflict);
      await updatePublication(w, publication.id, ['published'], { revisionNo: newRevision });
      const ev = await ctx.emit(LedgerMetricRestated, { restatement_id: restatement.id, metric_key: metric.key, quarter: publication.quarter, revision_no: newRevision, cause: restatement.cause }, { aggregateId: restatement.id, decisionRecordId: dr.value.decisionRecordId });
      if (!ev.ok) return ev;
      return ok({ restatementId: restatement.id, revisionNo: newRevision, decisionRecordId: toUuid(dr.value.decisionRecordId) });
    });
  },
});

export const RejectRestatement = defineCommand({
  name: 'ledger.RejectRestatement',
  input: z.object({ restatementId: z.uuid(), reason: z.string().trim().min(1).max(2000) }),
  output: z.object({ restatementId: z.uuid() }),
  consequential: false,
  errors: ['LEDGER.RESTATEMENT_NOT_PROPOSED'],
  authorize: (actor) => isStaffWith(actor, ['legal_approver']),
  handler: async (ctx, input) => {
    const restatement = await findRestatement(ctx.tx, input.restatementId);
    if (!restatement) return fail(LEDGER_ERRORS.notFound);
    if (restatement.status !== 'proposed') return fail(LEDGER_ERRORS.restatementNotProposed);
    const updated = await ctx.asWriter('ledger', (w) => updateRestatement(w, restatement.id, ['proposed'], { status: 'rejected', rejectionReason: input.reason }));
    if (!updated) return fail(LEDGER_ERRORS.conflict);
    return ok({ restatementId: restatement.id });
  },
});

/** Marks a restatement published after its revision artefacts re-render (20 §3.7). */
export const MarkRestatementPublished = defineCommand({
  name: 'ledger.MarkRestatementPublished',
  input: z.object({ restatementId: z.uuid() }),
  output: z.object({ restatementId: z.uuid(), status: z.string() }),
  consequential: false,
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const restatement = await findRestatement(ctx.tx, input.restatementId);
    if (!restatement) return fail(LEDGER_ERRORS.notFound);
    if (restatement.status === 'published') return ok({ restatementId: restatement.id, status: 'published' });
    if (restatement.status !== 'approved') return fail(LEDGER_ERRORS.restatementNotProposed);
    const publication = await findPublication(ctx.tx, restatement.publication_id);
    if (!publication) return fail(LEDGER_ERRORS.notFound);
    const cells = (await freezePublicValues(ctx, publication.quarter_freeze_id, ['freeze', 'restatement'])).map((c) => ({ cell: c, state: (c.public_disclosure === 'ok' ? 'published' : c.public_disclosure === 'not_applicable' ? 'not_applicable' : 'suppressed') as 'published' | 'suppressed' | 'not_applicable', suppressionReason: c.public_disclosure === 'ok' || c.public_disclosure === 'not_applicable' ? null : c.public_disclosure, supersedesId: null, restatementId: null }));
    const rendered = await ctx.asWriter('ledger', (w) => renderRevision(ctx, w, publication, publication.revision_no, cells, null));
    if (!rendered.ok) return rendered;
    await ctx.asWriter('ledger', (w) => updateRestatement(w, restatement.id, ['approved'], { published: true }));
    return ok({ restatementId: restatement.id, status: 'published' });
  },
});

export const PublishDuePublications = defineCommand({
  name: 'ledger.PublishDuePublications',
  input: z.object({}),
  output: z.object({ published: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, PUBLISH_SCHEDULED_JOB) || actor.kind === 'system',
  handler: async (ctx) => {
    const { listPublications } = await import('../infra/publications');
    const due = (await listPublications(ctx.tx, ['scheduled'])).filter((p) => p.publish_at !== null && p.publish_at <= ctx.now);
    let published = 0;
    for (const p of due) {
      const r = await PublishQuarter.handler(ctx, { publicationId: p.id, bySchedule: true });
      if (r.ok && r.value.state === 'published') published += 1;
    }
    return ok({ published });
  },
});
