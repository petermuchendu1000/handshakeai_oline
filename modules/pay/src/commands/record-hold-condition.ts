/**
 * pay.RecordHoldCondition (17 §5.4; 35 R-095, R-097): the facts 18's and 25's events give pay, kept in pay's own
 * append-only `hold_conditions` so the database can gate forfeiture and activation without reading other modules:
 * a fraud finding with the lines it names, an appeal decision with the held lines its findings cover, and the closing
 * of a hold's basis. Subscribers only record facts; the consequential releases run in `pay.enforce_hold_limits`
 * (a job, whose DRs are bound to its command) within one interval (X4). Idempotent by source event.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPayJobOrConsumer } from '../domain/authz';
import { q } from '../infra/db';
import { guarded } from './_shared';
import { recordHoldCondition } from './_holds';

const uuid = z.uuid();

export const RecordHoldCondition = defineCommand({
  name: 'pay.RecordHoldCondition',
  input: z.object({
    kind: z.enum(['fraud_finding_recorded', 'appeal_decided', 'basis_closed']),
    practitionerId: uuid.nullable().default(null),
    basisType: z.enum(['account_review', 'ts_case', 'pay_dispute', 'review']).nullable().default(null),
    basisId: uuid.nullable().default(null),
    withFraudFinding: z.boolean().default(false),
    fraudFindingId: uuid.nullable().default(null),
    fraudFindingDrId: uuid.nullable().default(null),
    appealId: uuid.nullable().default(null),
    appealOutcome: z.enum(['upheld', 'partly_upheld', 'overturned']).nullable().default(null),
    appealDrId: uuid.nullable().default(null),
    coveredLineIds: z.array(uuid).default([]),
    sourceEventId: uuid,
  }),
  output: z.object({ recorded: z.boolean(), holdsAffected: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isPayJobOrConsumer(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      let practitionerId = input.practitionerId;
      let covered = input.coveredLineIds;
      let holds: { id: string; practitioner_id: string }[] = [];
      if (input.kind === 'basis_closed' && input.basisType && input.basisId) {
        holds = await q(ctx.tx)<{ id: string; practitioner_id: string }[]>`select id, practitioner_id from pay.holds where basis_type = ${input.basisType} and basis_id = ${input.basisId}`;
        practitionerId ??= holds[0]?.practitioner_id ?? null;
      }
      if (input.kind === 'appeal_decided' && covered.length === 0 && input.fraudFindingId) {
        // An upheld appeal on a fraud finding covers the lines that finding named (35 R-097).
        const f = await q(ctx.tx)<{ covered_pay_line_ids: string[]; practitioner_id: string }[]>`select covered_pay_line_ids, practitioner_id from pay.hold_conditions where kind = 'fraud_finding_recorded' and fraud_finding_id = ${input.fraudFindingId} limit 1`;
        covered = f[0]?.covered_pay_line_ids ?? [];
        practitionerId ??= f[0]?.practitioner_id ?? null;
      }
      if (practitionerId === null && covered.length > 0) {
        const l = await q(ctx.tx)<{ practitioner_id: string }[]>`select practitioner_id from pay.pay_lines where id = ${covered[0] ?? null}`;
        practitionerId = l[0]?.practitioner_id ?? null;
      }
      if (practitionerId === null) return ok({ recorded: false, holdsAffected: 0 });
      if (input.kind === 'fraud_finding_recorded' && (covered.length === 0 || input.fraudFindingDrId === null)) return ok({ recorded: false, holdsAffected: 0 });
      if (input.kind === 'appeal_decided' && (input.appealId === null || input.appealDrId === null || input.appealOutcome === null)) return ok({ recorded: false, holdsAffected: 0 });
      const pid = practitionerId;
      return ctx.asWriter('pay', async (w) => {
        const recorded = await recordHoldCondition(w, {
          kind: input.kind, practitionerId: pid, basisType: input.basisType, basisId: input.basisId, withFraudFinding: input.withFraudFinding,
          fraudFindingId: input.fraudFindingId, fraudFindingDrId: input.fraudFindingDrId, appealId: input.appealId, appealOutcome: input.appealOutcome,
          appealDrId: input.appealDrId, coveredLineIds: covered, sourceEventId: input.sourceEventId,
        });
        return ok({ recorded, holdsAffected: holds.length });
      });
    }),
});
