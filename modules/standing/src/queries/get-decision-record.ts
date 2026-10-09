import { GetDecisionRecord, type DecisionRecordCard } from '@pantheons/contracts/standing';
import { defineQuery, formatTypedId, ok, parseTypedId } from '@pantheons/kernel';
import { citationsOf, companionText, findDecisionRecord, reversalsOf } from '../infra/decision-repo';

const REF = /^DR-\d{4}-\d{2}-\d{2}-\d{6}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `GetDecisionRecord` (18 §5.2). Staff (`decision_records:read`, client scope) and jobs see the full card with the
 * reasoning; lab members with `audit:read` see tenant DRs that name no practitioner, without reasoning. Rows the
 * actor may not read come back as null (RLS), never as an error that confirms they exist.
 */
export const getDecisionRecord = defineQuery(GetDecisionRecord, {
  authorize: (actor) => actor.kind === 'staff' || actor.kind === 'system' || actor.kind === 'lab_member',
  handler: async (ctx, input) => {
    const raw = input.decisionRecord;
    const typed = parseTypedId(raw, 'dcr');
    const by = REF.test(raw) ? { ref: raw } : typed ? { id: typed.uuid as string } : UUID.test(raw) ? { id: raw.toLowerCase() } : null;
    if (!by) return ok(null);
    const r = await findDecisionRecord(ctx.tx, by);
    if (!r) return ok(null);
    const staffView = ctx.actor.kind === 'staff' || ctx.actor.kind === 'system';
    const reasoning = staffView ? await companionText(ctx.tx, r.reasoning_sha256) : null;
    const card: DecisionRecordCard = {
      decisionRecordId: formatTypedId('dcr', r.id),
      ref: r.ref,
      action: r.action,
      producerModule: r.producer_module,
      reasonCode: r.reason_code,
      reasonCodeVersionNo: r.reason_code_version_no,
      actorKind: r.actor_kind,
      actorRole: r.actor_role,
      hasSecondApprover: r.second_approver_user_id !== null,
      secondApproverRole: r.second_approver_role,
      subject: { type: r.subject_type, id: r.subject_id },
      case: r.case_type && r.case_id ? { type: r.case_type, id: r.case_id } : null,
      commitments: r.commitments,
      reviewRoute: r.review_route_type && r.review_sla_code ? { type: r.review_route_type, slaCode: r.review_sla_code } : null,
      reversesDrRef: r.reverses_ref,
      reversalKind: r.reversal_kind,
      reversedBy: (await reversalsOf(ctx.tx, r.id)).map((x) => ({ ref: x.ref, reversalKind: x.reversal_kind })),
      authorisedByDrRef: r.authorised_by_ref,
      recordedAt: r.recorded_at as DecisionRecordCard['recordedAt'],
      reasoning,
      reasoningErased: staffView && reasoning === null,
      snapshotSha256: r.snapshot_sha256,
      evidence: staffView
        ? (await citationsOf(ctx.tx, 'decision_record', r.id)).map((c) => ({
            evidenceItemId: formatTypedId('evd', c.evidence_item_id), position: c.position, visible: c.is_practitioner_visible,
            redactionReasonCode: c.redaction_reason_code, source: c.source, mediaKind: c.media_kind, contentSha256: c.content_sha256,
          }))
        : [],
      chain: { chainDay: r.chain_day, chainSeq: r.chain_seq, rowSha256: r.row_sha256, dayStatus: r.day_status },
    };
    return ok(card);
  },
});
