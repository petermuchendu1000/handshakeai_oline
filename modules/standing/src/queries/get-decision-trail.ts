import { GetDecisionTrail } from '@pantheons/contracts/standing';
import { defineQuery, ok, toUuid } from '@pantheons/kernel';
import { auditRowsFor, decisionsFor } from '../infra/decision-repo';

/** `GetDecisionTrail` (18 §5.2, Ops §0.3 audit drawer): DRs of an object or case merged with readable audit rows. */
export const getDecisionTrail = defineQuery(GetDecisionTrail, {
  authorize: (actor) => actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx, input) => {
    const target = 'subject' in input ? { subject: { type: input.subject.type, id: toUuid(input.subject.id) } } : { case: { type: input.case.type, id: toUuid(input.case.id) } };
    const drs = await decisionsFor(ctx.tx, target);
    const objectRef = 'subject' in target ? target.subject : target.case;
    const audits = await auditRowsFor(ctx.tx, objectRef.type, objectRef.id);
    const entries = [
      ...drs.map((d) => ({ kind: 'decision' as const, at: d.recorded_at, ref: d.ref, action: d.action, reasonCode: d.reason_code, actorKind: d.actor_kind, actorRole: d.actor_role, reversesDrRef: d.reverses_ref })),
      ...audits.map((a) => ({ kind: 'audit' as const, at: a.recorded_at, action: a.action, objectType: a.object_type, actorKind: a.actor_kind })),
    ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    return ok({ entries: entries as never });
  },
});
