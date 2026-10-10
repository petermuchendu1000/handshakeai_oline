/**
 * 13's engagement terms as 19 needs them (19 §4.1 item 4, §3.1). Its own file so both the description operations
 * and the entry operations can use it without importing each other.
 *
 * Everything here is derived from the owners' published contracts — `labs.GetEngagementTerms`, `labs.GetProject`
 * and 11's taxonomy — never from a local restatement of them.
 */
import { fail, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { RECORD_ERRORS } from '../../domain/errors';
import { LabsGetEngagementTerms, LabsGetProject } from '../../infra/upstream';
import { fieldTree } from './letters';

export interface EngagementTermsView {
  readonly labOrgId: string;
  readonly sectorLabel: string;
  readonly fieldLabel: string | null;
  /** 13's three cases (13 §2.2): named credit is allowed only for `permitted` (C15, C20). */
  readonly clientNameDisclosure: 'withheld' | 'after_contract' | 'permitted';
  readonly clientNames: readonly string[];
  readonly standardVersionLabels: readonly string[];
}

/**
 * 13's terms for an engagement; fails closed when 13 does not answer (19 §8: "Description proposal refused").
 *
 * Built from what 13 and 11 publish, not from a local restatement of 13's contract: `labOrgId` comes from the
 * engagement's project (`labs.GetProject`), `clientNames` is the one client name 13 answers, and
 * `standardVersionLabels` is the live label of the engagement's Standard. `fieldLabel` is 11's label for the field
 * the caller already holds, and is null when the caller has no field — `sectorDefaultTitle` then leaves the field
 * out of the title rather than inventing one.
 */
export async function engagementTerms(ctx: CommandContext, engagementId: string, fieldId: string | null = null): Promise<Result<EngagementTermsView>> {
  const r = await ctx.query(LabsGetEngagementTerms, ctx.tx, { engagementId });
  if (!r.ok) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: r.error.code } });
  const project = await ctx.query(LabsGetProject, ctx.tx, { projectId: r.value.projectId });
  if (!project.ok) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: project.error.code } });
  return ok({
    labOrgId: project.value.project.labOrgId,
    sectorLabel: r.value.sectorLabel,
    fieldLabel: fieldId === null ? null : ((await fieldTree(ctx)).label.get(fieldId) ?? null),
    clientNameDisclosure: r.value.clientNameDisclosure,
    clientNames: r.value.clientName === null ? [] : [r.value.clientName],
    standardVersionLabels: r.value.standard.liveVersionLabel === null ? [] : [r.value.standard.liveVersionLabel],
  });
}

