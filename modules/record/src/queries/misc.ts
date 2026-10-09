/**
 * GetRecordSummary (L-08, L-09; pseudonymous, REC-18), the promotion queue (A-12, E-45), ExportPractitionerData
 * (E-49 exporter, 34 §9.4 parts; never tokens) and ListRecordDescriptions (L-04 panel, A-07; tenant RLS).
 */
import { ExportPractitionerData, GetPromotionApplication, GetRecordSummary, ListPromotionQueue, ListRecordDescriptions } from '@pantheons/contracts/record';
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { RECORD_ERRORS } from '../domain/errors';
import { isLevelCode, type LevelCode } from '../domain/levels';
import { listCodesForPractitioner, lookupCountsForPractitioner } from '../infra/codes';
import { listAllVersions, listDescriptionsForEngagements } from '../infra/entries';
import { listRequests, listSignedLetters } from '../infra/letters';
import { findApplication, listApplications, listAssignments, type ApplicationRow } from '../infra/levels';
import { listLinks, listSnapshots, recordSummary } from '../infra/sharing';

export const getRecordSummary = defineQuery(GetRecordSummary, {
  authorize: (actor) => actor.kind === 'system' || actor.kind === 'staff' || actor.kind === 'lab_member',
  handler: async (ctx, input) => {
    const s = await recordSummary(ctx.tx, input.practitionerId);
    if (!s) return ok(null);
    const review = (s['review'] ?? {}) as Record<string, number | null>;
    return ok({
      levels: ((s['levels'] ?? []) as { field_id: string; level_code: string; level_rank: number }[]).map((l) => ({ fieldId: l.field_id, levelCode: l.level_code, levelRank: l.level_rank })),
      engagements: ((s['engagements'] ?? []) as { field_id: string | null; completed: number }[]).map((e) => ({ fieldId: e.field_id, completed: e.completed })),
      reviewN: Number(review['review_n'] ?? 0),
      agreementBps: review['agreement_weighted_bps'] ?? null,
      challengesUpheld: Number(review['challenges_upheld'] ?? 0),
      challengesReversed: Number(review['challenges_reversed'] ?? 0),
      qualifications: Number(s['qualifications'] ?? 0),
    });
  },
});

function item(a: ApplicationRow) {
  return {
    applicationId: a.id,
    practitionerId: a.practitioner_id,
    fieldId: a.field_id,
    targetLevelCode: a.target_level_code,
    status: a.status,
    submittedAt: a.created_at,
    decisionDueOn: a.decision_due_on,
    assignedDeciderUserId: a.assigned_decider_user_id,
    calibrationRoundId: a.calibration_round_id,
    criteriaSnapshot: a.criteria_snapshot as never[],
    lockVersion: a.lock_version,
  };
}

export const listPromotionQueue = defineQuery(ListPromotionQueue, {
  authorize: (actor) => actor.kind === 'staff' || actor.kind === 'practitioner',
  handler: async (ctx, input) => {
    const rows = input.scope === 'all' && ctx.actor.kind === 'staff' ? await listApplications(ctx.tx, { open: true }) : await listApplications(ctx.tx, { deciderUserId: ctx.actor.userId as string, open: true });
    return ok(rows.map(item));
  },
});

export const getPromotionApplication = defineQuery(GetPromotionApplication, {
  authorize: (actor) => actor.kind === 'staff' || actor.kind === 'practitioner',
  handler: async (ctx, input) => {
    const a = await findApplication(ctx.tx, input.applicationId);
    if (!a) return fail(RECORD_ERRORS.notFound);
    return ok({ ...item(a), outcome: a.outcome, declineReasons: (a.decline_reasons ?? null) as Record<string, unknown>[] | null, decidedAt: a.decided_at });
  },
});

export const exportPractitionerData = defineQuery(ExportPractitionerData, {
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const p = input.practitionerId;
    const levels = (await listAssignments(ctx.tx, p)).map((a) => ({ ...a, level_code: isLevelCode(a.level_code) ? (a.level_code as LevelCode) : a.level_code }));
    return ok({
      parts: {
        record_entries: await listAllVersions(ctx.tx, p),
        level_history: levels,
        letters: await listSignedLetters(ctx.tx, p),
        letter_requests: (await listRequests(ctx.tx, { practitionerId: p })).map(({ addressee_text_sha256: _a, emphasis_text_sha256: _e, note_to_signer_sha256: _n, decline_text_sha256: _d, ...r }) => r),
        share_links: (await listLinks(ctx.tx, p)).map(({ token_ciphertext: _t, ...l }) => l),
        verify_codes: (await listCodesForPractitioner(ctx.tx, p)).map(({ signature: _s, ...c }) => c),
        verify_lookup_counts: await lookupCountsForPractitioner(ctx.tx, p),
        pdf_file_ids: (await listSnapshots(ctx.tx, p)).map((s) => s.file_id).filter((x) => x !== null),
      },
    });
  },
});

export const listRecordDescriptions = defineQuery(ListRecordDescriptions, {
  authorize: (actor) => actor.kind === 'lab_member' || actor.kind === 'staff',
  handler: async (ctx, input) =>
    ok(
      (await listDescriptionsForEngagements(ctx.tx, input.labOrgId, input.engagementIds ?? null)).map((d) => ({
        descriptionId: d.id,
        engagementId: d.engagement_id,
        versionNo: d.version_no,
        kind: d.kind,
        status: d.status,
        title: d.title,
        sectorLabel: d.sector_label,
        scopeNote: d.scope_note,
        namedCreditAllowed: d.named_credit_allowed,
        clientDisplayName: d.client_display_name,
        approvalDueOn: d.approval_due_on,
        lockVersion: d.lock_version,
      })),
    ),
});
