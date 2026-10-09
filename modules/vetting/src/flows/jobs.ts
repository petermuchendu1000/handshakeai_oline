/** Runner for vetting's provider-calling jobs (jobs.ts `flowJobs`), called by the jobs door once it supports flows. */
import { ok, type Result } from '@pantheons/kernel';
import { generateAiSummaries } from './ai-summary';
import type { VettingRuntime } from './runtime';

export async function runFlowJob(rt: VettingRuntime, jobName: string, correlationId: string): Promise<Result<Record<string, unknown>>> {
  if (jobName === 'vetting.generate_ai_summary') {
    const r = await generateAiSummaries(rt, correlationId);
    return r.ok ? ok({ ...r.value }) : r;
  }
  if (jobName === 'vetting.reconcile_screening_bookings') {
    // Cal.com reconciliation needs the Scheduling adapter (v1); without it there is nothing to reconcile.
    return ok({ skipped: rt.scheduling.configured ? 'not_implemented_without_provider_listing' : 'scheduling_not_configured' });
  }
  return ok({ skipped: 'unknown_job' });
}
