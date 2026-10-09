/**
 * `vetting.generate_ai_summary` (12 §4.8, §7): for each queued summary, claim it, build the evidence bundle (IDs and
 * facts only), ask the text model for claims citing those IDs, drop unsourced claims and store the result. One retry,
 * then `failed`; A-03 then shows "No AI summary for this applicant", which is normal. The model output never decides
 * anything (C8): it is stored for a labelled, staff-only well.
 */
import { systemActor, type Result } from '@pantheons/kernel';
import { ApplyAiAssistSummary } from '../commands/ai-assist';
import { canonicalBundle, filterClaims, type EvidenceBundle } from '../domain/ai-assist';
import { sha256Hex } from '../infra/hash';
import { GetAiEvidenceBundle, ListQueuedAiSummaries } from '../queries/internal';
import type { VettingRuntime } from './runtime';

export const AI_PROMPT_VERSION = 'vetting.ai_assist.v1';

const SYSTEM_PROMPT = [
  'You summarise an applicant file for a human reviewer on an expert panel. You never recommend or decide an outcome.',
  'Write at most 8 short factual claims. Every claim must cite one or more evidence items by their exact type and id from the list given.',
  'Do not mention names, contact details or identity documents. Do not speculate beyond the facts.',
  'Answer with JSON only: [{"text": "...", "evidence_refs": [{"type": "...", "id": "..."}]}].',
].join(' ');

export async function generateAiSummaries(rt: VettingRuntime, correlationId: string, limit = 10): Promise<Result<{ ready: number; failed: number }>> {
  const actor = systemActor('vetting.generate_ai_summary', correlationId);
  const queued = await rt.query(ListQueuedAiSummaries, actor, { limit });
  if (!queued.ok) return queued;
  let ready = 0;
  let failed = 0;
  for (const item of queued.value) {
    const bundle = await rt.query(GetAiEvidenceBundle, actor, { applicationId: item.applicationId });
    if (!bundle.ok || bundle.value === null) continue;
    const b: EvidenceBundle = bundle.value;
    const digest = await sha256Hex(canonicalBundle(b));
    const claimed = await rt.command(ApplyAiAssistSummary, actor, { phase: 'claim', summaryId: item.summaryId, inputDigestSha256: digest });
    if (!claimed.ok) continue;
    let stored = false;
    for (let attempt = 0; attempt < 2 && !stored; attempt += 1) {
      const out = await rt.textGeneration.generateJson({ purpose: 'vetting.ai_assist', system: SYSTEM_PROMPT, user: canonicalBundle(b), maxOutputTokens: 900 });
      if (!out.ok) continue;
      let raw: unknown;
      try {
        raw = JSON.parse(out.text);
      } catch {
        continue;
      }
      const claims = filterClaims(raw, b);
      if (claims === null) continue;
      const applied = await rt.command(ApplyAiAssistSummary, actor, { phase: 'result', summaryId: item.summaryId, model: out.model, promptVersion: AI_PROMPT_VERSION, claims, outcomeHint: null });
      stored = applied.ok;
    }
    if (stored) ready += 1;
    else {
      failed += 1;
      await rt.command(ApplyAiAssistSummary, actor, { phase: 'failed', summaryId: item.summaryId, retry: false });
    }
  }
  return { ok: true, value: { ready, failed } };
}
