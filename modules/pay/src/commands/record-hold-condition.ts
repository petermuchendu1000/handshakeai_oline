/**
 * pay.RecordHoldCondition (17 §5.4; 35 R-095, R-097): the facts 18's and 25's events give pay, kept in pay's own
 * append-only `hold_conditions` so the database can gate forfeiture and activation without reading other modules:
 * a fraud finding with the lines it names, an appeal decision with the held lines its findings cover, and the closing
 * of a hold's basis. Subscribers only record facts; the consequential releases run in `pay.enforce_hold_limits`
 * (a job, whose DRs are bound to its command) within one interval (X4). Idempotent by source event.
 *
 * Which facts come from where matters, because neither 18 nor 25 carries a fraud finding's *entity* id to pay:
 * `standing.appeal.decided` carries `fraud_finding_dr_id` (18 §5.3; the Decision Record is 18's own currency) and
 * `standing.account_review.decided` / `ops.case.closed` carry no fraud key at all. Pay already holds the join —
 * `pay.on_fraud_finding_recorded` writes the finding id, its DR id and the lines it covers — so the finding is
 * resolved here, out of pay's own append-only table, rather than guessed from a payload key that does not exist.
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
      let fraudFindingId = input.fraudFindingId;
      let withFraudFinding = input.withFraudFinding;
      let holds: { id: string; practitioner_id: string }[] = [];
      if (input.kind === 'basis_closed' && input.basisType && input.basisId) {
        holds = await q(ctx.tx)<{ id: string; practitioner_id: string }[]>`select id, practitioner_id from pay.holds where basis_type = ${input.basisType} and basis_id = ${input.basisId}`;
        practitionerId ??= holds[0]?.practitioner_id ?? null;
        // `pay.hold_basis_closed` auto-releases only a basis that closed *without* a fraud finding (X4), so this flag
        // decides whether the money is released or stays held for forfeiture. Neither closing event carries it, and
        // pay must not invent it: it is true when a finding of pay's own, not since reversed, names a line this
        // basis holds (35 R-097; the same "not reversed" join as `_adjust.ts` and `forfeit-held-lines.ts`).
        const f = await q(ctx.tx)<{ with_fraud: boolean }[]>`
          select exists (
            select 1 from pay.hold_conditions c
             where c.kind = 'fraud_finding_recorded'
               and c.covered_pay_line_ids && (select coalesce(array_agg(hl.pay_line_id), '{}'::uuid[]) from pay.hold_lines hl
                                               join pay.holds h on h.id = hl.hold_id
                                              where h.basis_type = ${input.basisType} and h.basis_id = ${input.basisId})
               and not exists (select 1 from pay.hold_conditions r where r.kind = 'fraud_finding_reversed' and r.fraud_finding_id = c.fraud_finding_id)
          ) as with_fraud`;
        withFraudFinding = withFraudFinding || (f[0]?.with_fraud ?? false);
      }
      if (input.kind === 'appeal_decided' && fraudFindingId === null && input.fraudFindingDrId !== null) {
        // 18 names the fraud finding by its Decision Record; pay stored both when 25 recorded the finding.
        const f = await q(ctx.tx)<{ fraud_finding_id: string | null }[]>`select fraud_finding_id from pay.hold_conditions where kind = 'fraud_finding_recorded' and fraud_finding_dr_id = ${input.fraudFindingDrId} limit 1`;
        fraudFindingId = f[0]?.fraud_finding_id ?? null;
      }
      if (input.kind === 'appeal_decided' && covered.length === 0 && fraudFindingId) {
        // An upheld appeal on a fraud finding covers the lines that finding named (35 R-097).
        const f = await q(ctx.tx)<{ covered_pay_line_ids: string[]; practitioner_id: string }[]>`select covered_pay_line_ids, practitioner_id from pay.hold_conditions where kind = 'fraud_finding_recorded' and fraud_finding_id = ${fraudFindingId} limit 1`;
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
          kind: input.kind, practitionerId: pid, basisType: input.basisType, basisId: input.basisId, withFraudFinding,
          fraudFindingId, fraudFindingDrId: input.fraudFindingDrId, appealId: input.appealId, appealOutcome: input.appealOutcome,
          appealDrId: input.appealDrId, coveredLineIds: covered, sourceEventId: input.sourceEventId,
        });
        return ok({ recorded, holdsAffected: holds.length });
      });
    }),
});
