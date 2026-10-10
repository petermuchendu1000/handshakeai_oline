'use server';

import { randomUUID } from 'node:crypto';
import { AcceptFinding, AddAppealInformation, RecordOutcomeFeedback } from '@pantheons/standing';
import { requireActor } from '@/server/actor';
import { runCommand } from '@/server/composition';
import { finish, str } from '../../_lib/server';

/** E-41 "Accept the finding": opens a default review in the practitioner's favour-neutral path; never forfeits pay. */
export async function acceptFindingAction(formData: FormData): Promise<void> {
  const accountReviewId = str(formData, 'accountReviewId');
  const { actor } = await requireActor(`/standing/reviews/${accountReviewId}`);
  const result = await runCommand(AcceptFinding, actor, { accountReviewId, confirmed: true, idempotencyKey: randomUUID() });
  await finish(result, actor, `/standing/reviews/${accountReviewId}`, 'E-41', 'accepted');
}

/** E-41 "Add information": a reply on the review thread while a decision is pending. */
export async function addInformationAction(formData: FormData): Promise<void> {
  const accountReviewId = str(formData, 'accountReviewId');
  const body = str(formData, 'body');
  const { actor } = await requireActor(`/standing/reviews/${accountReviewId}`);
  const result = await runCommand(AddAppealInformation, actor, { thread: { type: 'account_review', id: accountReviewId }, body, idempotencyKey: randomUUID() });
  await finish(result, actor, `/standing/reviews/${accountReviewId}`, 'E-41', 'added');
}

/** E-43 "Was this explained clearly?": clarity feedback on the outcome, never the decision itself. */
export async function recordOutcomeFeedbackAction(formData: FormData): Promise<void> {
  const appealId = str(formData, 'appealId');
  const subjectKey = str(formData, 'subjectKey');
  const clarityScore = Number(str(formData, 'clarityScore'));
  const comment = str(formData, 'comment');
  const { actor } = await requireActor(`/standing/reviews/${subjectKey}/outcome`);
  const result = await runCommand(RecordOutcomeFeedback, actor, { appealId, clarityScore, ...(comment ? { comment } : {}) });
  await finish(result, actor, `/standing/reviews/${subjectKey}/outcome`, 'E-43', 'feedback');
}
