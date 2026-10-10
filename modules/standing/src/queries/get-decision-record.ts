import { GetDecisionRecord, type DecisionRecordCard } from '@pantheons/contracts/standing';
import { defineQuery, formatTypedId, ok, parseTypedId } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import { citationsOf, companionText, findDecisionRecord, reversalsOf } from '../infra/decision-repo';

/**
 * The practitioner's masked card (18 §5.2, §6.2 practitioner_decision_records_v): ref, action, reason, role (never a
 * name here, D-40), commitments, review route, reversal links and visible evidence; no reasoning text or internal facts.
 */
async function practitionerCard(tx: DbTransaction, by: { id: string } | { ref: string }): Promise<DecisionRecordCard | null> {
  const sql = sqlOf(tx);
  const rows = await sql<{ id: string; ref: string; action: string; reason_code: string; reason_code_version_no: number; recorded_at: string; actor_kind: string; actor_role: string | null; subject_type: string; subject_id: string; case_type: string | null; case_id: string | null; commitments: string[]; snapshot_sha256: string | null; review_route_type: string | null; review_sla_code: string | null; reverses_dr_id: string | null; reversal_kind: string | null }[]>`
    select id, ref, action, reason_code, reason_code_version_no, to_char(recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as recorded_at, actor_kind, actor_role,
           subject_type, subject_id, case_type, case_id, commitments, snapshot_sha256::text as snapshot_sha256, review_route_type, review_sla_code, reverses_dr_id, reversal_kind
      from standing.practitioner_decision_records() where ${'id' in by ? sql`id = ${by.id}` : sql`ref = ${by.ref}`}`;
  const r = rows[0];
  if (!r) return null;
  const all = await sql<{ id: string; ref: string; reverses_dr_id: string | null; reversal_kind: string | null }[]>`select id, ref, reverses_dr_id, reversal_kind from standing.practitioner_decision_records()`;
  const visible = await citationsOf(tx, 'decision_record', r.id, true).catch(() => []);
  // The snapshot is what this practitioner was told, so their own card carries its text (18 §4.2), not only its hash.
  const snapshotText = r.snapshot_sha256 ? await companionText(tx, r.snapshot_sha256).catch(() => null) : null;
  return {
    decisionRecordId: formatTypedId('dcr', r.id), ref: r.ref, action: r.action, producerModule: '', reasonCode: r.reason_code, reasonCodeVersionNo: r.reason_code_version_no,
    actorKind: r.actor_kind, actorRole: r.actor_role, hasSecondApprover: false, secondApproverRole: null, subject: { type: r.subject_type, id: r.subject_id },
    case: r.case_type && r.case_id ? { type: r.case_type, id: r.case_id } : null, commitments: r.commitments,
    reviewRoute: r.review_route_type && r.review_sla_code ? { type: r.review_route_type, slaCode: r.review_sla_code } : null,
    reversesDrRef: r.reverses_dr_id ? (all.find((x) => x.id === r.reverses_dr_id)?.ref ?? null) : null, reversalKind: r.reversal_kind,
    reversedBy: all.filter((x) => x.reverses_dr_id === r.id).map((x) => ({ ref: x.ref, reversalKind: x.reversal_kind ?? 'reverse' })),
    authorisedByDrRef: null, recordedAt: r.recorded_at as DecisionRecordCard['recordedAt'], reasoning: null, reasoningErased: false, snapshotSha256: r.snapshot_sha256, snapshotText,
    evidence: visible.map((c) => ({ evidenceItemId: formatTypedId('evd', c.evidence_item_id), position: c.position, visible: true, redactionReasonCode: null, source: c.source, mediaKind: c.media_kind, contentSha256: c.content_sha256 })),
    chain: null,
  };
}

const REF = /^DR-\d{4}-\d{2}-\d{2}-\d{6}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `GetDecisionRecord` (18 §5.2). Staff (`decision_records:read`, client scope) and jobs see the full card with the
 * reasoning; lab members with `audit:read` see tenant DRs that name no practitioner, without reasoning. Rows the
 * actor may not read come back as null (RLS), never as an error that confirms they exist.
 */
export const getDecisionRecord = defineQuery(GetDecisionRecord, {
  authorize: (actor) => actor.kind === 'staff' || actor.kind === 'system' || actor.kind === 'lab_member' || actor.kind === 'practitioner',
  handler: async (ctx, input) => {
    const raw = input.decisionRecord;
    const typed = parseTypedId(raw, 'dcr');
    const by = REF.test(raw) ? { ref: raw } : typed ? { id: typed.uuid as string } : UUID.test(raw) ? { id: raw.toLowerCase() } : null;
    if (!by) return ok(null);
    if (ctx.actor.kind === 'practitioner') return ok(await practitionerCard(ctx.tx, by));
    const r = await findDecisionRecord(ctx.tx, by);
    if (!r) return ok(null);
    const staffView = ctx.actor.kind === 'staff' || ctx.actor.kind === 'system';
    const reasoning = staffView ? await companionText(ctx.tx, r.reasoning_sha256) : null;
    // A-25 shows "what the practitioner was told" beside the reasoning, so the snapshot text is on every audience's
    // card (it is the practitioner's own notice; the reasoning above stays staff-only).
    const snapshotText = r.snapshot_sha256 ? await companionText(ctx.tx, r.snapshot_sha256) : null;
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
      snapshotText,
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
