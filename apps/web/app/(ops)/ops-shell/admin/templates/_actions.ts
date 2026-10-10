'use server';
/**
 * A-30 Server Actions (22 §4.5, §5.1). Post/redirect/get so the editor works without JavaScript.
 *
 * The gates this page must show honestly, and cannot route around:
 *   - **the lint gate**: `SubmitTemplateVersion` refuses a version with lint errors (`COMMS.LINT_ERRORS`), and
 *     warnings need a note for the approver, which `PublishTemplateVersion` requires
 *     (`COMMS.WARNINGS_NOTE_REQUIRED`);
 *   - **two-person publication**: the publisher must not be the author, and a rights template needs Legal
 *     (`COMMS.APPROVER_INELIGIBLE`). The page offers the control to everyone who may try, and shows the refusal
 *     when it comes, rather than hiding the button and implying the rule does not exist.
 */
import { redirect } from 'next/navigation';
import {
  PublishTemplateVersion,
  RequestTemplateChanges,
  RetireTemplate,
  SaveTemplateDraft,
  SubmitTemplateVersion,
  sendTestMessage,
} from '@pantheons/comms';
import type { ActorContext, AppError, Result } from '@pantheons/kernel';
import { requireActor } from '@/server/actor';
import { commsRuntime } from '@/server/comms-runtime';
import { errorReference, runCommand } from '@/server/composition';

const LIST = '/admin/templates';
const FORMATS = ['text', 'date', 'datetime', 'money', 'number', 'count'] as const;
type Format = (typeof FORMATS)[number];

const str = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
};
const orNull = (form: FormData, name: string): string | null => {
  const value = str(form, name);
  return value === '' ? null : value;
};

function at(path: string, params: Readonly<Record<string, string>>): string {
  const query = new URLSearchParams(params).toString();
  return query ? `${path}?${query}` : path;
}

async function finish(result: Result<unknown>, actor: ActorContext, path: string, notice: string): Promise<never> {
  if (result.ok) redirect(at(path, { notice }));
  const error = (result as { error: AppError }).error;
  redirect(at(path, { error: error.code, eref: await errorReference(error, actor.correlationId, 'A-30') }));
}

const editor = (versionId: string) => `${LIST}/${encodeURIComponent(versionId)}`;

/**
 * "Facts" rows come in as parallel `factLabel`/`factVariable`/`factFormat` fields, which is how a repeated group
 * posts without JavaScript. The declared-variable map is derived from them, so the two can never disagree.
 */
function factsOf(form: FormData): { facts: { label: string; variable: string; format?: Format }[]; declared: Record<string, string> } {
  const labels = form.getAll('factLabel').filter((v): v is string => typeof v === 'string');
  const variables = form.getAll('factVariable').filter((v): v is string => typeof v === 'string');
  const formats = form.getAll('factFormat').filter((v): v is string => typeof v === 'string');
  const facts: { label: string; variable: string; format?: Format }[] = [];
  const declared: Record<string, string> = {};
  for (let i = 0; i < labels.length; i += 1) {
    const label = (labels[i] ?? '').trim();
    const variable = (variables[i] ?? '').trim();
    if (label === '' || variable === '') continue;
    const format = formats[i];
    facts.push({ label, variable, ...((FORMATS as readonly string[]).includes(format ?? '') ? { format: format as Format } : {}) });
    declared[variable] = format ?? 'text';
  }
  return { facts, declared };
}

export async function saveDraftAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(LIST);
  const versionId = orNull(form, 'versionId');
  const { facts, declared } = factsOf(form);
  const result = await runCommand(SaveTemplateDraft, actor, {
    templateId: str(form, 'templateId'),
    versionId,
    updatedAt: orNull(form, 'updatedAt'),
    content: {
      subject: orNull(form, 'subject'),
      preheader: orNull(form, 'preheader'),
      headline: orNull(form, 'headline'),
      bodySource: str(form, 'bodySource'),
      factsSpec: facts,
      ctaLabel: orNull(form, 'ctaLabel'),
      ctaRoute: orNull(form, 'ctaRoute'),
      declaredVariables: declared,
      copyGateKeys: form.getAll('copyGateKeys').filter((v): v is string => typeof v === 'string'),
      isAiDrafted: form.get('isAiDrafted') === 'yes',
      changeNote: str(form, 'changeNote'),
    },
  });
  if (result.ok) redirect(at(editor(result.value.versionId), { notice: 'saved' }));
  await finish(result, actor, versionId === null ? LIST : editor(versionId), 'saved');
}

export async function submitVersionAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(LIST);
  const versionId = str(form, 'templateVersionId');
  await finish(await runCommand(SubmitTemplateVersion, actor, { templateVersionId: versionId }), actor, editor(versionId), 'submitted');
}

export async function publishVersionAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(LIST);
  const versionId = str(form, 'templateVersionId');
  const note = orNull(form, 'warningsNote');
  await finish(await runCommand(PublishTemplateVersion, actor, { templateVersionId: versionId, warningsNote: note }), actor, editor(versionId), 'published');
}

export async function requestChangesAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(LIST);
  const versionId = str(form, 'templateVersionId');
  const result = await runCommand(RequestTemplateChanges, actor, { templateVersionId: versionId, note: str(form, 'note') });
  if (result.ok) redirect(at(editor(result.value.draftVersionId), { notice: 'changes_requested' }));
  await finish(result, actor, editor(versionId), 'changes_requested');
}

/** "Send test to me": the only recipient a test may have is the editor's own staff address (22 §5.1). */
export async function sendTestAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(LIST);
  const versionId = str(form, 'templateVersionId');
  await finish(await sendTestMessage(commsRuntime(), actor, versionId), actor, editor(versionId), 'test_sent');
}

export async function retireTemplateAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(LIST);
  const replacement = orNull(form, 'replacementTemplateId');
  await finish(
    await runCommand(RetireTemplate, actor, { templateId: str(form, 'templateId'), ...(replacement === null ? {} : { replacementTemplateId: replacement }) }),
    actor,
    LIST,
    'retired',
  );
}
