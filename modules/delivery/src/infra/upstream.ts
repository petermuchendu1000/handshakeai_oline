/**
 * Queries Delivery calls on other modules (21 §4.3, §4.4, §5.4). Where the owner publishes the descriptor it is
 * imported; `callUpstream` turns a missing registration or a shape mismatch into a dependency error so commands fail
 * closed (AP11). The datasheet sections that fail independently use `tryUpstream` (a section renders "unavailable"
 * rather than blocking the batch).
 */
import { err, kernelError, type AnyQueryDescriptor, type DbTransaction, type QueryCaller, type Result } from '@pantheons/kernel';
import { GetEngagementTerms as LabsEngagementTerms, GetProject as LabsProject, GetSow as LabsSow, GetStandardVersion as LabsStandardVersion } from '@pantheons/contracts/labs';
import { GetBatchQualitySummary as QualityBatchSummary, ListDeliverableVerdicts as QualityDeliverableVerdicts } from '@pantheons/contracts/quality';
import type { z } from 'zod';

export const LabsGetProject = LabsProject;
export const LabsGetSow = LabsSow;
export const LabsGetStandardVersion = LabsStandardVersion;
export const LabsGetEngagementTerms = LabsEngagementTerms;
export const QualityListDeliverableVerdicts = QualityDeliverableVerdicts;
export const QualityGetBatchQualitySummary = QualityBatchSummary;

export async function callUpstream<D extends AnyQueryDescriptor>(query: QueryCaller, tx: DbTransaction, descriptor: D, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>> {
  const result = await query(descriptor, tx, input);
  if (result.ok) {
    const parsed = descriptor.output.safeParse(result.value);
    if (!parsed.success) return err(kernelError('delivery', 'dependencyUnavailable', { query: descriptor.name, reason: 'shape' }));
    return { ok: true, value: parsed.data as z.output<D['output']> };
  }
  if (result.error.code.endsWith('.QUERY_NOT_REGISTERED')) return err(kernelError('delivery', 'dependencyUnavailable', { query: descriptor.name, reason: 'not_registered' }));
  return result;
}

export async function tryUpstream<D extends AnyQueryDescriptor>(query: QueryCaller, tx: DbTransaction, descriptor: D, input: z.input<D['input']>): Promise<z.output<D['output']> | null> {
  const r = await callUpstream(query, tx, descriptor, input);
  return r.ok ? r.value : null;
}
