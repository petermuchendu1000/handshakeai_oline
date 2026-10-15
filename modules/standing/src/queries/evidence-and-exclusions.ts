import { ExportPractitionerData, GetConflictExclusions, GetEvidenceItem, GetEvidenceVisibility } from '@pantheons/contracts/standing';
import { defineQuery, fail, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { accountReview, accountReviewsOf, appealsOf, exclusionsOf, restrictionsOf, reviewReasons, standingEventsOf } from '../infra/case-repo';
import { citationsOf } from '../infra/decision-repo';
import { staffCan, staffCanReadCaseExclusions } from '../infra/staff-repo';
import { uuidOf } from '../commands/shared';

/**
 * `GetEvidenceItem` (18 §5.2): practitioner (visible citations on own cases, by RLS) or staff with `evidence:read`.
 *
 * The staff check is a second lock on the same door, not the only one: the `standing.evidence_items` select policy
 * already requires `app.staff_can('evidence:read', lab_org_id)` (18 §6.1), so a staff member without the grant was
 * never shown a row. Without the explicit check that reads back as `null` — "no such evidence" — which tells a
 * reviewer who has lost a grant that the item is gone rather than that they may not see it. `evidence:read` belongs
 * to ts_investigator, ts_lead, appeals_reviewer, appeals_lead and legal_approver.
 */
export const getEvidenceItem = defineQuery(GetEvidenceItem, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'staff',
  handler: async (ctx, input) => {
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'evidence:read'))) return fail({ code: 'STANDING.FORBIDDEN', category: 'forbidden' });
    const id = uuidOf(input.evidenceItemId);
    if (!id) return ok(null);
    const rows = await sqlOf(ctx.tx)<{ id: string; media_kind: string; source: string; captured_at: string; content_sha256: string; file_id: string }[]>`
      select id, media_kind, source, to_char(captured_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as captured_at, content_sha256::text as content_sha256, file_id
        from standing.evidence_items where id = ${id}`;
    const e = rows[0];
    if (!e) return ok(null);
    // The short-lived URL comes from 26's IssueSignedUrl (not registered yet): null until then.
    return ok({ evidenceItemId: formatTypedId('evd', e.id), mediaKind: e.media_kind, source: e.source, capturedAt: e.captured_at, contentSha256: e.content_sha256, description: null, fileId: e.file_id, signedUrl: null });
  },
});

/**
 * `GetConflictExclusions(caseType, caseId)` (35 R-085): jobs of 12, 16, 17 and 24, and the staff who decide the
 * case.
 *
 * The permission comes from the case type, not from one hard-coded name
 * (`standing.conflict_case_types.read_permissions`, 18 §4.4). It used to be `appeals:read` for every type, and a
 * vetting reviewer holds none, so 12's whole conflict check was answered `FORBIDDEN` — `dependency` in 12, which
 * refuses the decision. Registering 12's case types without this would have moved the refusal from 18's input
 * validation to 18's authorisation and changed nothing a reviewer can see.
 *
 * A **practitioner** caller reads only the rows that exclude themselves: 12's Referee grader issues a
 * qualification result as a practitioner actor and all it may ask is "am I excluded from this case". The other
 * names on a case are staff-scoped (18 §4.4 step 4, principle 4) — the RLS policy enforces the same split, so
 * this is a second lock on the same door, not the only one.
 */
export const getConflictExclusions = defineQuery(GetConflictExclusions, {
  authorize: (actor) => actor.kind === 'system' || actor.kind === 'staff' || (actor.kind === 'practitioner' && actor.userId !== null),
  handler: async (ctx, input) => {
    const id = uuidOf(input.caseId);
    if (!id) return ok([]);
    if (ctx.actor.kind === 'staff' && !(await staffCanReadCaseExclusions(ctx.tx, input.caseType))) return fail({ code: 'STANDING.FORBIDDEN', category: 'forbidden' });
    const rows = await exclusionsOf(ctx.tx, input.caseType, id);
    const mine = ctx.actor.kind === 'practitioner' ? rows.filter((x) => x.excluded_user_id === ctx.actor.userId) : rows;
    return ok(mine.map((x) => ({ userId: x.excluded_user_id, rule: x.rule, sourceRefType: x.source_ref_type, sourceRefId: x.source_ref_id })));
  },
});

/** `GetEvidenceVisibility` (35 R-109; A-22): staff scoped, not excluded (RLS on the review). */
export const getEvidenceVisibility = defineQuery(GetEvidenceVisibility, {
  authorize: (actor) => actor.kind === 'staff',
  handler: async (ctx, input) => {
    const id = uuidOf(input.accountReviewId);
    const review = id ? await accountReview(ctx.tx, id) : null;
    if (!review) return ok([]);
    const out: { reasonPosition: number; evidenceItemId: string; visible: boolean; redactionReasonCode: string | null }[] = [];
    for (const r of await reviewReasons(ctx.tx, review.id)) {
      for (const c of await citationsOf(ctx.tx, 'account_review_reason', r.id)) out.push({ reasonPosition: r.position, evidenceItemId: formatTypedId('evd', c.evidence_item_id), visible: c.is_practitioner_visible, redactionReasonCode: c.redaction_reason_code });
    }
    return ok(out);
  },
});

/** `ExportPractitionerData` (10 exporter registry, 34 §9.4; 35 R-125): structure only (texts come with the practitioner's own E-49 view). */
export const exportPractitionerData = defineQuery(ExportPractitionerData, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const pid = uuidOf(input.practitionerId);
    if (!pid) return ok({ module: 'standing' as const, parts: {} });
    const [reviews, restrictions, appeals, events, drs] = await Promise.all([
      accountReviewsOf(ctx.tx, pid), restrictionsOf(ctx.tx, pid, false), appealsOf(ctx.tx, pid), standingEventsOf(ctx.tx, pid, 1000),
      sqlOf(ctx.tx)<Record<string, unknown>[]>`select ref, action, reason_code, to_char(recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as recorded_at, actor_role, subject_type, review_route_type from standing.decision_records where subject_practitioner_id = ${pid} order by recorded_at`,
    ]);
    return ok({ module: 'standing' as const, parts: {
      decision_records: drs,
      account_reviews: reviews.map((r) => ({ ref: r.ref, kind: r.kind, category: r.category, status: r.status, opened_at: r.opened_at, respond_by_at: r.respond_by_at, outcome: r.outcome, decided_at: r.decided_at })),
      restrictions: restrictions.map((r) => ({ scope: r.scope, kind: r.kind, status: r.status, effective_from: r.effective_from, review_on: r.review_on, lifted_at: r.lifted_at })),
      appeals: appeals.map((a) => ({ ref: a.ref, subject_type: a.subject_type, origin: a.origin, level: a.review_level, status: a.status, submitted_at: a.submitted_at, decision_due_at: a.decision_due_at })),
      standing_events: events.map((e) => ({ event_type: e.event_type, occurred_at: e.occurred_at, outcome_code: e.outcome_code })),
    } });
  },
});
