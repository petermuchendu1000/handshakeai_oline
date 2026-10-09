import { GetReviewableDecision } from '@pantheons/contracts/standing';
import { defineQuery, formatTypedId, ok } from '@pantheons/kernel';
import { appealSubjectForDr } from '../domain/appeals';
import { appealsOfSubject, practitionerTexts } from '../infra/case-repo';
import { ownDecisionRecord } from '../infra/subject-repo';
import { isPractitioner } from '../commands/authorize';
import { uuidOf } from '../commands/shared';
import { appealSummaryOf } from './views';

/** `GetReviewableDecision` (18 §5.2): the practitioner's own DR (never another's), its snapshot and review route. */
export const getReviewableDecision = defineQuery(GetReviewableDecision, {
  authorize: (actor) => isPractitioner(actor),
  handler: async (ctx, input) => {
    const id = uuidOf(input.decisionRecordId);
    const dr = id ? await ownDecisionRecord(ctx.tx, id) : null;
    if (!dr) return ok(null);
    const subjectType = appealSubjectForDr(dr.subject_type);
    const open = subjectType ? (await appealsOfSubject(ctx.tx, subjectType, dr.subject_id)).find((a) => a.status !== 'withdrawn' && a.status !== 'decided') ?? null : null;
    const texts = await practitionerTexts(ctx.tx, [dr.snapshot_sha256]);
    return ok({
      decisionRecordId: formatTypedId('dcr', dr.id), ref: dr.ref, action: dr.action, reasonCode: dr.reason_code, recordedAt: dr.recorded_at, actorRole: dr.actor_role,
      snapshotText: dr.snapshot_sha256 ? (texts.get(dr.snapshot_sha256) ?? null) : null,
      reviewRoute: dr.review_route_type && dr.review_sla_code ? { type: dr.review_route_type, slaCode: dr.review_sla_code } : null,
      appealSubjectType: subjectType, openAppeal: open ? appealSummaryOf(open) : null,
    });
  },
});
