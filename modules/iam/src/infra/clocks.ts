/**
 * `platform.StartClock` as module 10 uses it: one clock, `SLA-BREAK-GLASS-REVIEW` (10 §4.5 item 4, `35`
 * R-136). IAM starts it when break-glass is taken; 25 opens the review task on `iam.break_glass.invoked`,
 * and whoever reviews stops the clock.
 */
import { sqlOf } from '@pantheons/db';
import type { ActorContext, DbTransaction } from '@pantheons/kernel';

export const BREAK_GLASS_REVIEW_CLOCK = 'SLA-BREAK-GLASS-REVIEW';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Starts the post-hoc review clock for one break-glass grant and returns its id. */
export async function startBreakGlassReviewClock(
  writer: DbTransaction,
  args: {
    readonly grantId: string;
    readonly targetHours: number;
    readonly parameterVersionRef: string;
    readonly labOrgId: string | null;
    readonly decisionRecordId: string;
    readonly actor: ActorContext;
  },
): Promise<string> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    select platform.start_clock(
      p_clock_code => ${BREAK_GLASS_REVIEW_CLOCK}, p_subject_type => 'access_grant',
      p_subject_id => ${args.grantId}::uuid, p_target_value => ${args.targetHours},
      p_parameter_version_ref => ${args.parameterVersionRef}, p_lab_org_id => ${args.labOrgId}::uuid,
      p_start_decision_record_id => ${args.decisionRecordId}::uuid,
      p_actor_kind => ${args.actor.kind === 'staff' || args.actor.kind === 'system' ? args.actor.kind : 'system'},
      p_actor_id => ${args.actor.userId}::uuid,
      p_correlation_id => ${UUID.test(args.actor.correlationId) ? args.actor.correlationId : null}::uuid) as id`;
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('iam.InvokeBreakGlass: platform.start_clock returned no clock id');
  return id;
}
