/**
 * Pay's job declarations (17 §7). The point of these checks is the provider boundary: a job whose body calls Stripe,
 * Wise or the ECB must run as a flow outside any transaction (`kind: 'workflow'`, body in `providerJobs`), because
 * the jobs route otherwise runs the job's command inside one open transaction and an HTTP round trip would hold
 * locks and a connection for the whole provider timeout — on the money path.
 */
import { describe, expect, test } from 'vitest';
import { jobs, providerJobs } from '../../src/jobs';

const byName = new Map(jobs.map((j) => [j.jobName, j]));

/** Every job name whose flow makes a provider call. */
const PROVIDER_JOBS = [
  'pay.execute_due_attempts',
  'pay.poll_payouts',
  'pay.resolve_unknown_payouts',
  'pay.sync_payee_status',
  'pay.reconcile_provider_accounts',
  'pay.snapshot_fx_rates',
] as const;

describe('pay jobs', () => {
  test('every job is declared once, under the pay schema', () => {
    expect(byName.size).toBe(jobs.length);
    for (const job of jobs) expect(job.jobName.startsWith('pay.')).toBe(true);
  });

  test('provider-calling jobs are declared, run as workflows and have a flow', () => {
    for (const name of PROVIDER_JOBS) {
      const job = byName.get(name);
      expect(job, `${name} is not declared`).toBeDefined();
      expect(job?.kind, `${name} must run outside a transaction`).toBe('workflow');
      expect(Object.keys(providerJobs), `${name} needs a flow in providerJobs`).toContain(name);
      expect(typeof providerJobs[name]?.run).toBe('function');
    }
  });

  test('providerJobs names and crons match the declarations', () => {
    for (const [name, flow] of Object.entries(providerJobs)) {
      const job = jobs.find((j) => j.jobName === name);
      expect(job, `providerJobs has ${name}, which is not a declared job`).toBeDefined();
      expect(flow.cron).toBe(job?.cron);
    }
  });

  test('no other job claims the workflow path', () => {
    for (const job of jobs) {
      if (job.kind === 'workflow') expect(PROVIDER_JOBS as readonly string[]).toContain(job.jobName);
      else expect(Object.keys(providerJobs)).not.toContain(job.jobName);
    }
  });
});
