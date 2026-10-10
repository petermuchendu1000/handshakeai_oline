'use server';

import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import { AssignAppealReviewer, PublishAppealDecision, SaveAppealDecisionDraft } from '@pantheons/standing';
import type { AppError, Result } from '@pantheons/kernel';
import { requireActor } from '@/server/actor';
import { errorReference, runCommand } from '@/server/composition';
import type { ActorContext } from '@pantheons/kernel';

function withQuery(path: string, params: Readonly<Record<string, string>>): string {
  const q = new URLSearchParams(params).toString();
  return q.length > 0 ? `${path}${path.includes('?') ? '&' : '?'}${q}` : path;
}
async function finish(result: Result<unknown>, actor: ActorContext, path: string, pageId: string, notice = 'saved', next?: string): Promise<never> {
  if (result.ok) redirect(withQuery(next ?? path, notice ? { notice } : {}));
  const error = result.error as AppError;
  redirect(withQuery(path, { error: error.code, ref: await errorReference(error, actor.correlationId, pageId) }));
}
const str = (f: FormData, n: string): string => { const v = f.get(n); return typeof v === 'string' ? v.trim() : ''; };
const strOrNull = (f: FormData, n: string): string | null => { const v = str(f, n); return v.length > 0 ? v : null; };

/** A-24 "Take next eligible": assigns the next appeal this reviewer may decide, then opens it. */
export async function takeNextAction(): Promise<void> {
  const { actor } = await requireActor('/appeals');
  const result = await runCommand(AssignAppealReviewer, actor, { mode: 'take_next' });
  if (result.ok) redirect(`/appeals/${result.value.appealId}`);
  await finish(result, actor, '/appeals', 'A-24');
}

/** A-25 "Take this appeal" (the assigned-reviewer path for a specific case the lead routed). */
export async function assignAction(formData: FormData): Promise<void> {
  const appealId = str(formData, 'appealId');
  const reviewerUserId = str(formData, 'reviewerUserId');
  const { actor } = await requireActor(`/appeals/${appealId}`);
  const result = await runCommand(AssignAppealReviewer, actor, { mode: 'assign', appealId, reviewerUserId });
  await finish(result, actor, `/appeals/${appealId}`, 'A-25', 'assigned');
}

type Finding = { position: number; finding: 'upheld' | 'not_upheld'; reasoning: string | null };
function readFindings(formData: FormData): Finding[] {
  return formData.getAll('finding_position').map((p) => {
    const position = Number(p);
    return { position, finding: (str(formData, `finding_${position}`) || 'upheld') as 'upheld' | 'not_upheld', reasoning: strOrNull(formData, `finding_reasoning_${position}`) };
  });
}

/** A-25 "Save draft": the outcome, grounds, reasoning and per-reason findings, keyed by the decision lock version. */
export async function saveDecisionAction(formData: FormData): Promise<void> {
  const appealId = str(formData, 'appealId');
  const { actor } = await requireActor(`/appeals/${appealId}`);
  const lockRaw = str(formData, 'lockVersion');
  const result = await runCommand(SaveAppealDecisionDraft, actor, {
    appealId, outcome: (strOrNull(formData, 'outcome') as 'upheld' | 'partly_upheld' | 'overturned' | null), grounds: (strOrNull(formData, 'grounds') as 'merits' | 'process' | null),
    reasoning: strOrNull(formData, 'reasoning'), nextSteps: strOrNull(formData, 'nextSteps'), findings: readFindings(formData), lockVersion: lockRaw ? Number(lockRaw) : null,
  });
  await finish(result, actor, `/appeals/${appealId}`, 'A-25', 'saved');
}

/** A-25 "Publish decision": irreversible; publishes the reasoning verbatim and runs the auto-remedies (lift, release). */
export async function publishDecisionAction(formData: FormData): Promise<void> {
  const appealId = str(formData, 'appealId');
  const { actor } = await requireActor(`/appeals/${appealId}`);
  const result = await runCommand(PublishAppealDecision, actor, { appealId, lockVersion: Number(str(formData, 'lockVersion') || '0'), idempotencyKey: randomUUID(), ...(strOrNull(formData, 'breachExplanation') ? { breachExplanation: str(formData, 'breachExplanation') } : {}) });
  await finish(result, actor, `/appeals/${appealId}`, 'A-25', 'published');
}
