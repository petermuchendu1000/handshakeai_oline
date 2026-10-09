/**
 * Item verdict finalisation (16 §4.4): from the accepted final revisions, by the consensus rules of `AGR-1`, or by an
 * adjudication / escalation review; a change after delivery inserts a new version that supersedes the current one
 * (Q-INV-18); 21 decides batch supersession on `quality.item.finalised`.
 */
import { ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { QualityItemFinalised } from '@pantheons/contracts/quality';
import { canonicalJson } from '../domain/agreement';
import { consensus, type AcceptedVerdict } from '../domain/consensus';
import { acceptedRevisions, currentVerdict, insertVerdict, observationUnitsForSubmissions } from '../infra/verdicts';
import type { Sql } from '../infra/sql';
import { param, tid } from './common';

export type FinaliseOutcome =
  | { kind: 'finalised'; itemVerdictId: string; versionNo: number; howReached: string }
  | { kind: 'unchanged' }
  | { kind: 'needs_adjudication'; units: string[] }
  | { kind: 'no_accepted_revision' };

export async function finaliseItem(
  ctx: CommandContext,
  sql: Sql,
  w: DbTransaction,
  itemId: string,
  reason: 'initial' | 'challenge_outcome' | 'reference_correction' | 'lab_issue_rework',
  decided?: { values: Record<string, string | number>; howReached: 'referee' | 'escalated'; reviewId: string },
): Promise<Result<FinaliseOutcome>> {
  const accepted = await acceptedRevisions(w, itemId);
  if (accepted.length === 0) return ok({ kind: 'no_accepted_revision' });
  const first = accepted[0] as (typeof accepted)[number];
  if (!first.labOrgId) return ok({ kind: 'no_accepted_revision' });
  let values: Record<string, string | number>;
  let howReached: string;
  let decidingReviewId: string | null = null;
  if (decided) {
    values = decided.values;
    howReached = decided.howReached;
    decidingReviewId = decided.reviewId;
  } else {
    const spread = await param(ctx, 'quality.ordinal_consensus_steps');
    if (!spread.ok) return spread;
    const units = await observationUnitsForSubmissions(w, accepted.map((a) => a.submissionId));
    const verdicts: AcceptedVerdict[] = accepted.map((a) => ({ submissionId: a.submissionId, units: units.filter((u) => u.submissionId === a.submissionId) }));
    // [decided in build] interval tolerance 0 (AGR-1 names no value): any interval spread goes to adjudication.
    const c = consensus(verdicts, { ordinalMaxSpreadSteps: spread.value, intervalTolerance: 0 });
    if (c.kind === 'none') return ok({ kind: 'no_accepted_revision' });
    if (c.kind === 'adjudicate') return ok({ kind: 'needs_adjudication', units: c.disagreeingUnits });
    values = c.values;
    howReached = c.howReached;
  }
  const verdict = { ...values, rationale_submission_ids: accepted.map((a) => a.submissionId).sort() };
  const current = await currentVerdict(w, itemId);
  if (current && canonicalJson(current.verdict) === canonicalJson(verdict) && current.howReached === howReached) return ok({ kind: 'unchanged' });
  const inserted = await insertVerdict(sql, {
    labOrgId: first.labOrgId,
    itemId,
    verdict,
    howReached,
    sourceSubmissionIds: accepted.map((a) => a.submissionId).sort(),
    decidingReviewId,
    standardVersionId: first.standardVersionId,
    finalisedReason: current ? (reason === 'initial' ? 'challenge_outcome' : reason) : 'initial',
  });
  const e = await ctx.emit(QualityItemFinalised, { item_verdict_id: tid('ivd', inserted.id), item_id: tid('itm', itemId), version_no: inserted.versionNo, how_reached: howReached, supersedes_id: tid('ivd', inserted.supersedesId) }, { aggregateId: inserted.id, tenantId: first.labOrgId });
  if (!e.ok) return e;
  return ok({ kind: 'finalised', itemVerdictId: inserted.id, versionNo: inserted.versionNo, howReached });
}
