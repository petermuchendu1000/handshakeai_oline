'use server';
/**
 * Workspace Server Actions (37 §10): read facts → one command → redirect (post/redirect/get, so the key flows work
 * with JavaScript off). Each re-resolves the actor; the command's own guards and RLS make a forged id do nothing.
 * The submit action recomputes `answers_sha256` over the server draft, so a JS-off submit is possible: the per-answer
 * autosave has already saved the work (W §0.5).
 */
import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import { ReportProblem, ReserveNextBrief, ResubmitBrief, SkipBrief, SubmitBrief, RequestTimeCorrection } from '@pantheons/work';
import { answersSha256 } from '@pantheons/work/client';
import { GetBriefWorkspace } from '@pantheons/contracts/work';
import { requireActor } from '@/server/actor';
import { runCommand, runQuery } from '@/server/composition';

function text(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === 'string' ? v : '';
}

/** E-23 / W-06 "Open next brief": reserve on an engagement, then open the workspace or the honest empty state. */
export async function reserveNextBriefAction(form: FormData): Promise<void> {
  const engagementId = text(form, 'engagementId');
  const { actor } = await requireActor(`/engagements/${engagementId}`);
  const result = await runCommand(ReserveNextBrief, actor, { engagementId, idempotencyKey: randomUUID() });
  if (!result.ok) redirect(`/engagements/${engagementId}?error=${encodeURIComponent(result.error.code)}`);
  if (result.value.briefId) redirect(`/w/${result.value.briefId}`);
  redirect(`/w/empty?engagement=${engagementId}`);
}

/** W-01 Submit: recompute the hash over the saved draft, submit, land on W-06 (or back with an error, draft safe). */
export async function submitBriefAction(form: FormData): Promise<void> {
  const briefId = text(form, 'briefId');
  const attested = form.get('attestation') === 'on';
  const rework = text(form, 'rework') === '1';
  const { actor } = await requireActor(`/w/${briefId}`);
  const workspace = await runQuery(GetBriefWorkspace, actor, { briefId });
  if (!workspace.ok) redirect(`/w/${briefId}?error=${encodeURIComponent(workspace.error.code)}`);
  const answers = Object.fromEntries((workspace.value.draft?.answers ?? []).map((a) => [a.questionKey, a.value]));
  const command = rework ? ResubmitBrief : SubmitBrief;
  const result = await runCommand(command, actor, { briefId, idempotencyKey: randomUUID(), answersSha256: await answersSha256(answers), attested });
  if (!result.ok) redirect(`/w/${briefId}?error=${encodeURIComponent(result.error.code)}`);
  redirect(`/w/${briefId}/submitted`);
}

/** W-01 Skip: a reason, no score, time paid (W §0.11). */
export async function skipBriefAction(form: FormData): Promise<void> {
  const briefId = text(form, 'briefId');
  const reasonCode = text(form, 'reason');
  const { actor } = await requireActor(`/w/${briefId}`);
  if (reasonCode === 'something_broken') redirect(`/w/${briefId}?report=1`);
  const result = await runCommand(SkipBrief, actor, { briefId, reasonCode: reasonCode as 'outside_field', ...(text(form, 'note') ? { note: text(form, 'note') } : {}) });
  if (!result.ok) redirect(`/w/${briefId}?error=${encodeURIComponent(result.error.code)}`);
  redirect(`/w/empty`);
}

/** W-08 Report a problem: route by category, pay the time, keep working or set the brief aside. */
export async function reportProblemAction(form: FormData): Promise<void> {
  const briefId = text(form, 'briefId');
  const { actor } = await requireActor(`/w/${briefId}`);
  const handling = text(form, 'handling');
  const result = await runCommand(ReportProblem, actor, {
    briefId,
    category: text(form, 'category') as 'broken_content',
    description: text(form, 'description') || null,
    handling: handling === 'keep_working' || handling === 'set_aside' ? (handling as 'keep_working') : null,
    idempotencyKey: randomUUID(),
  });
  if (!result.ok) redirect(`/w/${briefId}?report=1&error=${encodeURIComponent(result.error.code)}`);
  if (result.value.briefHandling === 'set_aside') redirect(`/w/${briefId}/submitted?reported=1`);
  redirect(`/w/${briefId}?reported=${encodeURIComponent(result.value.ref)}`);
}

/** W-06 / E-31 Correct the time for this submission (one reason, this submission only, C1). */
export async function correctTimeAction(form: FormData): Promise<void> {
  const briefId = text(form, 'briefId');
  const submissionId = text(form, 'submissionId');
  const { actor } = await requireActor(`/w/${briefId}/submitted`);
  const hours = Number.parseInt(text(form, 'hours') || '0', 10);
  const minutes = Number.parseInt(text(form, 'minutes') || '0', 10);
  const requestedSeconds = Math.max(1, (Number.isFinite(hours) ? hours : 0) * 3600 + (Number.isFinite(minutes) ? minutes : 0) * 60);
  const result = await runCommand(RequestTimeCorrection, actor, { submissionId, requestedSeconds, reason: text(form, 'reason') });
  if (!result.ok) redirect(`/w/${briefId}/submitted?error=${encodeURIComponent(result.error.code)}`);
  redirect(`/w/${briefId}/submitted?corrected=1`);
}
