/**
 * Internal system queries for vetting's own flows (not part of the public surface): the AI-assist work list and its
 * evidence bundle (12 §4.8 item 1: IDs and facts only; no contact details, no identity documents).
 */
import { defineQuery, ok, queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';
import type { EvidenceBundle } from '../domain/ai-assist';
import { getApplication, listSteps } from '../infra/applications-repo';
import { criteriaOf, currentResults, listAttempts } from '../infra/attempts-repo';
import { queuedAiSummaries } from '../infra/other-repos';
import { callUpstream, GetVerificationStatus } from '../infra/upstream';
import { taxonomyLabels } from './views';

export const ListQueuedAiSummaries = queryDescriptor({
  name: 'vetting.ListQueuedAiSummaries',
  input: z.object({ limit: z.number().int().min(1).max(50).default(10) }),
  output: z.array(z.object({ summaryId: z.uuid(), applicationId: z.uuid() })),
});

const factValue = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export const GetAiEvidenceBundle = queryDescriptor({
  name: 'vetting.GetAiEvidenceBundle',
  input: z.object({ applicationId: z.uuid() }),
  output: z
    .object({
      applicationRef: z.string(),
      fieldLabel: z.string().nullable(),
      items: z.array(z.object({ type: z.enum(['credential', 'qualification_result', 'criterion', 'screening_transcript', 'profile', 'application_step']), id: z.string(), facts: z.record(z.string(), factValue) })),
    })
    .nullable(),
});

export const listQueuedAiSummaries = defineQuery(ListQueuedAiSummaries, {
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => ok((await queuedAiSummaries(ctx.tx, input.limit)).map((s) => ({ summaryId: s.id, applicationId: s.applicationId }))),
});

export const getAiEvidenceBundle = defineQuery(GetAiEvidenceBundle, {
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const app = await getApplication(ctx.tx, input.applicationId);
    if (!app) return ok(null);
    const labels = await taxonomyLabels(ctx);
    const items: EvidenceBundle['items'][number][] = [];
    for (const s of await listSteps(ctx.tx, [app.id])) {
      if (s.kind === 'decision') continue;
      items.push({ type: 'application_step', id: s.id, facts: { kind: s.kind, status: s.status, requirement: s.requirement } });
    }
    const verification = await callUpstream(ctx.query, ctx.tx, GetVerificationStatus, { practitionerId: app.practitionerId });
    if (verification.available) for (const c of verification.value.credentials) items.push({ type: 'credential', id: c.credentialId, facts: { label: c.typeLabel, status: c.status, method: c.method ?? null } });
    const attempts = await listAttempts(ctx.tx, { practitionerId: app.practitionerId });
    const results = await currentResults(ctx.tx, { attemptIds: attempts.map((a) => a.id) });
    for (const r of results) {
      items.push({ type: 'qualification_result', id: r.id, facts: { outcome: r.outcome, band: r.bandCode, threshold: r.thresholdBandCode, partially_graded: r.isPartiallyGraded } });
      for (const c of await criteriaOf(ctx.tx, [r.id])) items.push({ type: 'criterion', id: `${r.id}:${c.criterionKey}`, facts: { criterion: c.criterionKey, band: c.bandCode } });
    }
    return ok({ applicationRef: app.ref, fieldLabel: labels.get(app.fieldId) ?? null, items });
  },
});
