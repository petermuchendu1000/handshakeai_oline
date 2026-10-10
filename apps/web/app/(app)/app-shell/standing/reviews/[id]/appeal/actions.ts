'use server';

import { randomUUID } from 'node:crypto';
import { SaveAppealDraft, SubmitAppeal } from '@pantheons/standing';
import { requireActor } from '@/server/actor';
import { runCommand } from '@/server/composition';
import { finish, str, strOrNull } from '../../../_lib/server';

type Subject = { type: 'account_review' | 'decision'; id: string };
const subjectOf = (key: string): Subject => ({ type: key.startsWith('dcr_') ? 'decision' : 'account_review', id: key });

type Stance = 'agree' | 'disagree' | 'partly';
function readResponses(formData: FormData): { position: number; stance: Stance; text?: string }[] {
  const positions = formData.getAll('position').map((p) => Number(p));
  return positions.map((position) => {
    const stance = (str(formData, `stance_${position}`) || 'disagree') as Stance;
    const text = strOrNull(formData, `text_${position}`);
    return { position, stance, ...(text ? { text } : {}) };
  });
}

/** E-42 "Save draft": the whole step-1 response set, keyed by the draft revision for optimistic concurrency. */
export async function saveDraftAction(formData: FormData): Promise<void> {
  const key = str(formData, 'subjectKey');
  const { actor } = await requireActor(`/standing/reviews/${key}/appeal`);
  const result = await runCommand(SaveAppealDraft, actor, {
    subject: subjectOf(key), step: 1, revision: Number(str(formData, 'revision') || '0'),
    content: { responses: readResponses(formData), ...(strOrNull(formData, 'statement') ? { statement: str(formData, 'statement') } : {}) },
  });
  await finish(result, actor, `/standing/reviews/${key}/appeal`, 'E-42', 'saved');
}

/** E-42 "Send for review": submits the appeal and starts SLA-APPEAL; redirects back with the reference. */
export async function submitAppealAction(formData: FormData): Promise<void> {
  const key = str(formData, 'subjectKey');
  const { actor } = await requireActor(`/standing/reviews/${key}/appeal`);
  const lateReason = strOrNull(formData, 'lateReason');
  const result = await runCommand(SubmitAppeal, actor, {
    subject: subjectOf(key), responses: readResponses(formData), statement: strOrNull(formData, 'statement') ?? undefined,
    wantsCall: formData.get('wantsCall') === 'on', ...(lateReason ? { lateReason } : {}), idempotencyKey: randomUUID(),
  });
  await finish(result, actor, `/standing/reviews/${key}/appeal`, 'E-42', 'sent');
}
