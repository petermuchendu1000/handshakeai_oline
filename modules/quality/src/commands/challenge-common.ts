/**
 * Assignment of the second Referee (16 §4.3 steps 2–3, rule set R-CH-1; C10, Q-INV-2). Shared by SubmitChallenge
 * (auto-assignment in the same transaction) and AssignSecondReferee. Conflict sources that cannot be read fail
 * closed: the challenge stays `submitted`, the clock keeps running and the QA lead is alerted (A-14).
 */
import { ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { QualityChallengeAssigned } from '@pantheons/contracts/quality';
import { conflictExclusions, pickSecondReferee, type Candidate } from '../domain/challenge';
import { underLoadCap } from '../domain/review';
import { drawHex } from '../domain/sampling';
import { assessmentById } from '../infra/assessments';
import { chainRefereeIds, challengeById, clockFacts, openAssignmentCounts, setChallengeStatus, type ChallengeRow } from '../infra/challenges';
import { adjudicationsOf } from '../infra/gold';
import { activeQualificationsInFields } from '../infra/referees';
import { decisiveStartedSince, reviewById } from '../infra/reviews';
import type { Sql } from '../infra/sql';
import { callUpstream, StaffingListReferralLinks, StandingGetConflictExclusions } from '../infra/upstream';
import { qualityPorts } from '../runtime';
import { param, qfail, tid } from './common';

export type AssignOutcome = { assigned: true; practitionerId: string; rule: string } | { assigned: false; reason: string };

export async function exclusionsFor(ctx: CommandContext, w: DbTransaction, c: ChallengeRow): Promise<Result<{ practitioner_id: string; rule: string }[]>> {
  let originalRefereeId: string | null = null;
  let chain: string[] = [];
  let authorId = c.practitionerId;
  if (c.subjectType === 'review' && c.reviewId) {
    const review = await reviewById(w, c.reviewId);
    if (!review) return qfail('notFound');
    originalRefereeId = review.refereePractitionerId;
    authorId = review.authorPractitionerId;
    chain = await chainRefereeIds(w, review.assessmentId);
  }
  const adjudicators = c.goldItemId ? (await adjudicationsOf(w, [c.goldItemId])).map((a) => a.adjudicatorPractitionerId).filter((x): x is string => x !== null) : [];
  const declared = await callUpstream(ctx.query, ctx.tx, StandingGetConflictExclusions, { caseType: 'challenge', caseId: c.id, subjectPractitionerId: authorId });
  if (!declared.ok) return declared;
  const referrals = await callUpstream(ctx.query, ctx.tx, StaffingListReferralLinks, { practitionerId: authorId });
  if (!referrals.ok) return referrals;
  return ok(conflictExclusions({
    authorPractitionerId: authorId,
    originalRefereeId,
    chainRefereeIds: chain,
    coAuthorIds: [],
    declaredConflictIds: declared.value.map((d) => d.practitionerId),
    referralPartnerIds: referrals.value.map((r) => r.practitionerId),
    resultDeciderIds: [],
    adjudicatorIds: adjudicators,
  }));
}

/** Tries to assign; returns why not when nobody is eligible or a conflict source is unavailable. */
export async function tryAssign(ctx: CommandContext, sql: Sql, w: DbTransaction, challengeId: string, explicit: string | null): Promise<Result<AssignOutcome>> {
  const c = await challengeById(w, challengeId, true);
  if (!c || c.status !== 'submitted') return qfail('invalidTransition');
  const excl = await exclusionsFor(ctx, w, c);
  if (!excl.ok) return ok({ assigned: false, reason: excl.error.code });
  const merged = [...excl.value, ...c.conflictExclusions.filter((x) => !excl.value.some((e) => e.practitioner_id === x.practitioner_id))];
  const excluded = new Set(merged.map((e) => e.practitioner_id));
  const quals = await activeQualificationsInFields(w, [c.fieldId]);
  const counts = await openAssignmentCounts(w, quals.map((q) => q.practitionerId));
  const keys = qualityPorts().samplingKeys;
  const since = new Date(new Date(ctx.now).getTime() - 86400000).toISOString();
  const candidates: Candidate[] = [];
  for (const q of quals) {
    let cap = q.loadCapPerDay;
    if (cap === null) {
      const p = await param(ctx, 'quality.referee_challenge_daily_cap');
      cap = p.ok ? p.value : Number.MAX_SAFE_INTEGER;
    }
    candidates.push({
      practitionerId: q.practitionerId,
      qualificationFieldId: q.fieldId,
      levelSource: q.levelSource,
      openChallengeAssignments: counts.get(q.practitionerId) ?? 0,
      underLoadCap: underLoadCap(await decisiveStartedSince(w, q.practitionerId, since), cap),
      tieDraw: drawHex(keys, keys.currentVersion() ?? 1, 'chal', `${c.id}|${q.practitionerId}`) ?? q.practitionerId,
    });
  }
  const pool = explicit ? candidates.filter((x) => x.practitionerId === explicit) : candidates;
  const pick = pickSecondReferee(pool, excluded, c.fieldId, null);
  if (!pick) return ok({ assigned: false, reason: 'QUALITY.NO_ELIGIBLE_SECOND_REFEREE' });
  const note = pick.rule === 'same_field' ? null : `Decided under the ${pick.rule.replace('_', ' ')} rule because no eligible Referee in the field was free.`;
  const moved = await setChallengeStatus(sql, c.id, ['submitted'], 'assigned', { assignedAt: ctx.now, secondReferee: pick.practitionerId, assignmentRule: pick.rule, assignmentNote: note, conflictExclusions: merged });
  if (!moved) return qfail('invalidTransition');
  const clock = await clockFacts(w, c.slaClockId);
  const e = await ctx.emit(QualityChallengeAssigned, { challenge_id: tid('chl', c.id), assignment_rule: pick.rule, decision_due_at: clock.dueAt ?? ctx.now }, { aggregateId: c.id, tenantId: c.labOrgId, subjectPractitionerId: c.practitionerId });
  if (!e.ok) return e;
  return ok({ assigned: true, practitionerId: pick.practitionerId, rule: pick.rule });
}

export async function assessmentOfChallenge(w: DbTransaction, c: ChallengeRow) {
  if (!c.reviewId) return null;
  const review = await reviewById(w, c.reviewId);
  return review ? { review, assessment: await assessmentById(w, review.assessmentId, true) } : null;
}
